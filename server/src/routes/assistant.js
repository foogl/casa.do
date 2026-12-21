import { z } from 'zod';
import { q } from '../db.js';
import { requireUser } from '../auth.js';
import { aiJson, aiConfig, AiError } from '../ai.js';
import { broadcast } from '../live.js';
import { getSetting } from '../settings.js';
import { createChore, completeChore } from './chores.js';
import { addItems, defaultListId, CATEGORY_ORDER, visibleSql } from './shopping.js';
import { createEvent } from './calendar.js';
import { createTransaction } from './budget.js';
import { createRecipe, recipeSchema } from './recipes.js';

const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });

const RECIPE = {
  type: 'object', additionalProperties: false,
  required: ['title', 'description', 'servings', 'prepMinutes', 'cookMinutes', 'ingredients', 'steps', 'tags'],
  properties: {
    title: { type: 'string' }, description: { type: 'string' }, servings: { type: 'integer' },
    prepMinutes: { type: ['integer', 'null'] }, cookMinutes: { type: ['integer', 'null'] },
    ingredients: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['amount', 'unit', 'name'], properties: { amount: { type: 'string' }, unit: { type: 'string' }, name: { type: 'string' } } } },
    steps: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

const ASSIST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'shopping_items', 'tasks', 'events', 'transactions', 'recipe', 'complete_tasks', 'check_items', 'suggestions'],
  properties: {
    reply: { type: 'string' },
    complete_tasks: { type: 'array', items: { type: 'string' } },
    check_items: { type: 'array', items: { type: 'string' } },
    suggestions: { type: 'array', items: { type: 'string' } },
    shopping_items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'quantity'], properties: { name: { type: 'string' }, quantity: { type: 'string' } } } },
    tasks: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'emoji', 'points', 'repeat_every', 'repeat_unit', 'assignee', 'due_date'],
        properties: {
          title: { type: 'string' }, emoji: { type: 'string', enum: ['clean', 'spray', 'dishes', 'trash', 'recycle', 'laundry', 'bath', 'toilet', 'shower', 'bed', 'sofa', 'plant', 'garden', 'dog', 'cat', 'cart', 'fridge', 'cook', 'car', 'tools', 'package', 'baby', 'light', 'home'] }, points: { type: 'integer' },
          repeat_every: { type: ['integer', 'null'] },
          repeat_unit: nullable({ type: 'string', enum: ['day', 'week', 'month'] }),
          assignee: { type: ['string', 'null'] },
          due_date: { type: ['string', 'null'] },
        },
      },
    },
    events: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['title', 'start', 'end', 'all_day', 'location', 'category'],
        properties: {
          title: { type: 'string' }, start: { type: 'string' }, end: { type: ['string', 'null'] },
          all_day: { type: 'boolean' }, location: { type: 'string' },
          category: { type: 'string', enum: ['termin', 'arzt', 'schule', 'arbeit', 'geburtstag', 'handwerker', 'freizeit'] },
        },
      },
    },
    transactions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['amount', 'description', 'category', 'date'],
        properties: { amount: { type: 'number' }, description: { type: 'string' }, category: { type: ['string', 'null'] }, date: { type: ['string', 'null'] } },
      },
    },
    recipe: nullable(RECIPE),
  },
};

const MODULE_HINTS = {
  aufgaben: 'Der Nutzer ist im Bereich Aufgaben/Putzplan.',
  einkauf: 'Der Nutzer ist im Bereich Einkaufsliste.',
  kalender: 'Der Nutzer ist im Bereich Kalender/Termine.',
  termine: 'Der Nutzer ist im Bereich Termine.',
  rezepte: 'Der Nutzer ist im Bereich Rezepte.',
  budget: 'Der Nutzer ist im Bereich Haushaltsbudget.',
  start: 'Der Nutzer ist auf der Startseite.',
};

function berlinNow() {
  const d = new Date();
  const fmt = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZoneName: 'shortOffset' });
  return fmt.format(d);
}

const fmtDay = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });
const fmtTime = (d) => new Date(d).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

