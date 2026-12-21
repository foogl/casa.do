// Schnittstelle für die Android-App: Gerät koppeln und Timeline für das Homescreen-Widget.
// Erledigen geht über die normalen Endpunkte (/api/chores/:id/complete, /api/todos/:id/done).
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser, requireBrowser, API_TOKEN_PREFIX } from '../auth.js';
import { randomToken, seal, sha256 } from '../crypto.js';
import { CATEGORY_COLORS } from './calendar.js';
import { myTodos, myLists } from './todos.js';
import { VERSION } from '../version.js';

const TZ = process.env.TZ || 'Europe/Berlin';
const dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('de-DE', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const labelFmt = new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });

export const localDay = (d) => dayFmt.format(new Date(d));
const localTime = (d) => timeFmt.format(new Date(d));
const ymd = (d) => (typeof d === 'string' ? d.slice(0, 10) : localDay(d));
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);

function dayLabel(day, today) {
  const d = diffDays(day, today);
  if (d === 0) return 'Heute';
  if (d === 1) return 'Morgen';
  return labelFmt.format(new Date(`${day}T12:00:00Z`));
}

function overdueLabel(n) {
  if (n <= 0) return '';
  if (n === 1) return 'seit gestern überfällig';
  return `seit ${n} Tagen überfällig`;
}

/**
 * Alles für die Timeline: Termine (casadu + angezeigte Kalender), Haushaltsaufgaben, persönliche To-dos.
 * Nicht erledigte Aufgaben/To-dos mit Fälligkeit in der Vergangenheit stehen immer unter „Heute“ (überfällig),
 * To-dos ohne Datum ebenfalls unter „Heute“.
 */
export async function buildTimeline(user, { days = 14, chores: choreScope = 'mine', now = new Date() } = {}) {
  const today = localDay(now);
  const last = addDays(today, days - 1);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 2 * 86400000); // großzügig, Zeitzonen
  const to = new Date(Date.parse(`${last}T00:00:00Z`) + 2 * 86400000);
  const uid = user.id;

  const [ev, ext, ch, todos, lists] = await Promise.all([
    q('SELECT * FROM events WHERE start_at < $2 AND end_at > $1 ORDER BY start_at', [from, to]),
    q(
      `SELECT c.*, s.name AS source_name, s.color FROM calendar_cache c JOIN calendar_sources s ON s.id = c.source_id
        WHERE c.start_at < $2 AND c.end_at > $1 AND (s.shared OR s.user_id = $3) ORDER BY c.start_at`,
      [from, to, uid],
    ),
    q(
      `SELECT c.id, c.title, c.emoji, c.due_date, c.assignee, c.points, c.repeat_unit, u.color, u.display_name
         FROM chores c LEFT JOIN users u ON u.id = c.assignee
        WHERE NOT c.done AND c.due_date <= $1::date ${choreScope === 'mine' ? 'AND (c.assignee = $2 OR c.assignee IS NULL)' : 'AND $2::uuid IS NOT NULL'}
        ORDER BY c.due_date, c.created_at`,
      [last, uid],
    ),
    myTodos(uid),
    myLists(uid),
  ]);

  const byDay = new Map();
  const push = (day, item) => {
    if (day < today || day > last) return;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(item);
  };

  // ---- Termine ----
  // Wie im Kalender: Termine, die es als casadu-Termin und in einem angezeigten Kalender gibt, nur einmal
  const key = (e) => `${String(e.title).trim().toLowerCase()}|${+new Date(e.start_at)}|${+new Date(e.end_at)}`;
  const extByKey = new Map(ext.rows.map((e) => [key(e), e]));
  const own = new Set(ev.rows.map(key));
  const events = [
    ...ev.rows.map((e) => ({ id: e.id, title: e.title, location: e.location, start: e.start_at, end: e.end_at, allDay: e.all_day, color: extByKey.get(key(e))?.color || CATEGORY_COLORS[e.category] || '#0ea5e9', source: 'casadu' })),
    ...ext.rows.filter((e) => !own.has(key(e))).map((e) => ({ id: `${e.source_id}:${e.uid}:${new Date(e.start_at).getTime()}`, title: e.title, location: e.location, start: e.start_at, end: e.end_at, allDay: e.all_day, color: e.color, source: e.source_name })),
  ];
  for (const e of events) {
    const sd = localDay(e.start);
    const endMs = Math.max(new Date(e.start).getTime(), new Date(e.end).getTime() - 1);
    const ed = localDay(endMs);
    for (let d = sd < today ? today : sd; d <= ed && d <= last; d = addDays(d, 1)) {
      const first = d === sd;
      const lastDay = d === ed;
      const timed = !e.allDay && (first || lastDay);
      push(d, {
        type: 'event', id: e.id, title: e.title,
        allDay: !timed,
        time: timed && first ? localTime(e.start) : null,
        endTime: timed ? localTime(endMs + 1) : null,
        sort: timed ? (first ? localTime(e.start) : '00:00') : '',
        subtitle: [
          !e.allDay && !first ? `bis ${localTime(endMs + 1)}` : null,
          e.location || null,
        ].filter(Boolean).join(' · '),
        color: e.color, overdue: false, open: `/kalender?termin=${encodeURIComponent(e.id)}&tag=${d}`,
      });
    }
  }

  // ---- Haushaltsaufgaben ----
  for (const c of ch.rows) {
    const due = ymd(c.due_date);
    const late = Math.max(0, diffDays(today, due));
    push(late ? today : due, {
      type: 'chore', id: c.id, title: c.title, icon: c.emoji || 'clean',
      allDay: true, time: null, endTime: null, sort: '',
      subtitle: [overdueLabel(late), c.assignee && c.assignee !== uid ? c.display_name : null, c.points ? `${c.points} P` : null].filter(Boolean).join(' · '),
      color: c.color || '#6366f1', overdue: late > 0, overdueDays: late, dueDate: due, open: `/aufgaben?aufgabe=${c.id}`,
    });
  }

  // ---- Persönliche To-dos (inkl. Google Tasks) ----
  const listName = new Map(lists.map((l) => [l.id, { name: l.name, google: !!l.account_id }]));
  for (const t of todos) {
    if (t.done) continue;
    const due = t.due_date ? ymd(t.due_date) : null;
    const late = due ? Math.max(0, diffDays(today, due)) : 0;
    const l = listName.get(t.list_id);
    push(!due || late ? today : due, {
      type: 'todo', id: t.id, title: t.title,
      allDay: true, time: null, endTime: null, sort: '',
      subtitle: [overdueLabel(late), !due ? 'ohne Datum' : null, l && lists.length > 1 ? l.name : null].filter(Boolean).join(' · '),
      color: l?.google ? '#1a73e8' : '#0d9488', overdue: late > 0, overdueDays: late, noDate: !due, dueDate: due, google: !!l?.google, open: `/aufgaben?todo=${t.id}#todos`,
    });
  }

  // Reihenfolge je Tag: ganztägige Termine, Überfälliges, Aufgaben/To-dos des Tages, dann Termine nach Uhrzeit
  const rank = (i) => (i.type === 'event' ? (i.allDay ? 0 : 3) : (i.overdue ? 1 : 2));
  if (!byDay.has(today)) byDay.set(today, []);
  const out = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, items]) => ({
    date: day,
    label: dayLabel(day, today),
    items: items
      .sort((a, b) => rank(a) - rank(b) || (b.overdueDays || 0) - (a.overdueDays || 0) || a.sort.localeCompare(b.sort) || a.title.localeCompare(b.title, 'de'))
      .map(({ sort, ...i }) => i),
  }));
  const overdueCount = out[0].items.filter((i) => i.overdue).length;
  return { version: VERSION, today, generatedAt: new Date().toISOString(), overdue: overdueCount, days: out };
}

