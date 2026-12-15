// Dashboard-Kennzahlen und globale Suche.
// Inhalte sind verschlüsselt – deshalb wird in JS gefiltert/summiert (Haushaltsdaten sind klein).
import { visibleSql } from './shopping.js';
import { q } from '../db.js';
import { requireUser } from '../auth.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateOf = (v) => (v instanceof Date ? ymd(v) : String(v).slice(0, 10));
const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

/** Eigene API intern aufrufen (gleiche Rechte wie der Nutzer) */
async function inner(app, req, url) {
  const r = await app.inject({ method: 'GET', url, headers: { cookie: req.headers.cookie || '', authorization: req.headers.authorization || '' } });
  return r.statusCode === 200 ? r.json() : null;
}

export default async function dashboardRoutes(app) {
  app.get('/api/dashboard', { preHandler: requireUser }, async (req) => {
    const uid = req.auth.user.id;
    const now = new Date();
    const today = ymd(now);

    // Aufgaben
    const chores = (await q('SELECT id, title, emoji, assignee, due_date, points FROM chores WHERE NOT done')).rows;
    const due = chores.map((c) => ({ ...c, due: dateOf(c.due_date) }));
    const overdue = due.filter((c) => c.due < today).length;
    const dueToday = due.filter((c) => c.due === today).length;
    const mine = due.filter((c) => c.assignee === uid && c.due <= today).sort((a, b) => (a.due < b.due ? -1 : 1))
      .slice(0, 5).map((c) => ({ id: c.id, title: c.title, icon: c.emoji, dueDate: c.due, points: c.points }));
    const comp = (await q(`SELECT done_at, points FROM chore_completions WHERE done_at >= current_date - 27`)).rows;
    const doneDays = Array.from({ length: 14 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - 13 + i); return ymd(d); });
    const doneSeries = doneDays.map((d) => ({ label: new Date(`${d}T12:00`).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }), value: comp.filter((c) => ymd(new Date(c.done_at)) === d).length }));
    const weekAgo = new Date(now); weekAgo.setDate(weekAgo.getDate() - 7);
    const twoWeeksAgo = new Date(now); twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 14);
    const thisWeek = comp.filter((c) => new Date(c.done_at) > weekAgo).length;
    const lastWeek = comp.filter((c) => new Date(c.done_at) > twoWeeksAgo && new Date(c.done_at) <= weekAgo).length;

    // Einkauf
    const lists = (await q(`SELECT l.id, l.name, l.emoji, (SELECT count(*)::int FROM shopping_items i WHERE i.list_id = l.id AND NOT i.checked) AS open FROM shopping_lists l WHERE ${visibleSql('l', 1)} ORDER BY l.sort`, [uid])).rows;
    const bought = (await q(`SELECT count(*)::int AS n FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE i.checked AND i.checked_at >= now() - interval '7 days' AND ${visibleSql('l', 1)}`, [uid])).rows[0].n;

    // Budget: dieser Monat vs. gleicher Zeitraum im Vormonat
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevFirst = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const tx = (await q('SELECT amount, category_id, booked_on FROM transactions WHERE booked_on >= $1', [ymd(prevFirst)])).rows
      .map((t) => ({ amount: Number(t.amount), cat: t.category_id, day: dateOf(t.booked_on) }));
    const prevSameDay = ymd(new Date(now.getFullYear(), now.getMonth() - 1, Math.min(now.getDate(), new Date(now.getFullYear(), now.getMonth(), 0).getDate())));
    const cur = tx.filter((t) => t.day >= ymd(first));
    const spent = cur.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
    const income = cur.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const spentPrev = tx.filter((t) => t.day >= ymd(prevFirst) && t.day <= prevSameDay && t.amount < 0).reduce((s, t) => s - t.amount, 0);
    let run = 0;
    const spendSeries = Array.from({ length: now.getDate() }, (_, i) => {
      const d = ymd(new Date(now.getFullYear(), now.getMonth(), i + 1));
      run += cur.filter((t) => t.day === d && t.amount < 0).reduce((s, t) => s - t.amount, 0);
      return { label: `${String(i + 1).padStart(2, '0')}.`, value: Math.round(run * 100) / 100 };
    });
    const cats = (await q('SELECT id, name, emoji, color, monthly_limit FROM budget_categories ORDER BY sort')).rows;
    const byCat = cats.map((c) => ({ id: c.id, label: c.name, icon: c.emoji, color: c.color, limit: c.monthly_limit == null ? null : Number(c.monthly_limit), value: cur.filter((t) => t.cat === c.id && t.amount < 0).reduce((s, t) => s - t.amount, 0) }))
      .filter((c) => c.value > 0).sort((a, b) => b.value - a.value);

    // Termine & Punkte über die vorhandenen Schnittstellen
    const to = new Date(+now + 14 * 86400000);
    const cal = (await inner(app, req, `/api/calendar?from=${encodeURIComponent(now.toISOString())}&to=${encodeURIComponent(to.toISOString())}`)) || [];
    const events = cal.filter((e) => e.source !== 'chore' && new Date(e.end) > now).sort((a, b) => new Date(a.start) - new Date(b.start)).slice(0, 5);
    const stats = await inner(app, req, '/api/chores/stats?period=month');

    return {
      tasks: { open: chores.length, overdue, dueToday, mine, doneSeries, doneThisWeek: thisWeek, trend: pct(thisWeek, lastWeek) },
      shopping: { open: lists.reduce((s, l) => s + l.open, 0), lists, boughtThisWeek: bought },
      budget: { spent, income, trend: pct(spent, spentPrev), series: spendSeries, byCategory: (() => { const top = byCat.slice(0, 5); const rest = spent - top.reduce((a, c) => a + c.value, 0); return rest > 0.005 ? [...top, { id: 'rest', label: 'Sonstiges', icon: 'receipt', color: '#8b90a3', limit: null, value: Math.round(rest * 100) / 100 }] : top; })() },
      events,
      leaderboard: stats?.leaderboard || [],
    };
  });

  app.get('/api/search', { preHandler: requireUser }, async (req) => {
    const term = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
    if (term.length < 2) return [];
    const hit = (...v) => v.some((x) => typeof x === 'string' && x.toLowerCase().includes(term));
    const out = [];
    for (const c of (await q('SELECT id, title, notes, due_date FROM chores WHERE NOT done')).rows) {
      if (hit(c.title, c.notes)) out.push({ type: 'task', id: c.id, title: c.title, sub: c.due_date ? `fällig ${new Date(`${dateOf(c.due_date)}T12:00`).toLocaleDateString('de-DE')}` : '', url: `/aufgaben?aufgabe=${c.id}` });
    }
    for (const i of (await q(`SELECT i.id, i.name, i.quantity, i.list_id, l.name AS list FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE NOT i.checked AND ${visibleSql('l', 1)}`, [req.auth.user.id])).rows) {
      if (hit(i.name)) out.push({ type: 'shopping', id: i.id, title: `${i.quantity ? `${i.quantity} ` : ''}${i.name}`, sub: i.list, url: `/einkauf?liste=${i.list_id}` });
    }
    for (const r of (await q('SELECT id, title, description, tags FROM recipes')).rows) {
      if (hit(r.title, r.description, ...(Array.isArray(r.tags) ? r.tags : []))) out.push({ type: 'recipe', id: r.id, title: r.title, url: `/rezepte/${r.id}` });
    }
    for (const e of (await q(`SELECT id, title, location, start_at FROM events WHERE end_at > now() - interval '90 days' ORDER BY start_at`)).rows) {
      if (hit(e.title, e.location)) out.push({ type: 'event', id: e.id, title: e.title, sub: new Date(e.start_at).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }), url: `/kalender?termin=${e.id}&tag=${dateOf(new Date(e.start_at))}` });
    }
    for (const t of (await q(`SELECT id, description, amount, booked_on FROM transactions WHERE booked_on > current_date - 365 ORDER BY booked_on DESC`)).rows) {
      if (hit(t.description)) out.push({ type: 'budget', id: t.id, title: t.description, sub: Number(t.amount).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }), url: '/budget' });
    }
    for (const s of (await inner(app, req, '/api/systems')) || []) {
      if (hit(s.name, s.description)) out.push({ type: 'system', id: s.id, title: s.name, sub: s.description, url: s.url });
    }
    return out.slice(0, 25);
  });
}
