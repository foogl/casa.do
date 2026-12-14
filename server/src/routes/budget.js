import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../live.js';
import { seal } from '../crypto.js';
import { fire, onTransaction } from '../push.js';

export const txSchema = z.object({
  amount: z.coerce.number().refine((n) => Number.isFinite(n) && n !== 0 && Math.abs(n) < 10_000_000, 'Betrag ungültig'),
  description: z.string().max(200).optional().default(''),
  categoryId: z.string().uuid().nullable().optional().default(null),
  bookedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paidBy: z.string().uuid().nullable().optional().default(null),
});

const txToApi = (t) => ({
  id: t.id, amount: Number(t.amount), description: t.description, categoryId: t.category_id,
  bookedOn: t.booked_on instanceof Date ? `${t.booked_on.getFullYear()}-${String(t.booked_on.getMonth() + 1).padStart(2, '0')}-${String(t.booked_on.getDate()).padStart(2, '0')}` : String(t.booked_on).slice(0, 10),
  paidBy: t.paid_by, createdBy: t.created_by, createdAt: t.created_at,
});

const catToApi = (c) => ({ id: c.id, name: c.name, emoji: c.emoji, color: c.color, monthlyLimit: c.monthly_limit == null ? null : Number(c.monthly_limit), sort: c.sort });

export async function createTransaction(d, userId) {
  const row = await one(
    `INSERT INTO transactions (amount, description, category_id, booked_on, paid_by, created_by)
     VALUES ($1,$2,$3,COALESCE($4::date, current_date),$5,$6) RETURNING *`,
    [seal(d.amount), seal(d.description), d.categoryId, d.bookedOn || null, d.paidBy || userId, userId],
  );
  const t = txToApi(row);
  fire(onTransaction(userId, t));
  return t;
}

export default async function budgetRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/budget/categories', async () => (await q('SELECT * FROM budget_categories ORDER BY sort')).rows.map(catToApi));

  const catSchema = z.object({
    name: z.string().min(1).max(40),
    emoji: z.string().max(16).optional().default('money'),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#6366f1'),
    monthlyLimit: z.coerce.number().min(0).max(10_000_000).nullable().optional().default(null),
  });

  app.post('/api/budget/categories', async (req, reply) => {
    const p = catSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const max = await one('SELECT COALESCE(max(sort), 0) + 1 AS s FROM budget_categories');
    const c = await one('INSERT INTO budget_categories (name, emoji, color, monthly_limit, sort) VALUES ($1,$2,$3,$4,$5) RETURNING *', [seal(p.data.name), seal(p.data.emoji), p.data.color, seal(p.data.monthlyLimit), max.s]);
    broadcast('budget');
    return catToApi(c);
  });

  app.put('/api/budget/categories/:id', async (req, reply) => {
    const p = catSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const c = await one('UPDATE budget_categories SET name=$2, emoji=$3, color=$4, monthly_limit=$5 WHERE id=$1 RETURNING *', [req.params.id, seal(p.data.name), seal(p.data.emoji), p.data.color, seal(p.data.monthlyLimit)]);
    if (!c) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('budget');
    return catToApi(c);
  });

  app.delete('/api/budget/categories/:id', async (req) => {
    await q('DELETE FROM budget_categories WHERE id = $1', [req.params.id]);
    broadcast('budget');
    return { ok: true };
  });

  // Monatsübersicht: ?month=2026-12
  app.get('/api/budget', async (req, reply) => {
    const month = String(req.query.month || '').match(/^(\d{4})-(\d{2})$/);
    const now = new Date();
    const y = month ? +month[1] : now.getFullYear();
    const m = month ? +month[2] : now.getMonth() + 1;
    if (m < 1 || m > 12) return reply.code(400).send({ error: 'Monat ungültig' });
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    // Beträge sind verschlüsselt: Summen werden nach dem Entschlüsseln hier berechnet
    const all = (await q(
      `SELECT * FROM transactions WHERE booked_on >= ($1::date - interval '5 months') AND booked_on < ($1::date + interval '1 month')
        ORDER BY booked_on DESC, created_at DESC`,
      [from],
    )).rows.map(txToApi);
    const list = all.filter((t) => t.bookedOn.startsWith(key));
    const round = (n) => Math.round(n * 100) / 100;
    const sumBy = (field) => {
      const o = {};
      for (const t of list) if (t.amount < 0) o[t[field] || 'none'] = round((o[t[field] || 'none'] || 0) - t.amount);
      return o;
    };
    const trend = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(y, m - 1 - i, 1);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const ts = all.filter((t) => t.bookedOn.startsWith(k));
      if (!ts.length) continue;
      trend.push({ month: k, expenses: round(-ts.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0)), income: round(ts.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)) });
    }
    return {
      month: key,
      income: round(list.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0)),
      expenses: round(-list.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0)),
      byCategory: sumBy('categoryId'),
      byPerson: sumBy('paidBy'),
      trend,
      transactions: list,
    };
  });

  app.post('/api/budget/transactions', async (req, reply) => {
    const p = txSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const t = await createTransaction(p.data, req.auth.user.id);
    broadcast('budget', req.auth.user.id);
    return t;
  });

  app.put('/api/budget/transactions/:id', async (req, reply) => {
    const p = txSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const d = p.data;
    const row = await one(
      `UPDATE transactions SET amount=$2, description=$3, category_id=$4, booked_on=COALESCE($5::date, booked_on), paid_by=$6 WHERE id=$1 RETURNING *`,
      [req.params.id, seal(d.amount), seal(d.description), d.categoryId, d.bookedOn || null, d.paidBy],
    );
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('budget', req.auth.user.id);
    return txToApi(row);
  });

  app.delete('/api/budget/transactions/:id', async (req) => {
    await q('DELETE FROM transactions WHERE id = $1', [req.params.id]);
    broadcast('budget', req.auth.user.id);
    return { ok: true };
  });
}