async function buildContext(module, user) {
  const all = module === 'start';
  const parts = [];
  const members = (await q('SELECT id, display_name FROM users WHERE NOT disabled ORDER BY created_at')).rows;
  const nameOf = (id) => members.find((m) => m.id === id)?.display_name || 'niemand';
  parts.push(`Mitglieder: ${members.map((m) => m.display_name).join(', ')}. Der fragende Nutzer heißt ${user.name}.`);
  if (all || module === 'aufgaben' || module === 'kalender') {
    const r = await q(`SELECT title, emoji, due_date, assignee, points, repeat_unit FROM chores WHERE NOT done ORDER BY due_date NULLS LAST LIMIT 60`);
    parts.push(`Offene Aufgaben: ${r.rows.map((c) => `${c.title} (${nameOf(c.assignee)}, fällig ${c.due_date ? fmtDay(c.due_date) : '-'}${c.repeat_unit ? ', wiederkehrend' : ''})`).join('; ') || 'keine'}`);
    const st = await q(`SELECT user_id, sum(points)::int AS p FROM chore_completions WHERE done_at >= date_trunc('month', now()) GROUP BY user_id`);
    if (st.rows.length) parts.push(`Punkte diesen Monat: ${st.rows.map((x) => `${nameOf(x.user_id)} ${x.p}`).join(', ')}`);
  }
  if (all || ['einkauf', 'rezepte'].includes(module)) {
    const r = await q(`SELECT i.name, i.quantity FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE NOT i.checked AND ${visibleSql('l', 1)} ORDER BY i.created_at LIMIT 100`, [user.id]);
    parts.push(`Auf der Einkaufsliste: ${r.rows.map((i) => `${i.name}${i.quantity ? ` (${i.quantity})` : ''}`).join(', ') || 'nichts'}`);
  }
  if (all || ['kalender', 'termine'].includes(module)) {
    const r = await q(`SELECT title, start_at, all_day, location FROM events WHERE end_at > now() AND start_at < now() + interval '21 days' ORDER BY start_at LIMIT 50`);
    parts.push(`Nächste Termine (App): ${r.rows.map((e) => `${e.title} ${e.all_day ? `am ${fmtDay(e.start_at)} (ganztägig)` : `am ${fmtTime(e.start_at)}`}${e.location ? ` in ${e.location}` : ''}`).join('; ') || 'keine'}`);
    const x = await q(
      `SELECT c.title, c.start_at, c.all_day FROM calendar_cache c JOIN calendar_sources s ON s.id = c.source_id
        WHERE (s.shared OR s.user_id = $1) AND c.end_at > now() AND c.start_at < now() + interval '14 days' ORDER BY c.start_at LIMIT 40`,
      [user.id],
    );
    if (x.rows.length) parts.push(`Aus den Handy-Kalendern: ${x.rows.map((e) => `${e.title} ${e.all_day ? `am ${fmtDay(e.start_at)}` : `am ${fmtTime(e.start_at)}`}`).join('; ')}`);
  }
  if (all || module === 'budget') {
    const cats = (await q('SELECT id, name, monthly_limit FROM budget_categories ORDER BY sort')).rows;
    const txs = (await q(`SELECT amount, category_id FROM transactions WHERE booked_on >= date_trunc('month', current_date)`)).rows;
    const spent = (id) => -txs.filter((t) => t.category_id === id && Number(t.amount) < 0).reduce((s, t) => s + Number(t.amount), 0);
    const total = -txs.filter((t) => Number(t.amount) < 0).reduce((s, t) => s + Number(t.amount), 0);
    const income = txs.filter((t) => Number(t.amount) > 0).reduce((s, t) => s + Number(t.amount), 0);
    parts.push(`Budget diesen Monat: Ausgaben ${total.toFixed(2)} €, Einnahmen ${income.toFixed(2)} €. Kategorien: ${cats.map((c) => `${c.name} ${spent(c.id).toFixed(2)} €${c.monthly_limit ? ` von ${Number(c.monthly_limit).toFixed(0)} €` : ''}`).join(', ')}`);
  }
  if (all || module === 'rezepte') {
    const r = await q('SELECT title, favorite FROM recipes ORDER BY favorite DESC, updated_at DESC LIMIT 80');
    parts.push(`Rezepte in der Sammlung: ${r.rows.map((x) => `${x.title}${x.favorite ? ' ♥' : ''}`).join(', ') || 'keine'}`);
  }
  return parts.join('\n');
}

