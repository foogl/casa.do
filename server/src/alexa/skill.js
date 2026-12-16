// Was casadu auf gesprochene Befehle antwortet. Alle Daten laufen über die normale API mit den Rechten des verknüpften Mitglieds.
import { cap, enumerate, findMatches, localDay, parseDate, parseItems, plusDays, sayDay, sayTime, today } from './speech.js';

const HELP = 'Du kannst zum Beispiel sagen: Setz Milch auf die Einkaufsliste. Was steht heute an? Was gibt es morgen zu essen? Oder: Müll ist erledigt.';
const DONE = /^(?:nein|nee|nö|danke|nein danke|nichts|nichts mehr|fertig|das wars|das war's|das war alles|stopp?|ende|genug)$/i;
const KINDS = { breakfast: 'zum Frühstück', lunch: 'mittags', dinner: 'abends' };
const DAYTIME = { MO: '09:00', AF: '15:00', EV: '19:00', NI: '21:00' };

/** ctx: { api(method, url, body) }; liefert { say, ask?, elicit? } */
export async function answer(request, ctx) {
  if (request.type === 'LaunchRequest') return { say: 'Hallo, hier ist casadu. Was kann ich tun?', ask: HELP };
  const { intent } = request;
  const slot = (n) => { const v = intent.slots?.[n]?.value; return v && v !== '?' ? String(v).trim() : ''; };
  const handler = INTENTS[intent.name];
  return handler ? handler(slot, ctx) : { say: `Das habe ich nicht verstanden. ${HELP}`, ask: HELP };
}

const INTENTS = {
  'AMAZON.HelpIntent': async () => ({ say: HELP, ask: 'Was kann ich tun?' }),
  'AMAZON.StopIntent': async () => ({ say: 'Bis bald.', end: true }),
  'AMAZON.NoIntent': async () => ({ say: 'Alles klar.', end: true }),
  'AMAZON.YesIntent': async () => ({ say: 'Was denn?', ask: 'Was kann ich tun?' }),
  'AMAZON.CancelIntent': async () => ({ say: 'Okay.', end: true }),
  'AMAZON.NavigateHomeIntent': async () => ({ say: 'Okay.', end: true }),

  // ---- Einkauf ----
  async AddShoppingIntent(slot, { api }) {
    if (DONE.test(slot('Artikel'))) return { say: 'Alles klar.', end: true };
    const items = parseItems(slot('Artikel'), await ownNames(api));
    if (!items.length) return { say: 'Was soll auf die Einkaufsliste?', elicit: 'Artikel' };
    const list = await firstList(api);
    const before = await openItems(api, list.id);
    const has = (i) => before.some((b) => b.name.toLowerCase() === i.name.toLowerCase() && (!i.quantity || i.quantity === b.quantity));
    const fresh = items.filter((i) => !has(i)); const there = items.filter(has);
    if (fresh.length) await api('POST', `/api/shopping/lists/${list.id}/items`, { items: fresh });
    const say = [];
    if (fresh.length) say.push(`Ich habe ${enumerate(fresh.map(sayItem))} auf die Einkaufsliste gesetzt.`);
    if (there.length) say.push(`${enumerate(there.map(sayItem))} ${fresh.length ? 'hattest du schon' : 'hast du schon'} drauf.`);
    return { say: say.join(' '), more: 'Artikel' };
  },
  async ReadShoppingIntent(slot, { api }) {
    const items = await openItems(api, (await firstList(api)).id);
    if (!items.length) return { say: 'Die Einkaufsliste ist leer.' };
    return { say: `Auf der Einkaufsliste ${items.length > 1 ? `stehen ${items.length} Artikel` : 'steht ein Artikel'}: ${enumerate(items.map(sayItem), 20)}.` };
  },
  async CheckShoppingIntent(slot, { api }) {
    const open = await openItems(api, (await firstList(api)).id);
    const done = []; const missing = [];
    for (const want of parseItems(slot('Artikel'), [...await ownNames(api), ...open.map((i) => i.name)])) {
      const hit = single(findMatches(want.name, open, (i) => i.name), (i) => i.name);
      if (!hit) { missing.push(want.name); continue; }
      if (!done.includes(hit)) { await api('PATCH', `/api/shopping/items/${hit.id}`, { checked: true }); done.push(hit); }
    }
    const say = [];
    if (done.length) say.push(`${enumerate(done.map((i) => i.name))} abgehakt.`);
    if (missing.length) say.push(`${enumerate(missing)} habe ich auf der Einkaufsliste nicht eindeutig gefunden.`);
    return { say: say.join(' ') || 'Welchen Artikel soll ich abhaken?', ...(say.length ? {} : { ask: 'Sag zum Beispiel: Ich habe Milch gekauft.' }) };
  },

  // ---- Aufgaben und To-dos ----
  async ReadTasksIntent(slot, { api }) {
    const now = today();
    const [tasks, name] = [await openTasks(api), await nameOf(api)];
    const due = tasks.filter((t) => t.due && t.due <= now);
    if (due.length) return { say: `Bis heute fällig: ${enumerate(due.map((t) => sayTask(t, name)))}.` };
    const next = tasks.filter((t) => t.due).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);
    return { say: next.length ? `Heute ist nichts fällig. Als Nächstes: ${enumerate(next.map((t) => `${sayDay(t.due)} ${sayTask(t, name)}`))}.` : 'Es sind keine Aufgaben fällig.' };
  },
  async CompleteTaskIntent(slot, { api }) { return complete(slot('Aufgabe'), await openTasks(api), api); },
  async CheckAnyIntent(slot, { api }) {
    const spoken = slot('Eintrag');
    const items = (await openItems(api, (await firstList(api)).id)).map((i) => ({ ...i, kind: 'item', title: i.name }));
    return complete(spoken, [...await openTasks(api), ...items], api);
  },
  async AddTaskIntent(slot, { api }) {
    const title = cap(slot('Aufgabentitel'));
    if (!title) return { say: 'Wie heißt die Aufgabe?', elicit: 'Aufgabentitel' };
    const d = parseDate(slot('Datum'));
    // "diese Woche" oder "am Wochenende" heißt: fällig am letzten Tag des Zeitraums
    const due = d ? plusDays(d.from, d.days - 1) : today();
    const c = await api('POST', '/api/chores', { title: title.slice(0, 120), points: 2, dueDate: due });
    return { say: `Aufgabe ${c.title} angelegt, fällig ${sayDay(due)}.` };
  },

  // ---- Termine ----
  async AgendaIntent(slot, { api }) {
    const d = parseDate(slot('Datum')) || { from: today(), days: 1 };
    const to = plusDays(d.from, d.days);
    const [events, tasks, name] = await Promise.all([dayEvents(api, d.from, to), openTasks(api), nameOf(api)]);
    const single = d.days === 1; const now = today();
    const say = [];
    if (events.length) say.push(enumerate(events.map((e) => {
      const day = localDay(e.start) < d.from ? d.from : localDay(e.start);
      return [single ? '' : sayDay(day), e.allDay || localDay(e.start) < d.from ? (single ? 'ganztägig' : '') : `um ${sayTime(e.start)}`, e.title].filter(Boolean).join(' ');
    })));
    const due = tasks.filter((t) => t.due && t.due < to && (t.due >= d.from || (d.from <= now && now < to)));
    const when = single ? cap(sayDay(d.from)) : 'In dem Zeitraum';
    const text = [];
    if (say.length) text.push(`${when}: ${say[0]}.`);
    if (due.length) text.push(`${events.length ? 'Außerdem zu erledigen' : `${when} keine Termine. Zu erledigen`}: ${enumerate(due.map((t) => sayTask(t, name)))}.`);
    return { say: text.join(' ') || `${when} steht nichts an.` };
  },
  async AddEventIntent(slot, { api }) {
    const title = cap(slot('Termintitel'));
    if (!title) return { say: 'Wie heißt der Termin?', elicit: 'Termintitel' };
    const d = parseDate(slot('Datum'));
    if (!d || d.days !== 1) return { say: `An welchem Tag ist ${title}?`, elicit: 'Datum' };
    const t = slot('Uhrzeit'); const time = DAYTIME[t] || (/^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : null);
    const start = new Date(`${d.from}T${time || '00:00'}:00`);
    const end = time ? new Date(+start + 3600_000) : new Date(`${plusDays(d.from, 1)}T00:00:00`);
    const e = await api('POST', '/api/events', { title: title.slice(0, 160), description: '', location: '', category: 'termin', start: start.toISOString(), end: end.toISOString(), allDay: !time, participants: [] });
    return { say: `${e.title} ist eingetragen, ${sayDay(d.from)} ${time ? `um ${sayTime(start)}` : 'ganztägig'}.` };
  },

  // ---- Essensplan ----
  async MealIntent(slot, { api }) {
    const d = parseDate(slot('Datum')) || { from: today(), days: 1 };
    const meals = await api('GET', `/api/meals?from=${d.from}&to=${plusDays(d.from, d.days - 1)}`);
    if (!meals.length) return { say: d.days === 1 ? `${cap(sayDay(d.from))} ist noch nichts geplant.` : 'In dem Zeitraum ist noch nichts geplant.' };
    if (d.days === 1) return { say: `${cap(sayDay(d.from))} gibt es ${enumerate(meals.map((m) => `${KINDS[m.kind]} ${m.title}`))}.` };
    return { say: `Geplant ist: ${enumerate(meals.map((m) => `${sayDay(m.day)} ${KINDS[m.kind]} ${m.title}`), 21)}.` };
  },
};

