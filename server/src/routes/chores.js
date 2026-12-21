import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../live.js';
import { seal } from '../crypto.js';
import { fire, onChoreAssigned, notifyOthers } from '../push.js';
import { mirrorChore } from '../chore-google.js';

export const choreSchema = z.object({
  title: z.string().min(1).max(120),
  notes: z.string().max(1000).optional().default(''),
  emoji: z.string().max(16).optional().default(''),
  points: z.coerce.number().int().min(0).max(100).optional().default(1),
  repeatEvery: z.coerce.number().int().min(1).max(365).nullable().optional().default(null),
  repeatUnit: z.enum(['day', 'week', 'month']).nullable().optional().default(null),
  rotation: z.array(z.string().uuid()).max(20).optional().default([]),
  assignee: z.string().uuid().nullable().optional().default(null),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null), // leer = heute
});

const toApi = (c) => ({
  id: c.id, title: c.title, notes: c.notes, emoji: c.emoji, points: c.points,
  repeatEvery: c.repeat_every, repeatUnit: c.repeat_unit, rotation: c.rotation,
  assignee: c.assignee, dueDate: c.due_date ? toDate(c.due_date) : null, done: c.done, createdAt: c.created_at,
});

function toDate(d) {
  if (typeof d === 'string') return d.slice(0, 10);
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function addInterval(dateStr, every, unit) {
  const d = new Date(`${dateStr}T12:00:00`);
  if (unit === 'day') d.setDate(d.getDate() + every);
  if (unit === 'week') d.setDate(d.getDate() + 7 * every);
  if (unit === 'month') d.setMonth(d.getMonth() + every);
  return toDate(d);
}

export async function createChore(c, userId, client = null) {
  const run = client ? client.query.bind(client) : q;
  const assignee = c.assignee || c.rotation[0] || null;
  const r = await run(
    `INSERT INTO chores (title, notes, emoji, points, repeat_every, repeat_unit, rotation, assignee, due_date, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [seal(c.title.trim()), seal(c.notes), seal(c.emoji), c.points, c.repeatUnit ? (c.repeatEvery || 1) : null, c.repeatUnit, c.rotation, assignee, c.dueDate || toDate(new Date()), userId],
  );
  fire(onChoreAssigned(userId, r.rows[0]));
  // in einer Transaktion erst nach dem Commit sichtbar → dann kurz warten
  const id = r.rows[0].id;
  setTimeout(() => fire(mirrorChore(id)), client ? 2000 : 0);
  return r.rows[0];
}

// ---------- Punktesystem ----------
// Grundpunkte (Aufwand) + Boni: pünktlich (+1), für jemand anderen eingesprungen (+1), 7-Tage-Serie (+5)
export const LEVELS = [
  [0, 'Neuling', 'garden'], [20, 'Helferlein', 'hand'], [60, 'Anpacker', 'sport'], [120, 'Ordnungsprofi', 'clipboard'],
  [220, 'Putz-Ass', 'sparkle'], [360, 'Haushaltsheld', 'shield'], [550, 'Glanzleistung', 'star'], [800, 'Legende', 'crown'],
];
export function levelFor(total) {
  let i = 0;
  while (i + 1 < LEVELS.length && total >= LEVELS[i + 1][0]) i++;
  const [min, name, icon] = LEVELS[i];
  const next = LEVELS[i + 1];
  return { level: i + 1, name, icon, min, next: next ? next[0] : null, nextName: next ? next[1] : null, progress: next ? (total - min) / (next[0] - min) : 1 };
}

/** Tage in Folge (bis heute bzw. gestern) mit mindestens einer erledigten Aufgabe */
function streakOf(days, today) {
  const set = new Set(days);
  let d = new Date(`${today}T12:00:00`);
  if (!set.has(toDate(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(toDate(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function bestStreak(days) {
  const sorted = [...new Set(days)].sort();
  let best = 0; let cur = 0; let prev = null;
  for (const d of sorted) {
    cur = prev && (new Date(`${d}T12:00`) - new Date(`${prev}T12:00`)) === 86400000 ? cur + 1 : 1;
    best = Math.max(best, cur); prev = d;
  }
  return best;
}

const doneOps = new Map(); // kurz gemerkte Erledigt-Anfragen (Idempotenz)

/** Erledigt: Punkte + Boni gutschreiben, bei Wiederholung nächste Person + nächstes Fälligkeitsdatum */
export async function completeChore(choreId, userId) {
  const today = toDate(new Date());
  const result = await tx(async (c) => {
    const ch = (await c.query('SELECT * FROM chores WHERE id = $1 FOR UPDATE', [choreId])).rows[0];
    if (!ch) return null;
    const due = toDate(ch.due_date);
    const onTime = today <= due;
    const reasons = [];
    let bonus = 0;
    if (ch.points > 0 && onTime) { bonus += 1; reasons.push('pünktlich'); }
    if (ch.points > 0 && ch.assignee && ch.assignee !== userId) { bonus += 1; reasons.push('eingesprungen'); }
    const days = (await c.query(
      `SELECT DISTINCT to_char(done_at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS d FROM chore_completions
        WHERE user_id = $1 AND done_at > now() - interval '60 days'`, [userId],
    )).rows.map((r) => r.d);
    if (!days.includes(today)) {
      const streak = streakOf([...days, today], today);
      if (streak > 0 && streak % 7 === 0) { bonus += 5; reasons.push(`${streak}-Tage-Serie`); }
    }
    await c.query(
      `INSERT INTO chore_completions (chore_id, title, user_id, points, base_points, bonus, bonus_reasons, due_date, on_time)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [ch.id, seal(ch.title), userId, ch.points + bonus, ch.points, bonus, reasons, due, onTime],
    );
    const earned = { points: ch.points + bonus, bonus, reasons };
    if (!ch.repeat_unit) {
      await c.query('UPDATE chores SET done = true WHERE id = $1', [ch.id]);
      return { chore: { ...ch, done: true }, earned };
    }
    let next = ch.assignee;
    if (ch.rotation.length) {
      const i = ch.rotation.indexOf(userId);
      next = ch.rotation[((i >= 0 ? i : ch.rotation.indexOf(ch.assignee)) + 1) % ch.rotation.length];
    }
    // früh erledigt: Rhythmus bleibt (ab altem Fälligkeitstag); spät erledigt: ab heute
    const nextDue = addInterval(due > today ? due : today, ch.repeat_every || 1, ch.repeat_unit);
    const row = (await c.query('UPDATE chores SET assignee = $2, due_date = $3 WHERE id = $1 RETURNING *', [ch.id, next, nextDue])).rows[0];
    return { chore: row, earned };
  });
  if (result && !result.chore.done) fire(onChoreAssigned(userId, result.chore, { turn: true }));
  if (result) fire(mirrorChore(choreId));
  return result;
}