// ---------- Pseudonymisierung: echte Namen verlassen den Server nicht ----------
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function makePseudonymizer(householdName) {
  const members = (await q('SELECT display_name FROM users WHERE NOT disabled ORDER BY created_at')).rows.map((r) => r.display_name);
  const pairs = [];
  members.forEach((full, i) => {
    const alias = `Person ${String.fromCharCode(65 + (i % 26))}`;
    pairs.push([full, alias]);
    const first = full.split(' ')[0];
    if (first !== full) pairs.push([first, alias]);
  });
  if (householdName) pairs.push([householdName, 'Haushalt']);
  pairs.sort((a, b) => b[0].length - a[0].length);
  const word = (s) => new RegExp(`(?<![\\p{L}\\p{N}])${escRe(s)}(?![\\p{L}\\p{N}])`, 'giu');
  const hide = (text) => {
    let t = String(text).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[E-Mail]');
    for (const [real, alias] of pairs) if (real.length > 1) t = t.replace(word(real), alias);
    return t;
  };
  const back = [...new Map(pairs.filter(([, a]) => a !== 'Haushalt').map(([real, alias]) => [alias, real.split(' ')[0]])).entries()];
  const restoreStr = (text) => {
    let t = String(text);
    for (const [alias, real] of back) t = t.replace(word(alias), real);
    return t;
  };
  const restore = (v) => {
    if (typeof v === 'string') return restoreStr(v);
    if (Array.isArray(v)) return v.map(restore);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, restore(x)]));
    return v;
  };
  return { hide, restore };
}

const SYSTEM = `Du bist der freundliche Haushalts-Assistent einer deutschsprachigen Familien-App ("casa.do").
Du kennst den aktuellen Stand aller Bereiche (Aufgaben, Einkauf, Kalender, Budget, Rezepte) und beantwortest Fragen dazu.
Du kannst Änderungen vorbereiten, die der Nutzer mit einem Klick übernimmt: Einkaufsartikel, Aufgaben (Putzplan), Termine, Buchungen fürs Budget, ein Rezept,
erledigte Aufgaben abhaken (complete_tasks = exakte Titel offener Aufgaben) und gekaufte Artikel abhaken (check_items = exakte Artikelnamen der Liste).
Sei proaktiv: Wenn dir etwas auffällt (überfällige Aufgaben, Budget fast aufgebraucht, Zutaten fehlen für ein Rezept, Termin morgen), weise kurz darauf hin.
Regeln:
- Antworte in "reply" kurz, herzlich und auf Deutsch (max. 4 Sätze). Erwähne, was du vorbereitet hast.
- Fülle nur die Listen, die zur Bitte passen; alle anderen bleiben leer bzw. recipe = null.
- Termine: "start"/"end" als ISO-8601 mit Zeitzonen-Offset (Europe/Berlin). Ganztägig: all_day=true und start um 00:00.
- Aufgaben: repeat_unit/repeat_every nur bei wiederkehrenden Aufgaben, sonst null. assignee = Name eines Mitglieds oder null. due_date als YYYY-MM-DD oder null. points 1-5 je nach Aufwand. emoji = passender Icon-Schlüssel aus der Liste (z. B. bath fürs Bad, trash für Müll, dishes für Geschirr). Verwende in Antworten keine Emojis.
- Budget: Ausgaben als negative Beträge, Einnahmen positiv. category = einer der vorhandenen Kategorienamen oder null.
- Einkauf: Artikel einzeln, quantity kurz ("2", "500 g") oder leer.
- suggestions: 2-3 kurze, konkrete Folgefragen oder nächste Schritte aus Sicht des Nutzers (z. B. "Setz die Zutaten auf die Liste").
- Personen heißen im Kontext "Person A", "Person B" usw. – verwende genau diese Bezeichnungen.
- Erfinde keine Fakten über den Haushalt; nutze den Kontext.`;

const applySchema = z.object({
  shopping_items: z.array(z.object({ name: z.string().min(1).max(120), quantity: z.string().max(40).optional().default('') })).max(100).optional().default([]),
  tasks: z.array(z.object({
    title: z.string().min(1).max(120), emoji: z.string().max(16).optional().default(''), points: z.coerce.number().int().min(0).max(100).optional().default(1),
    repeat_every: z.coerce.number().int().min(1).max(365).nullable().optional(), repeat_unit: z.enum(['day', 'week', 'month']).nullable().optional(),
    assignee: z.string().max(60).nullable().optional(), due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })).max(50).optional().default([]),
  events: z.array(z.object({
    title: z.string().min(1).max(200), start: z.string().datetime({ offset: true }), end: z.string().datetime({ offset: true }).nullable().optional(),
    all_day: z.boolean().optional().default(false), location: z.string().max(300).optional().default(''), category: z.string().max(30).optional().default('termin'),
  })).max(50).optional().default([]),
  transactions: z.array(z.object({
    amount: z.coerce.number(), description: z.string().max(200).optional().default(''), category: z.string().max(40).nullable().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  })).max(50).optional().default([]),
  recipe: recipeSchema.nullable().optional(),
  complete_tasks: z.array(z.string().max(200)).max(50).optional().default([]),
  check_items: z.array(z.string().max(200)).max(100).optional().default([]),
});