// ---- Helfer ----
/** Selbst gelernte Artikel des Haushalts */
const ownNames = async (api) => (await api('GET', '/api/shopping/catalog')).filter((g) => g.own).map((g) => g.name);
async function firstList(api) {
  const l = (await api('GET', '/api/shopping')).lists[0];
  if (!l) throw new Error('Keine Einkaufsliste');
  return l;
}
const openItems = async (api, listId) => (await api('GET', `/api/shopping/lists/${listId}/items`)).filter((i) => !i.checked);
const UNITS = { l: 'Liter', ml: 'Milliliter', g: 'Gramm', kg: 'Kilo' };
const sayItem = (i) => [String(i.quantity || '').replace(/(\d)\s*(ml|kg|l|g)$/i, (_, n, u) => `${n} ${UNITS[u.toLowerCase()]}`), i.name].filter(Boolean).join(' ');

/** Offene Haushaltsaufgaben und eigene To-dos zusammen, nach Fälligkeit */
async function openTasks(api) {
  const [chores, todos] = await Promise.all([api('GET', '/api/chores'), api('GET', '/api/todos')]);
  return [
    ...chores.map((c) => ({ kind: 'chore', id: c.id, title: c.title, due: c.dueDate, assignee: c.assignee })),
    ...todos.items.filter((t) => !t.done).map((t) => ({ kind: 'todo', id: t.id, title: t.title, due: t.dueDate })),
  ].sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
}
async function nameOf(api) {
  const ms = await api('GET', '/api/members');
  return (id) => ms.find((m) => m.id === id)?.name.split(' ')[0] || '';
}
const sayTask = (t, name) => `${t.title}${t.assignee && name(t.assignee) ? ` für ${name(t.assignee)}` : ''}`;