const PERIODS = {
  week: "date_trunc('week', now())",
  month: "date_trunc('month', now())",
  year: "date_trunc('year', now())",
  all: "'-infinity'::timestamptz",
};

export async function pointsOverview(period = 'month') {
  const since = PERIODS[period] || PERIODS.month;
  const today = toDate(new Date());
  const users = (await q('SELECT id, display_name, color, avatar_v FROM users WHERE NOT disabled ORDER BY created_at')).rows;
  const comp = (await q(
    `SELECT user_id, points, bonus, on_time, done_at >= ${since} AS in_period,
            to_char(done_at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS day FROM chore_completions`,
  )).rows;
  const spent = (await q('SELECT user_id, sum(cost)::int AS s FROM reward_redemptions GROUP BY user_id')).rows;
  const lastMonth = (await q(
    `SELECT user_id, sum(points)::int AS p FROM chore_completions
      WHERE done_at >= date_trunc('month', now()) - interval '1 month' AND done_at < date_trunc('month', now())
      GROUP BY user_id ORDER BY p DESC LIMIT 1`,
  )).rows[0];
  const rows = users.map((u) => {
    const mine = comp.filter((c) => c.user_id === u.id);
    const per = mine.filter((c) => c.in_period);
    const total = mine.reduce((s, c) => s + c.points, 0);
    const redeemed = spent.find((x) => x.user_id === u.id)?.s || 0;
    const days = mine.map((c) => c.day);
    const timed = per.filter((c) => c.on_time !== null);
    return {
      id: u.id, name: u.display_name, color: u.color, photo: u.avatar_v ? `/api/avatar/${u.id}?v=${u.avatar_v}` : null,
      points: per.reduce((s, c) => s + c.points, 0), bonus: per.reduce((s, c) => s + c.bonus, 0), count: per.length,
      onTimeRate: timed.length ? Math.round((timed.filter((c) => c.on_time).length / timed.length) * 100) : null,
      total, redeemed, available: total - redeemed, level: levelFor(total),
      streak: streakOf(days, today), bestStreak: bestStreak(days),
      champion: lastMonth?.user_id === u.id ? lastMonth.p : null,
    };
  }).sort((a, b) => b.points - a.points || b.total - a.total);
  const sum = rows.reduce((s, r) => s + r.points, 0);
  for (const r of rows) r.share = sum ? Math.round((r.points / sum) * 100) : 0;
  return rows;
}