export default async function assistantRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/assistant/status', async () => {
    const cfg = await aiConfig();
    return { enabled: !!cfg, provider: cfg?.provider || null };
  });

  // Passende Vorschläge für die Startseite – ohne KI-Kosten aus den aktuellen Daten berechnet
  app.get('/api/assistant/suggestions', async (req) => {
    const uid = req.auth.user.id;
    const out = [];
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
    const mine = (await q('SELECT title, due_date FROM chores WHERE NOT done AND assignee = $1 AND due_date <= $2::date', [uid, today])).rows;
    if (mine.length) out.push({ icon: '✅', text: mine.length === 1 ? `Ich habe „${mine[0].title}“ erledigt` : 'Was ist heute bei mir fällig?' });
    const tomorrow = (await q(`SELECT count(*)::int AS n FROM events WHERE start_at >= ($1::date + 1) AND start_at < ($1::date + 2)`, [today])).rows[0].n;
    if (tomorrow) out.push({ icon: '📅', text: 'Was steht morgen an?' });
    const shop = (await q(`SELECT count(*)::int AS n FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE NOT i.checked AND ${visibleSql('l', 1)}`, [uid])).rows[0].n;
    const recipes = (await q('SELECT count(*)::int AS n FROM recipes')).rows[0].n;
    const h = Number(new Date().toLocaleString('de-DE', { hour: 'numeric', hour12: false, timeZone: 'Europe/Berlin' }));
    if (h >= 10 && h < 19) out.push({ icon: '🍳', text: recipes ? 'Was kochen wir heute? Schlag was aus unseren Rezepten vor' : 'Was könnten wir heute kochen?' });
    if (shop) out.push({ icon: '🛒', text: 'Was fehlt noch auf der Einkaufsliste für die Woche?' });
    const cats = (await q('SELECT id, name, monthly_limit FROM budget_categories')).rows.filter((c) => c.monthly_limit);
    if (cats.length) {
      const txs = (await q(`SELECT amount, category_id FROM transactions WHERE booked_on >= date_trunc('month', current_date)`)).rows;
      const tight = cats.find((c) => -txs.filter((t) => t.category_id === c.id && t.amount < 0).reduce((s, t) => s + t.amount, 0) >= 0.8 * c.monthly_limit);
      if (tight) out.push({ icon: '💶', text: `Wie steht unser Budget bei ${tight.name}?` });
    }
    const dow = new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Europe/Berlin' });
    if (dow === 'Sun' || dow === 'Mon') out.push({ icon: '🗓️', text: 'Plane die Woche: Essen, Einkauf und wer welche Aufgabe macht' });
    if (dow === 'Fri' || dow === 'Sat') out.push({ icon: '🧹', text: 'Was sollten wir am Wochenende im Haushalt erledigen?' });
    out.push({ icon: '✨', text: 'Fass zusammen, was gerade bei uns ansteht' });
    return out.slice(0, 5);
  });

  app.post('/api/assistant', { bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
    const p = z.object({
      module: z.string().max(20).optional().default('start'),
      message: z.string().min(1).max(4000),
      history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) })).max(12).optional().default([]),
      image: z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().max(11_000_000) }).optional(),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Anfrage' });
    const household = await getSetting('household', { name: 'Zuhause' });
    const ctx = await buildContext(p.data.module, req.auth.user);
    const pseudo = await makePseudonymizer(household.name);
    const history = p.data.history.map((h) => `${h.role === 'user' ? 'Nutzer' : 'Assistent'}: ${h.text}`).join('\n');
    const user = [
      `Jetzt ist ${berlinNow()} (Zeitzone Europe/Berlin).`,
      MODULE_HINTS[p.data.module] || '',
      `Einkaufs-Kategorien: ${CATEGORY_ORDER.join(', ')}`,
      ctx,
      history ? `Bisheriger Verlauf:\n${history}` : '',
      `Neue Nachricht des Nutzers: ${p.data.message}`,
    ].filter(Boolean).join('\n\n');
    try {
      const raw = await aiJson({ system: SYSTEM, user: pseudo.hide(user), images: p.data.image ? [p.data.image] : [], schema: ASSIST_SCHEMA, maxTokens: 8000 });
      const out = pseudo.restore(raw);
      return {
        reply: String(out.reply || ''),
        suggestions: (out.suggestions || []).filter((x) => typeof x === 'string').slice(0, 3),
        actions: {
          shopping_items: out.shopping_items || [], tasks: out.tasks || [], events: out.events || [],
          transactions: out.transactions || [], recipe: out.recipe || null,
          complete_tasks: out.complete_tasks || [], check_items: out.check_items || [],
        },
      };
    } catch (e) {
      if (e instanceof AiError) return reply.code(400).send({ error: e.message });
      throw e;
    }
  });

  // Vorschläge übernehmen (der Nutzer bestätigt in der App)
  app.post('/api/assistant/apply', async (req, reply) => {
    const p = applySchema.safeParse(req.body?.actions);
    if (!p.success) return reply.code(400).send({ error: `Vorschlag ungültig: ${p.error.issues[0]?.path?.join('.')} ${p.error.issues[0]?.message}` });
    const a = p.data;
    const uid = req.auth.user.id;
    const members = (await q('SELECT id, display_name FROM users WHERE NOT disabled')).rows;
    const findMember = (name) => {
      if (!name) return null;
      const n = name.toLowerCase();
      return members.find((m) => m.display_name.toLowerCase() === n)?.id || members.find((m) => m.display_name.toLowerCase().startsWith(n))?.id || null;
    };
    const done = { shopping: 0, tasks: 0, events: 0, transactions: 0, recipe: null, completed: 0, checked: 0 };
    const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
    if (a.complete_tasks.length) {
      const open = (await q('SELECT id, title FROM chores WHERE NOT done')).rows;
      for (const t of a.complete_tasks) {
        const c = open.find((o) => norm(o.title) === norm(t)) || open.find((o) => norm(o.title).includes(norm(t)) || norm(t).includes(norm(o.title)));
        if (c && await completeChore(c.id, uid)) { done.completed++; open.splice(open.indexOf(c), 1); }
      }
      if (done.completed) broadcast('chores', uid);
    }
    if (a.check_items.length) {
      const items = (await q(`SELECT i.id, i.name FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE NOT i.checked AND ${visibleSql('l', 1)}`, [uid])).rows;
      for (const t of a.check_items) {
        const it = items.find((o) => norm(o.name) === norm(t)) || items.find((o) => norm(o.name).includes(norm(t)));
        if (it) { await q('UPDATE shopping_items SET checked = true, checked_at = now(), checked_by = $2 WHERE id = $1', [it.id, uid]); done.checked++; items.splice(items.indexOf(it), 1); }
      }
      if (done.checked) broadcast('shopping', uid);
    }
    if (a.shopping_items.length) {
      done.shopping = (await addItems(await defaultListId(uid), a.shopping_items, uid)).length;
      broadcast('shopping', uid);
    }
    for (const t of a.tasks) {
      const assignee = findMember(t.assignee);
      await createChore({
        title: t.title, notes: '', emoji: t.emoji, points: t.points, repeatEvery: t.repeat_unit ? (t.repeat_every || 1) : null,
        repeatUnit: t.repeat_unit || null, rotation: t.repeat_unit ? members.map((m) => m.id) : [], assignee, dueDate: t.due_date || null,
      }, uid);
      done.tasks++;
    }
    if (a.tasks.length) broadcast('chores', uid);
    for (const e of a.events) {
      await createEvent({ title: e.title, start: e.start, end: e.end || null, allDay: e.all_day, location: e.location, category: e.category, description: '', participants: [] }, uid);
      done.events++;
    }
    if (a.events.length) broadcast('calendar', uid);
    if (a.transactions.length) {
      const cats = (await q('SELECT id, name FROM budget_categories')).rows;
      for (const t of a.transactions) {
        if (!t.amount) continue;
        const cat = cats.find((c) => c.name.toLowerCase() === String(t.category || '').toLowerCase());
        await createTransaction({ amount: t.amount, description: t.description, categoryId: cat?.id || null, bookedOn: t.date || undefined, paidBy: uid }, uid);
        done.transactions++;
      }
      broadcast('budget', uid);
    }
    if (a.recipe) {
      done.recipe = (await createRecipe(recipeSchema.parse(a.recipe), uid)).id;
      broadcast('recipes', uid);
    }
    return done;
  });
}
