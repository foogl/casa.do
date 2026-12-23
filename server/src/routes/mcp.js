// MCP-Schnittstelle (Model Context Protocol): Claude Desktop, Claude Code & andere KI-Programme können
// mit casa.do arbeiten – Aufgaben, Einkauf, Termine, Rezepte, Essensplan, Budget.
// Anmeldung mit persönlichem Zugangsschlüssel (Einstellungen → Verbindungen). Jedes Werkzeug ruft intern
// die normale API mit den Rechten dieses Mitglieds auf – Prüfungen, Verschlüsselung und Push bleiben gleich.
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { q, one } from '../db.js';
import { requireBrowser, API_TOKEN_PREFIX } from '../auth.js';
import { randomToken, seal, sha256 } from '../crypto.js';
import { VERSION } from '../version.js';

const TZ = process.env.TZ || 'Europe/Berlin';
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
/** Zeitpunkt als lokale Zeit "YYYY-MM-DD HH:MM" (ganztägig: nur Datum) – so liest eine KI keine UTC-Zeiten falsch */
const local = (d, allDay = false) => (d ? new Date(d).toLocaleString('sv-SE', { timeZone: TZ, ...(allDay ? { year: 'numeric', month: '2-digit', day: '2-digit' } : { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) }) : d);
const text = (data) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });

function buildServer(app, authHeader) {
  const api = async (method, url, body) => {
    const r = await app.inject({ method, url, headers: { authorization: authHeader, ...(body ? { 'content-type': 'application/json' } : {}) }, payload: body ? JSON.stringify(body) : undefined });
    let data = null;
    try { data = r.json(); } catch { data = r.body; }
    if (r.statusCode >= 400) throw new Error(data?.error || `Fehler ${r.statusCode}`);
    return data;
  };
  const run = (fn) => async (args) => { try { return text(await fn(args || {})); } catch (e) { return fail(e.message); } };
  const members = async () => api('GET', '/api/members');
  const memberId = async (name) => {
    if (!name) return null;
    const m = (await members()).find((x) => x.name.toLowerCase().startsWith(String(name).toLowerCase()));
    if (!m) throw new Error(`Mitglied „${name}“ nicht gefunden`);
    return m.id;
  };
  const findChore = async (ref) => {
    const all = await api('GET', '/api/chores');
    return all.find((c) => c.id === ref) || all.find((c) => c.title.toLowerCase() === String(ref).toLowerCase()) || all.find((c) => c.title.toLowerCase().includes(String(ref).toLowerCase()));
  };
  const listId = async (name) => {
    const d = await api('GET', '/api/shopping');
    if (!name) return d.lists[0]?.id;
    const l = d.lists.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
    if (!l) throw new Error(`Liste „${name}“ nicht gefunden. Vorhanden: ${d.lists.map((x) => x.name).join(', ')}`);
    return l.id;
  };

  /** Rezept per ID, genauem Titel oder Titelteil. genau = nur eindeutige Treffer (fürs Ändern und Planen) */
  const findRecipe = async (ref, { genau = false } = {}) => {
    const all = await api('GET', '/api/recipes');
    const t = String(ref).trim().toLowerCase();
    const byId = all.find((r) => r.id === t);
    if (byId) return byId;
    const same = all.filter((r) => r.title.trim().toLowerCase() === t);
    const hits = same.length ? same : all.filter((r) => r.title.toLowerCase().includes(t));
    if (!t || !hits.length) throw new Error(`Rezept „${ref}“ nicht gefunden`);
    if (genau && hits.length > 1) throw new Error(`„${ref}“ ist nicht eindeutig. Bitte die ID angeben: ${hits.slice(0, 10).map((r) => `${r.title} (${r.id})`).join(', ')}`);
    return hits[0];
  };

  const server = new McpServer({ name: 'casadu', version: VERSION }, {
    instructions: 'casa.do ist die Haushalts-App einer Familie. Datumsangaben im Format YYYY-MM-DD, Zeiten in lokaler Zeit (Europe/Berlin). Vor dem Abhaken oder Löschen kurz bestätigen lassen, wenn unklar ist, welcher Eintrag gemeint ist.',
  });
  const RO = { readOnlyHint: true, openWorldHint: false };

  server.registerTool('household_overview', { title: 'Überblick', description: `Heutiger Überblick: fällige Aufgaben, Einkaufsliste, nächste Termine, Budget des Monats und Punktestand. Heute ist ${today()}.`, annotations: RO },
    run(async () => {
      const d = await api('GET', '/api/dashboard');
      return {
        heute: today(),
        aufgaben: { offen: d.tasks.open, ueberfaellig: d.tasks.overdue, heuteFaellig: d.tasks.dueToday, meine: d.tasks.mine },
        einkauf: d.shopping.lists.map((l) => ({ liste: l.name, offen: l.open })),
        termine: d.events.map((e) => ({ titel: e.title, start: local(e.start, e.allDay), ganztags: e.allDay, ort: e.location || undefined })),
        budget: { ausgabenMonat: d.budget.spent, einnahmenMonat: d.budget.income, veraenderungZumVormonatProzent: d.budget.trend },
        punkte: d.leaderboard.map((p) => ({ name: p.name, punkte: p.points, level: p.level?.name })),
      };
    }));

  server.registerTool('list_members', { title: 'Mitglieder', description: 'Mitglieder des Haushalts (Namen für Zuständigkeiten).', annotations: RO },
    run(async () => (await members()).map((m) => ({ name: m.name, rolle: m.role }))));

  // ---- Aufgaben ----
  server.registerTool('list_tasks', { title: 'Aufgaben anzeigen', description: 'Offene Aufgaben mit Fälligkeit, Zuständigkeit, Punkten und Wiederholung.', inputSchema: { nur_meine: z.boolean().optional().describe('Nur eigene Aufgaben') }, annotations: RO },
    run(async ({ nur_meine }) => {
      const [all, ms, me] = await Promise.all([api('GET', '/api/chores'), members(), api('GET', '/api/auth/me')]);
      const myId = me.user?.id || me.id;
      const name = (id) => ms.find((m) => m.id === id)?.name || null;
      return all.filter((c) => !nur_meine || c.assignee === myId).map((c) => ({ id: c.id, titel: c.title, faellig: c.dueDate, zustaendig: name(c.assignee), punkte: c.points, wiederholung: c.repeatUnit ? `alle ${c.repeatEvery} ${{ day: 'Tage', week: 'Wochen', month: 'Monate' }[c.repeatUnit]}` : 'einmalig', notiz: c.notes || undefined }));
    }));

  server.registerTool('add_task', {
    title: 'Aufgabe anlegen',
    description: 'Neue Aufgabe anlegen. Ohne Fälligkeit = heute.',
    inputSchema: {
      titel: z.string().min(1).max(120),
      faellig: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
      zustaendig: z.string().optional().describe('Name eines Mitglieds'),
      punkte: z.number().int().min(1).max(8).optional().describe('Aufwand 1–8'),
      wiederholung: z.enum(['einmalig', 'taeglich', 'woechentlich', 'zweiwoechentlich', 'monatlich']).optional(),
      notiz: z.string().max(500).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async (a) => {
    const rep = { taeglich: [1, 'day'], woechentlich: [1, 'week'], zweiwoechentlich: [2, 'week'], monatlich: [1, 'month'] }[a.wiederholung] || [null, null];
    const assignee = await memberId(a.zustaendig);
    const c = await api('POST', '/api/chores', { title: a.titel, notes: a.notiz || '', emoji: '', points: a.punkte || 2, repeatEvery: rep[0], repeatUnit: rep[1], rotation: rep[1] && assignee ? [assignee] : [], assignee, dueDate: a.faellig || today() });
    return { angelegt: c.title, id: c.id, faellig: c.dueDate };
  }));

  server.registerTool('complete_task', { title: 'Aufgabe erledigen', description: 'Aufgabe als erledigt markieren (Punkte gehen an den Inhaber des Schlüssels). Titel oder ID.', inputSchema: { aufgabe: z.string().min(1) }, annotations: { destructiveHint: false, openWorldHint: false } },
    run(async ({ aufgabe }) => {
      const c = await findChore(aufgabe);
      if (!c) throw new Error(`Aufgabe „${aufgabe}“ nicht gefunden`);
      const r = await api('POST', `/api/chores/${c.id}/complete`);
      return { erledigt: c.title, punkte: r.earned?.points, bonus: r.earned?.reasons, naechsteFaelligkeit: c.repeatUnit ? r.dueDate : undefined };
    }));

  server.registerTool('postpone_task', { title: 'Aufgabe verschieben', description: 'Fälligkeit einer Aufgabe ändern.', inputSchema: { aufgabe: z.string().min(1), faellig: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }, annotations: { idempotentHint: true, openWorldHint: false } },
    run(async ({ aufgabe, faellig }) => {
      const c = await findChore(aufgabe);
      if (!c) throw new Error(`Aufgabe „${aufgabe}“ nicht gefunden`);
      await api('POST', `/api/chores/${c.id}/postpone`, { dueDate: faellig });
      return { verschoben: c.title, faellig };
    }));

  server.registerTool('assign_task', { title: 'Aufgabe zuweisen', description: 'Zuständigkeit einer vorhandenen Aufgabe ändern. Titel oder ID.', inputSchema: { aufgabe: z.string().min(1), zustaendig: z.string().min(1).describe('Name eines Mitglieds') }, annotations: { idempotentHint: true, openWorldHint: false } },
    run(async ({ aufgabe, zustaendig }) => {
      const c = await findChore(aufgabe);
      if (!c) throw new Error(`Aufgabe „${aufgabe}“ nicht gefunden`);
      const assignee = await memberId(zustaendig);
      // Rotation mit nur einer Person zieht mit, sonst fiele die Aufgabe beim nächsten Mal zurück
      const rotation = c.rotation.length === 1 ? [assignee] : c.rotation;
      await api('PUT', `/api/chores/${c.id}`, { title: c.title, notes: c.notes || '', emoji: c.emoji || '', points: c.points, repeatEvery: c.repeatEvery, repeatUnit: c.repeatUnit, rotation, assignee, dueDate: c.dueDate });
      return { zugewiesen: c.title, zustaendig };
    }));

  // ---- Einkauf ----
  server.registerTool('get_shopping_list', { title: 'Einkaufsliste', description: 'Offene Artikel einer Einkaufsliste (Standard: erste Liste), nach Kategorie.', inputSchema: { liste: z.string().optional() }, annotations: RO },
    run(async ({ liste }) => {
      const id = await listId(liste);
      const items = await api('GET', `/api/shopping/lists/${id}/items`);
      return items.filter((i) => !i.checked).map((i) => ({ artikel: i.name, menge: i.quantity || undefined, kategorie: i.category }));
    }));

  server.registerTool('add_shopping_items', {
    title: 'Auf die Einkaufsliste',
    description: 'Artikel hinzufügen. Gleiche Artikel werden nicht doppelt angelegt.',
    inputSchema: { artikel: z.array(z.object({ name: z.string().min(1).max(120), menge: z.string().max(40).optional() })).min(1).max(50), liste: z.string().optional() },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async ({ artikel, liste }) => {
    const id = await listId(liste);
    const r = await api('POST', `/api/shopping/lists/${id}/items`, { items: artikel.map((x) => ({ name: x.name, quantity: x.menge || '' })) });
    return { hinzugefuegt: Array.isArray(r) ? r.length : r?.added ?? artikel.length };
  }));

  server.registerTool('check_shopping_items', { title: 'Als gekauft abhaken', description: 'Artikel als gekauft markieren (Namen, ungefähre Treffer erlaubt).', inputSchema: { artikel: z.array(z.string().min(1)).min(1).max(50), liste: z.string().optional() }, annotations: { destructiveHint: false, openWorldHint: false } },
    run(async ({ artikel, liste }) => {
      const id = await listId(liste);
      const items = (await api('GET', `/api/shopping/lists/${id}/items`)).filter((i) => !i.checked);
      const done = []; const missing = [];
      for (const a of artikel) {
        const it = items.find((i) => i.name.toLowerCase() === a.toLowerCase()) || items.find((i) => i.name.toLowerCase().includes(a.toLowerCase()));
        if (!it) { missing.push(a); continue; }
        await api('PATCH', `/api/shopping/items/${it.id}`, { checked: true });
        done.push(it.name);
      }
      return { abgehakt: done, nichtGefunden: missing.length ? missing : undefined };
    }));

  server.registerTool('update_shopping_item', {
    title: 'Artikel ändern',
    description: 'Einen offenen Artikel der Einkaufsliste umbenennen oder Menge bzw. Kategorie ändern (Name wie in der Liste, ungefähre Treffer erlaubt).',
    inputSchema: {
      artikel: z.string().min(1).describe('Aktueller Name des Artikels'),
      neuer_name: z.string().min(1).max(120).optional(),
      menge: z.string().max(40).optional(),
      kategorie: z.string().max(40).optional(),
      liste: z.string().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async ({ artikel, neuer_name, menge, kategorie, liste }) => {
    if (neuer_name === undefined && menge === undefined && kategorie === undefined) throw new Error('Nichts zu ändern: neuer_name, menge oder kategorie angeben');
    const id = await listId(liste);
    const items = (await api('GET', `/api/shopping/lists/${id}/items`)).filter((i) => !i.checked);
    const a = artikel.toLowerCase();
    const it = items.find((i) => i.name.toLowerCase() === a) || items.find((i) => i.name.toLowerCase().includes(a));
    if (!it) throw new Error(`Artikel „${artikel}“ nicht auf der Liste gefunden`);
    const body = {};
    if (neuer_name !== undefined) body.name = neuer_name;
    if (menge !== undefined) body.quantity = menge;
    if (kategorie !== undefined) body.category = kategorie;
    const r = await api('PATCH', `/api/shopping/items/${it.id}`, body);
    return { geaendert: { vorher: it.name, nachher: r.name, menge: r.quantity || undefined, kategorie: r.category } };
  }));

  // ---- Termine ----
  server.registerTool('list_events', { title: 'Termine & Kalender', description: 'Termine aus casa.do und verbundenen Kalendern im Zeitraum.', inputSchema: { von: z.string().optional().describe('YYYY-MM-DD, Standard heute'), tage: z.number().int().min(1).max(92).optional().describe('Anzahl Tage, Standard 14') }, annotations: RO },
    run(async ({ von, tage }) => {
      const from = new Date(`${von || today()}T00:00:00`);
      const to = new Date(+from + (tage || 14) * 86400000);
      const all = await api('GET', `/api/calendar?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
      return all.filter((e) => e.source !== 'chore').map((e) => ({ titel: e.title, start: local(e.start, e.allDay), ende: e.allDay ? local(new Date(+new Date(e.end) - 86400000), true) : local(e.end), ganztags: e.allDay, ort: e.location || undefined, kalender: e.sourceName || 'casa.do' }));
    }));

  server.registerTool('add_event', {
    title: 'Termin anlegen',
    description: 'Termin im Haushaltskalender anlegen. Zeit als lokale Zeit.',
    inputSchema: {
      titel: z.string().min(1).max(160), datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), uhrzeit: z.string().regex(/^\d{2}:\d{2}$/).optional().describe('HH:MM, leer = ganztägig'),
      dauer_minuten: z.number().int().min(5).max(1440).optional(), ort: z.string().max(200).optional(), notiz: z.string().max(1000).optional(),
      teilnehmer: z.array(z.string()).optional().describe('Namen von Mitgliedern'),
      kategorie: z.enum(['termin', 'arzt', 'schule', 'arbeit', 'handwerker', 'geburtstag', 'freizeit']).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async (a) => {
    const allDay = !a.uhrzeit;
    const start = allDay ? new Date(`${a.datum}T00:00:00`) : new Date(`${a.datum}T${a.uhrzeit}:00`);
    const end = allDay ? new Date(+start + 86400000) : new Date(+start + (a.dauer_minuten || 60) * 60000);
    const participants = [];
    for (const n of a.teilnehmer || []) participants.push(await memberId(n));
    const e = await api('POST', '/api/events', { title: a.titel, description: a.notiz || '', location: a.ort || '', category: a.kategorie || 'termin', start: start.toISOString(), end: end.toISOString(), allDay, participants });
    return { angelegt: e.title, start: local(e.start, e.allDay) };
  }));

  // ---- Rezepte ----
  server.registerTool('search_recipes', { title: 'Rezepte suchen', description: 'Rezepte nach Titel/Stichwort, ohne Suchbegriff alle.', inputSchema: { suche: z.string().optional() }, annotations: RO },
    run(async ({ suche }) => {
      const all = await api('GET', '/api/recipes');
      const t = (suche || '').toLowerCase();
      return all.filter((r) => !t || r.title.toLowerCase().includes(t) || (r.tags || []).some((x) => x.toLowerCase().includes(t))).map((r) => ({ id: r.id, titel: r.title, portionen: r.servings, tags: r.tags, favorit: r.favorite || undefined }));
    }));

  server.registerTool('get_recipe', { title: 'Rezept anzeigen', description: 'Zutaten und Zubereitung eines Rezepts (ID oder Titel).', inputSchema: { rezept: z.string().min(1) }, annotations: RO },
    run(async ({ rezept }) => {
      const hit = await findRecipe(rezept);
      const r = await api('GET', `/api/recipes/${hit.id}`);
      return { id: r.id, titel: r.title, beschreibung: r.description || undefined, portionen: r.servings, vorbereitungMinuten: r.prepMinutes ?? undefined, kochzeitMinuten: r.cookMinutes ?? undefined, tags: r.tags, quelle: r.sourceUrl || undefined, zutaten: r.ingredients.map((i) => [i.amount, i.unit, i.name].filter(Boolean).join(' ')), schritte: r.steps };
    }));

  server.registerTool('recipe_to_shopping', { title: 'Zutaten auf die Einkaufsliste', description: 'Zutaten eines Rezepts für eine Personenzahl auf die Einkaufsliste setzen (Mengen werden umgerechnet).', inputSchema: { rezept: z.string().min(1), personen: z.number().int().min(1).max(50), liste: z.string().optional() }, annotations: { destructiveHint: false, openWorldHint: false } },
    run(async ({ rezept, personen, liste }) => {
      const hit = await findRecipe(rezept);
      const r = await api('POST', `/api/recipes/${hit.id}/to-shopping`, { servings: personen, listId: liste ? await listId(liste) : undefined });
      return { rezept: hit.title, personen, hinzugefuegt: r.added };
    }));

  const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const recipeFields = {
    beschreibung: z.string().max(2000).optional(),
    portionen: z.number().int().min(1).max(100).optional().describe('Für wie viele Personen die Mengen gelten'),
    vorbereitung_minuten: z.number().int().min(0).max(2000).optional(),
    kochzeit_minuten: z.number().int().min(0).max(5000).optional(),
    zutaten: z.array(z.object({
      menge: z.string().max(30).optional().describe('Nur die Zahl, z. B. "200", "1/2", "1-2"'),
      einheit: z.string().max(30).optional().describe('Kurz, z. B. g, ml, EL, TL, Stück, Prise'),
      name: z.string().trim().min(1).max(120).describe('Zutat ohne Menge'),
    })).max(100).optional(),
    schritte: z.array(z.string().max(4000)).max(100).optional().describe('Ein Eintrag je Arbeitsschritt, ohne Nummerierung. Mengen als Zahl mit Einheit vor der Zutat ("200 g Mehl unterrühren"), damit sie beim Umrechnen mitwachsen'),
    tags: z.array(z.string().max(30)).max(20).optional().describe('1–4 kurze Schlagworte'),
    quelle: z.string().max(1000).optional().describe('Link zur Quelle'),
    bild: z.string().max(1000).optional().describe('Link zu einem Bild'),
  };
  /** Angaben aus dem Werkzeug → API; nicht angegebene Felder bleiben weg */
  const toRecipe = (a) => Object.fromEntries(Object.entries({
    title: a.titel, description: a.beschreibung, servings: a.portionen, prepMinutes: a.vorbereitung_minuten, cookMinutes: a.kochzeit_minuten,
    ingredients: a.zutaten?.map((i) => ({ amount: i.menge || '', unit: i.einheit || '', name: i.name })), steps: a.schritte, tags: a.tags, sourceUrl: a.quelle, imageUrl: a.bild,
  }).filter(([, v]) => v !== undefined));

  server.registerTool('create_recipe', {
    title: 'Rezept anlegen',
    description: 'Neues Rezept anlegen. Vorher mit search_recipes prüfen, ob es das Rezept schon gibt.',
    inputSchema: { titel: z.string().trim().min(1).max(200), ...recipeFields },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async (a) => {
    const r = await api('POST', '/api/recipes', toRecipe(a));
    return { angelegt: r.title, id: r.id, portionen: r.servings, zutaten: r.ingredients.length, schritte: r.steps.length };
  }));

  server.registerTool('update_recipe', {
    title: 'Rezept bearbeiten',
    description: 'Rezept ändern (ID oder Titel). Nur angegebene Felder ändern sich. Zutaten, Schritte und Tags werden jeweils komplett ersetzt, deshalb vorher mit get_recipe lesen und die vollständige Liste mitgeben.',
    inputSchema: { rezept: z.string().min(1).describe('ID oder Titel'), titel: z.string().trim().min(1).max(200).optional().describe('Neuer Titel'), ...recipeFields },
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, run(async ({ rezept, ...a }) => {
    const changes = toRecipe(a);
    if (!Object.keys(changes).length) throw new Error('Bitte mindestens ein Feld angeben, das geändert werden soll');
    const cur = await findRecipe(rezept, { genau: true });
    const r = await api('PUT', `/api/recipes/${cur.id}`, { ...cur, ...changes });
    return { geaendert: r.title, id: r.id, portionen: r.servings, zutaten: r.ingredients.length, schritte: r.steps.length };
  }));

  server.registerTool('delete_recipe', { title: 'Rezept löschen', description: 'Rezept endgültig löschen (ID oder Titel). Vorher bestätigen lassen. Im Essensplan bleibt der Name des Gerichts stehen.', inputSchema: { rezept: z.string().min(1).describe('ID oder Titel') }, annotations: { destructiveHint: true, openWorldHint: false } },
    run(async ({ rezept }) => {
      const hit = await findRecipe(rezept, { genau: true });
      await api('DELETE', `/api/recipes/${hit.id}`);
      return { geloescht: hit.title };
    }));

  // ---- Essensplan ----
  const KINDS = { fruehstueck: 'breakfast', mittag: 'lunch', abend: 'dinner' };
  const MAHLZEIT = z.enum(['fruehstueck', 'mittag', 'abend']);
  const plusDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const meal = (m) => ({ id: m.id, datum: m.day, mahlzeit: Object.keys(KINDS).find((k) => KINDS[k] === m.kind), gericht: m.title, rezeptId: m.recipeId || undefined, personen: m.servings || undefined, notiz: m.note || undefined, aufEinkaufsliste: m.recipeId ? m.shopped : undefined });

  server.registerTool('list_meal_plan', { title: 'Essensplan anzeigen', description: 'Geplante Gerichte je Tag, mit ID zum Ändern oder Entfernen.', inputSchema: { von: DAY.optional().describe('YYYY-MM-DD, Standard heute'), tage: z.number().int().min(1).max(92).optional().describe('Anzahl Tage, Standard 7') }, annotations: RO },
    run(async ({ von, tage }) => {
      const from = von || today();
      return (await api('GET', `/api/meals?from=${from}&to=${plusDays(from, (tage || 7) - 1)}`)).map(meal);
    }));

  server.registerTool('add_meal_plan_entry', {
    title: 'Gericht einplanen',
    description: 'Gericht für einen Tag in den Essensplan eintragen: entweder ein vorhandenes Rezept (rezept) oder freier Text (gericht), z. B. "Reste".',
    inputSchema: {
      datum: DAY.describe('YYYY-MM-DD'), mahlzeit: MAHLZEIT.optional().describe('Standard abend'),
      rezept: z.string().min(1).optional().describe('ID oder Titel eines vorhandenen Rezepts'), gericht: z.string().trim().min(1).max(200).optional().describe('Freier Text ohne Rezept'),
      personen: z.number().int().min(1).max(50).optional().describe('Nur mit Rezept, Standard: Portionen des Rezepts'), notiz: z.string().max(500).optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async (a) => {
    if (!a.rezept === !a.gericht) throw new Error('Bitte entweder rezept oder gericht angeben');
    const r = a.rezept ? await findRecipe(a.rezept, { genau: true }) : null;
    return { eingeplant: meal(await api('POST', '/api/meals', { day: a.datum, kind: KINDS[a.mahlzeit || 'abend'], recipeId: r?.id || null, title: r?.title || a.gericht, servings: r ? a.personen || Math.min(r.servings, 50) : null, note: a.notiz || '' })) };
  }));

  server.registerTool('update_meal_plan_entry', {
    title: 'Essensplan ändern',
    description: 'Eintrag im Essensplan ändern oder auf einen anderen Tag verschieben. Nur angegebene Felder ändern sich.',
    inputSchema: {
      id: z.string().uuid().describe('ID aus list_meal_plan'), datum: DAY.optional().describe('YYYY-MM-DD'), mahlzeit: MAHLZEIT.optional(),
      rezept: z.string().min(1).optional().describe('Anderes Rezept (ID oder Titel)'), gericht: z.string().trim().min(1).max(200).optional().describe('Freier Text statt Rezept'),
      personen: z.number().int().min(1).max(50).optional().describe('Nur mit Rezept'), notiz: z.string().max(500).optional().describe('Leer = Notiz entfernen'),
    },
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, run(async (a) => {
    if (a.rezept && a.gericht) throw new Error('Bitte entweder rezept oder gericht angeben');
    const m = await api('GET', `/api/meals/${a.id}`);
    const r = a.rezept ? await findRecipe(a.rezept, { genau: true }) : null;
    const recipeId = a.gericht ? null : r?.id || m.recipeId;
    return { geaendert: meal(await api('PUT', `/api/meals/${a.id}`, {
      day: a.datum || m.day, kind: a.mahlzeit ? KINDS[a.mahlzeit] : m.kind, recipeId, title: a.gericht || r?.title || m.title,
      servings: recipeId ? a.personen || m.servings || (r ? Math.min(r.servings, 50) : null) : null, note: a.notiz ?? m.note,
    })) };
  }));

  server.registerTool('remove_meal_plan_entry', { title: 'Aus dem Essensplan nehmen', description: 'Eintrag aus dem Essensplan entfernen. Das Rezept bleibt erhalten.', inputSchema: { id: z.string().uuid().describe('ID aus list_meal_plan') }, annotations: { destructiveHint: true, openWorldHint: false } },
    run(async ({ id }) => {
      const m = await api('GET', `/api/meals/${id}`);
      await api('DELETE', `/api/meals/${id}`);
      return { entfernt: m.title, datum: m.day };
    }));

  server.registerTool('meal_plan_to_shopping', {
    title: 'Woche auf die Einkaufsliste',
    description: 'Zutaten aller geplanten Rezepte eines Zeitraums (Standard: 7 Tage ab heute) auf die Einkaufsliste setzen. Gleiche Zutaten werden zusammengezählt. Vergangene Tage und Gerichte, deren Zutaten schon auf der Liste stehen, werden übersprungen.',
    inputSchema: {
      von: DAY.optional().describe('YYYY-MM-DD, Standard heute'), tage: z.number().int().min(1).max(31).optional().describe('Anzahl Tage, Standard 7'),
      ohne: z.array(z.string().min(1).max(120)).max(100).optional().describe('Zutaten, die schon da sind (Name wie im Rezept)'), liste: z.string().optional(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async ({ von, tage, ohne, liste }) => {
    const from = von || today();
    const open = (await api('GET', `/api/meals?from=${from}&to=${plusDays(from, (tage || 7) - 1)}`)).filter((m) => m.recipeId && !m.shopped && m.day >= today());
    if (!open.length) return { hinzugefuegt: 0, hinweis: 'Keine geplanten Rezepte offen: Es ist nichts eingeplant oder die Zutaten stehen schon auf der Liste.' };
    if (open.length > 60) throw new Error('Höchstens 60 Gerichte auf einmal, bitte einen kürzeren Zeitraum wählen');
    const skip = new Set((ohne || []).map((x) => x.trim().toLowerCase()));
    const all = skip.size ? await api('GET', '/api/recipes') : [];
    const names = (m) => all.find((r) => r.id === m.recipeId).ingredients.map((i) => i.name);
    const unknown = [...skip].filter((s) => !open.some((m) => names(m).some((n) => n.toLowerCase() === s)));
    if (unknown.length) throw new Error(`Diese Zutaten kommen in den geplanten Rezepten nicht vor: ${unknown.join(', ')}. Es wurde nichts hinzugefügt.`);
    const r = await api('POST', '/api/meals/to-shopping', {
      listId: liste ? await listId(liste) : null,
      meals: open.map((m) => ({ id: m.id, ...(skip.size ? { only: names(m).filter((n) => !skip.has(n.toLowerCase())) } : {}) })),
    });
    return { gerichte: open.map((m) => `${m.day}: ${m.title}`), hinzugefuegt: r.added };
  }));

  // ---- Budget ----
  server.registerTool('budget_summary', { title: 'Budget', description: 'Einnahmen, Ausgaben und Kategorien eines Monats (Standard: aktueller Monat).', inputSchema: { monat: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM') }, annotations: RO },
    run(async ({ monat }) => {
      const m = monat || today().slice(0, 7);
      const [d, cats] = await Promise.all([api('GET', `/api/budget?month=${m}`), api('GET', '/api/budget/categories')]);
      return {
        monat: m, ausgaben: d.expenses, einnahmen: d.income, saldo: d.income - d.expenses,
        kategorien: cats.map((c) => ({ kategorie: c.name, ausgegeben: d.byCategory[c.id] || 0, limit: c.monthlyLimit })).filter((c) => c.ausgegeben || c.limit),
        letzteBuchungen: d.transactions.slice(0, 10).map((t) => ({ datum: t.bookedOn, betrag: t.amount, text: t.description })),
      };
    }));

  server.registerTool('add_transaction', {
    title: 'Buchung erfassen',
    description: 'Ausgabe (negativer Betrag) oder Einnahme (positiv) erfassen.',
    inputSchema: { betrag: z.number().refine((n) => n !== 0), beschreibung: z.string().max(200), kategorie: z.string().optional().describe('Name der Budget-Kategorie (nur Ausgaben)'), datum: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, run(async (a) => {
    let categoryId = null;
    if (a.betrag < 0 && a.kategorie) {
      const cats = await api('GET', '/api/budget/categories');
      categoryId = cats.find((c) => c.name.toLowerCase().startsWith(a.kategorie.toLowerCase()))?.id || null;
    }
    const t = await api('POST', '/api/budget/transactions', { amount: a.betrag, description: a.beschreibung, categoryId, bookedOn: a.datum || today() });
    return { gebucht: t.description, betrag: t.amount, datum: t.bookedOn };
  }));

  return server;
}

export default async function mcpRoutes(app) {
  // MCP-Endpunkt (Streamable HTTP, zustandslos: pro Anfrage ein frischer Server)
  const handle = async (req, reply) => {
    if (!req.auth?.viaToken) {
      reply.header('WWW-Authenticate', 'Bearer realm="casadu"');
      return reply.code(401).send({ jsonrpc: '2.0', error: { code: -32001, message: 'Zugangsschlüssel fehlt oder ist ungültig (Einstellungen → Verbindungen)' }, id: null });
    }
    if (req.method !== 'POST') return reply.code(405).header('Allow', 'POST').send({ jsonrpc: '2.0', error: { code: -32000, message: 'Nur POST' }, id: null });
    const server = buildServer(app, req.headers.authorization);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    reply.raw.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  };
  app.route({ method: ['GET', 'POST', 'DELETE'], url: '/mcp', handler: handle });
  app.route({ method: ['GET', 'POST', 'DELETE'], url: '/api/mcp', handler: handle });

  // ---- Zugangsschlüssel verwalten (nur im Browser angemeldet) ----
  app.get('/api/tokens', { preHandler: requireBrowser }, async (req) =>
    (await q('SELECT id, name, hint, created_at, last_used, expires_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC', [req.auth.user.id])).rows
      .map((t) => ({ id: t.id, name: t.name, hint: t.hint, createdAt: t.created_at, lastUsed: t.last_used, expiresAt: t.expires_at })));

  app.post('/api/tokens', { preHandler: requireBrowser }, async (req, reply) => {
    const p = z.object({ name: z.string().min(1).max(60), days: z.number().int().min(0).max(3650).optional().default(0) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Bitte einen Namen angeben' });
    const count = await one('SELECT count(*)::int AS n FROM api_tokens WHERE user_id = $1', [req.auth.user.id]);
    if (count.n >= 20) return reply.code(400).send({ error: 'Höchstens 20 Schlüssel pro Mitglied' });
    const token = `${API_TOKEN_PREFIX}${randomToken(32)}`;
    const row = await one(
      `INSERT INTO api_tokens (user_id, name, token_hash, hint, expires_at) VALUES ($1,$2,$3,$4, CASE WHEN $5::int > 0 THEN now() + make_interval(days => $5::int) END) RETURNING id`,
      [req.auth.user.id, seal(p.data.name), sha256(token), token.slice(-4), p.data.days],
    );
    return { id: row.id, token }; // wird nur dieses eine Mal angezeigt
  });

  app.delete('/api/tokens/:id', { preHandler: requireBrowser }, async (req) => {
    await q('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
    return { ok: true };
  });
}