const rewardSchema = z.object({ title: z.string().min(1).max(80), emoji: z.string().max(16).optional().default('gift'), cost: z.coerce.number().int().min(1).max(100000) });

export default async function choreRoutes(app) {
  app.addHook('preHandler', async (req, reply) => {
    if (req.url.startsWith('/api/chores') || req.url.startsWith('/api/rewards')) return requireUser(req, reply);
  });

  app.get('/api/chores', async () => {
    const r = await q(`SELECT * FROM chores WHERE NOT done ORDER BY due_date, created_at`);
    return r.rows.map(toApi);
  });

  app.get('/api/chores/stats', async (req) => {
    const period = String(req.query.period || 'month');
    const leaderboard = await pointsOverview(period);
    const recent = await q(
      `SELECT c.id, c.title, c.points, c.bonus, c.bonus_reasons, c.done_at, c.user_id FROM chore_completions c
        ORDER BY c.done_at DESC LIMIT 25`,
    );
    const redemptions = await q(`SELECT id, title, cost, user_id, redeemed_at FROM reward_redemptions ORDER BY redeemed_at DESC LIMIT 10`);
    return {
      period, leaderboard, levels: LEVELS.map(([min, name, icon]) => ({ min, name, icon })),
      recent: recent.rows.map((r) => ({ id: r.id, title: r.title, points: r.points, bonus: r.bonus, reasons: r.bonus_reasons, doneAt: r.done_at, userId: r.user_id })),
      redemptions: redemptions.rows.map((r) => ({ id: r.id, title: r.title, cost: r.cost, userId: r.user_id, at: r.redeemed_at })),
    };
  });

  app.post('/api/chores', async (req, reply) => {
    const p = choreSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const row = await createChore(p.data, req.auth.user.id);
    broadcast('chores', req.auth.user.id);
    return toApi(row);
  });

  app.put('/api/chores/:id', async (req, reply) => {
    const p = choreSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const c = p.data;
    const before = await one('SELECT assignee FROM chores WHERE id = $1', [req.params.id]);
    const row = await one(
      `UPDATE chores SET title=$2, notes=$3, emoji=$4, points=$5, repeat_every=$6, repeat_unit=$7, rotation=$8,
              assignee=$9, due_date=$10 WHERE id=$1 RETURNING *`,
      [req.params.id, seal(c.title.trim()), seal(c.notes), seal(c.emoji), c.points, c.repeatUnit ? (c.repeatEvery || 1) : null, c.repeatUnit, c.rotation, c.assignee || c.rotation[0] || null, c.dueDate || toDate(new Date())],
    );
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    // an jemand anderen weitergegeben → diese Person sofort benachrichtigen
    if (row.assignee && row.assignee !== before?.assignee) fire(onChoreAssigned(req.auth.user.id, row, { forwarded: true }));
    fire(mirrorChore(row.id));
    broadcast('chores', req.auth.user.id);
    return toApi(row);
  });

  app.post('/api/chores/:id/complete', async (req, reply) => {
    const by = z.string().uuid().optional().safeParse(req.body?.userId);
    const userId = (by.success && by.data) || req.auth.user.id;
    // opId vom Gerät (Offline-Warteschlange): erneut gesendete Anfrage nicht doppelt werten (z. B. Antwort ging verloren)
    const op = z.string().min(8).max(64).safeParse(req.body?.opId);
    const opKey = op.success ? `${userId}:${req.params.id}:${op.data}` : null;
    let job = opKey && doneOps.get(opKey);
    if (!job) {
      job = completeChore(req.params.id, userId);
      if (opKey) {
        doneOps.set(opKey, job);
        job.catch(() => doneOps.delete(opKey));
        setTimeout(() => doneOps.delete(opKey), 10 * 60 * 1000).unref?.();
      }
    }
    const result = await job;
    if (!result) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('chores', req.auth.user.id);
    return { ...toApi(result.chore), earned: result.earned };
  });

  // Verschieben (z. B. "morgen", "nächste Woche")
  app.post('/api/chores/:id/postpone', async (req, reply) => {
    const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(req.body?.dueDate);
    if (!date.success) return reply.code(400).send({ error: 'Datum fehlt' });
    const row = await one('UPDATE chores SET due_date = $2 WHERE id = $1 RETURNING *', [req.params.id, date.data]);
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    fire(mirrorChore(row.id));
    broadcast('chores', req.auth.user.id);
    return toApi(row);
  });

  app.post('/api/chores/:id/skip', async (req, reply) => {
    const ch = await one('SELECT * FROM chores WHERE id = $1', [req.params.id]);
    if (!ch) return reply.code(404).send({ error: 'Nicht gefunden' });
    let next = ch.assignee;
    if (ch.rotation.length > 1) next = ch.rotation[(ch.rotation.indexOf(ch.assignee) + 1) % ch.rotation.length];
    const row = await one('UPDATE chores SET assignee = $2 WHERE id = $1 RETURNING *', [ch.id, next]);
    if (row.assignee !== ch.assignee) fire(onChoreAssigned(req.auth.user.id, row, { forwarded: true }));
    fire(mirrorChore(row.id));
    broadcast('chores', req.auth.user.id);
    return toApi(row);
  });

  app.delete('/api/chores/:id', async (req) => {
    await mirrorChore(req.params.id, { deleted: true });
    await q('DELETE FROM chores WHERE id = $1', [req.params.id]);
    broadcast('chores', req.auth.user.id);
    return { ok: true };
  });

  // eigene Erledigung innerhalb von 24 Stunden zurücknehmen (Punkte werden abgezogen)
  app.delete('/api/chores/completions/:id', async (req, reply) => {
    const r = await one(
      `DELETE FROM chore_completions WHERE id = $1 AND user_id = $2 AND done_at > now() - interval '24 hours' RETURNING id`,
      [req.params.id, req.auth.user.id],
    );
    if (!r) return reply.code(404).send({ error: 'Nur eigene Einträge der letzten 24 Stunden' });
    broadcast('chores', req.auth.user.id);
    return { ok: true };
  });

  // ---------- Belohnungen ----------
  app.get('/api/rewards', async () => (await q('SELECT id, title, emoji, cost FROM rewards WHERE active ORDER BY cost')).rows);

  app.post('/api/rewards', async (req, reply) => {
    const p = rewardSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const r = await one('INSERT INTO rewards (title, emoji, cost, created_by) VALUES ($1,$2,$3,$4) RETURNING id, title, emoji, cost', [seal(p.data.title), seal(p.data.emoji), p.data.cost, req.auth.user.id]);
    broadcast('chores', req.auth.user.id);
    return r;
  });

  app.put('/api/rewards/:id', async (req, reply) => {
    const p = rewardSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const r = await one('UPDATE rewards SET title=$2, emoji=$3, cost=$4 WHERE id=$1 RETURNING id, title, emoji, cost', [req.params.id, seal(p.data.title), seal(p.data.emoji), p.data.cost]);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('chores', req.auth.user.id);
    return r;
  });

  app.delete('/api/rewards/:id', async (req) => {
    await q('UPDATE rewards SET active = false WHERE id = $1', [req.params.id]);
    broadcast('chores', req.auth.user.id);
    return { ok: true };
  });

  app.post('/api/rewards/:id/redeem', async (req, reply) => {
    const uid = req.auth.user.id;
    const res = await tx(async (c) => {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [uid]);
      const rw = (await c.query('SELECT * FROM rewards WHERE id = $1 AND active', [req.params.id])).rows[0];
      if (!rw) return { error: 'Belohnung nicht gefunden', code: 404 };
      const earned = (await c.query('SELECT COALESCE(sum(points), 0)::int AS p FROM chore_completions WHERE user_id = $1', [uid])).rows[0].p;
      const spent = (await c.query('SELECT COALESCE(sum(cost), 0)::int AS s FROM reward_redemptions WHERE user_id = $1', [uid])).rows[0].s;
      if (earned - spent < rw.cost) return { error: `Dafür fehlen noch ${rw.cost - (earned - spent)} Punkte`, code: 400 };
      await c.query('INSERT INTO reward_redemptions (reward_id, title, cost, user_id) VALUES ($1,$2,$3,$4)', [rw.id, seal(`${rw.title}`), rw.cost, uid]);
      return { ok: true, title: rw.title, emoji: rw.emoji, available: earned - spent - rw.cost };
    });
    if (res.error) return reply.code(res.code).send({ error: res.error });
    fire(notifyOthers(uid, 'chores', { title: `${req.auth.user.name.split(' ')[0]} löst eine Belohnung ein`, body: `${res.title}`, url: '/aufgaben', tag: 'reward' }));
    broadcast('chores', uid);
    return res;
  });
}