async function dayEvents(api, from, to) {
  const a = new Date(`${from}T00:00:00`); const b = new Date(`${to}T00:00:00`);
  const all = await api('GET', `/api/calendar?from=${encodeURIComponent(a.toISOString())}&to=${encodeURIComponent(b.toISOString())}`);
  return all.filter((e) => e.source !== 'chore').sort((x, y) => new Date(x.start) - new Date(y.start));
}

/** Eindeutiger Treffer; mehrere Einträge mit gleichem Titel gelten als einer (der zuerst fällige) */
const single = (hits, title) => (new Set(hits.map((h) => title(h).toLowerCase())).size === 1 ? hits[0] : null);

async function complete(spoken, list, api) {
  if (!spoken) return { say: 'Was soll ich abhaken?', ask: 'Sag zum Beispiel: Müll ist erledigt.' };
  const hits = findMatches(spoken, list, (t) => t.title);
  if (!hits.length) return { say: `${cap(spoken)} habe ich nicht gefunden.` };
  const shop = hits.filter((h) => h.kind === 'item'); const tasks = hits.filter((h) => h.kind !== 'item');
  if (shop.length && tasks.length) return { say: `${cap(spoken)} gibt es als Aufgabe und auf der Einkaufsliste. Sag entweder: Ich habe ${spoken} gekauft. Oder: ${spoken} ist erledigt.`, ask: 'Gekauft oder erledigt?' };
  const hit = single(hits, (t) => t.title);
  if (!hit) return { say: `Das passt auf mehrere Einträge: ${enumerate([...new Set(hits.map((h) => h.title))], 4)}. Welchen meinst du?`, ask: 'Sag zum Beispiel: Müll ist erledigt.' };
  if (hit.kind === 'item') { await api('PATCH', `/api/shopping/items/${hit.id}`, { checked: true }); return { say: `${hit.title} abgehakt.` }; }
  if (hit.kind === 'todo') { await api('POST', `/api/todos/${hit.id}/done`, { done: true }); return { say: `${hit.title} ist erledigt.` }; }
  const r = await api('POST', `/api/chores/${hit.id}/complete`);
  const p = r.earned?.points;
  return { say: `${hit.title} ist erledigt.${p ? ` Das gibt ${p === 1 ? 'einen Punkt' : `${p} Punkte`}.` : ''}` };
}