// Signierte Android-App liegt im Datenordner (vom Server-Skript deploy/android-sign.sh abgelegt)
const APK_DIR = process.env.APP_APK_DIR || '/data/android';
function apkInfo() {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(APK_DIR, 'casadu.json'), 'utf8'));
    const size = fs.statSync(path.join(APK_DIR, 'casadu.apk')).size;
    return { available: true, version: meta.version, versionCode: meta.versionCode, size, signedAt: meta.signedAt, url: '/api/app/android.apk' };
  } catch {
    return { available: false };
  }
}

export default async function appRoutes(app) {
  // ---- Android-App zum Herunterladen ----
  app.get('/api/app/android', { preHandler: requireUser }, async () => apkInfo());

  app.get('/api/app/android.apk', { preHandler: requireUser }, async (req, reply) => {
    const info = apkInfo();
    if (!info.available) return reply.code(404).send({ error: 'Die Android-App ist noch nicht bereitgestellt' });
    reply.header('Content-Type', 'application/vnd.android.package-archive');
    reply.header('Content-Disposition', `attachment; filename="casa.do-${info.version}.apk"`);
    reply.header('Content-Length', info.size);
    return reply.send(fs.createReadStream(path.join(APK_DIR, 'casadu.apk')));
  });

  // Gerät koppeln: Die App ist in ihrer eingebetteten Ansicht angemeldet und holt sich damit einen
  // eigenen Zugangsschlüssel fürs Widget. Der Schlüssel erscheint unter Einstellungen → Zugangsschlüssel.
  app.post('/api/app/device', { preHandler: requireBrowser }, async (req, reply) => {
    const p = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Gerätename fehlt' });
    const count = await one('SELECT count(*)::int AS n FROM api_tokens WHERE user_id = $1', [req.auth.user.id]);
    if (count.n >= 20) return reply.code(400).send({ error: 'Höchstens 20 Schlüssel pro Mitglied. Bitte alte unter Einstellungen → KI & Verbindungen löschen.' });
    const token = `${API_TOKEN_PREFIX}${randomToken(32)}`;
    const row = await one(
      'INSERT INTO api_tokens (user_id, name, token_hash, hint) VALUES ($1,$2,$3,$4) RETURNING id',
      [req.auth.user.id, seal(`Android-App · ${p.data.name}`), sha256(token), token.slice(-4)],
    );
    return { id: row.id, token, user: { id: req.auth.user.id, name: req.auth.user.name } };
  });

  // Abmelden in der App: eigenen Geräteschlüssel löschen
  app.delete('/api/app/device', { preHandler: requireUser }, async (req, reply) => {
    if (!req.auth.tokenId) return reply.code(400).send({ error: 'Nur mit Geräteschlüssel' });
    await q('DELETE FROM api_tokens WHERE id = $1', [req.auth.tokenId]);
    return { ok: true };
  });

  app.get('/api/app/timeline', { preHandler: requireUser }, async (req) => {
    const days = Math.min(31, Math.max(1, Number(req.query.days) || 14));
    const chores = req.query.chores === 'all' ? 'all' : 'mine';
    return buildTimeline(req.auth.user, { days, chores });
  });
}
