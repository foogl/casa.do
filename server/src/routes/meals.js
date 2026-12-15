// Essensplan: Mahlzeiten je Tag, verknüpft mit Rezepten und der Einkaufsliste
import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../live.js';
import { seal } from '../crypto.js';
import { addItems, defaultListId, listAllowed } from './shopping.js';
import { recipeItems } from './recipes.js';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { const d = new Date(`${s}T00:00:00Z`); return !Number.isNaN(+d) && d.toISOString().startsWith(s); }, 'Ungültiges Datum');
const mealSchema = z.object({
  day,
  kind: z.enum(['breakfast', 'lunch', 'dinner']).optional().default('dinner'),
  recipeId: z.string().uuid().nullable().optional().default(null),
  title: z.string().trim().min(1, 'Bitte ein Gericht angeben').max(200),
  servings: z.coerce.number().int().min(1).max(50).nullable().optional().default(null),
  note: z.string().max(500).optional().default(''),
});

const SELECT = `SELECT m.id, to_char(m.day, 'YYYY-MM-DD') AS day, m.kind, m.recipe_id, m.title, m.servings, m.note, m.shopped_at,
    r.title AS recipe_title, r.image_url, r.prep_minutes, r.cook_minutes
  FROM meals m LEFT JOIN recipes r ON r.id = m.recipe_id`;
const toApi = (m) => ({
  id: m.id, day: m.day, kind: m.kind, recipeId: m.recipe_id, title: m.recipe_title || m.title, servings: m.servings, note: m.note,
  shopped: !!m.shopped_at, imageUrl: m.image_url || '', minutes: (m.prep_minutes || 0) + (m.cook_minutes || 0) || null,
});
const byId = async (id) => toApi(await one(`${SELECT} WHERE m.id = $1`, [id]));
const isId = (id) => z.string().uuid().safeParse(id).success;

export default async function mealRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/meals', async (req, reply) => {
    const p = z.object({ from: day, to: day }).safeParse(req.query);
    if (!p.success) return reply.code(400).send({ error: 'Ungültiger Zeitraum' });
    const r = await q(`${SELECT} WHERE m.day BETWEEN $1 AND $2
      ORDER BY m.day, array_position(ARRAY['breakfast','lunch','dinner'], m.kind), m.created_at`, [p.data.from, p.data.to]);
    return r.rows.map(toApi);
  });

  app.get('/api/meals/:id', async (req, reply) => {
    const row = isId(req.params.id) && (await one(`${SELECT} WHERE m.id = $1`, [req.params.id]));
    if (!row) return reply.code(404).send({ error: 'Eintrag im Essensplan nicht gefunden' });
    return toApi(row);
  });

  const parse = async (req, reply) => {
    const p = mealSchema.safeParse(req.body);
    if (!p.success) { reply.code(400).send({ error: p.error.issues[0]?.message }); return null; }
    if (p.data.recipeId && !(await one('SELECT 1 FROM recipes WHERE id = $1', [p.data.recipeId]))) { reply.code(400).send({ error: 'Rezept nicht gefunden' }); return null; }
    return p.data;
  };

  app.post('/api/meals', async (req, reply) => {
    const d = await parse(req, reply);
    if (!d) return reply;
    const row = await one(
      'INSERT INTO meals (day, kind, recipe_id, title, servings, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      [d.day, d.kind, d.recipeId, seal(d.title), d.servings, seal(d.note), req.auth.user.id],
    );
    broadcast('meals', req.auth.user.id);
    return byId(row.id);
  });

  app.put('/api/meals/:id', async (req, reply) => {
    if (!isId(req.params.id)) return reply.code(404).send({ error: 'Nicht gefunden' });
    const d = await parse(req, reply);
    if (!d) return reply;
    // anderes Rezept → Zutaten stehen noch nicht auf der Liste
    const row = await one(
      `UPDATE meals SET day = $2, kind = $3, title = $5, servings = $6, note = $7,
         shopped_at = CASE WHEN recipe_id IS DISTINCT FROM $4::uuid THEN NULL ELSE shopped_at END, recipe_id = $4
       WHERE id = $1 RETURNING id`,
      [req.params.id, d.day, d.kind, d.recipeId, seal(d.title), d.servings, seal(d.note)],
    );
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('meals', req.auth.user.id);
    return byId(row.id);
  });

  app.delete('/api/meals/:id', async (req, reply) => {
    if (!isId(req.params.id)) return reply.code(404).send({ error: 'Nicht gefunden' });
    await q('DELETE FROM meals WHERE id = $1', [req.params.id]);
    broadcast('meals', req.auth.user.id);
    return { ok: true };
  });

  // Zutaten einer oder mehrerer Mahlzeiten auf die Einkaufsliste (only = ausgewählte Zutaten je Mahlzeit)
  app.post('/api/meals/to-shopping', async (req, reply) => {
    const p = z.object({
      listId: z.string().uuid().nullable().optional(),
      meals: z.array(z.object({ id: z.string().uuid(), only: z.array(z.string().max(120)).max(100).optional() })).min(1).max(60),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const uid = req.auth.user.id;
    const listId = p.data.listId || (await defaultListId(uid));
    if (!(await listAllowed(listId, uid))) return reply.code(404).send({ error: 'Liste nicht gefunden' });
    const items = []; const ids = [];
    for (const m of p.data.meals) {
      const row = await one('SELECT m.servings AS persons, r.servings, r.ingredients FROM meals m JOIN recipes r ON r.id = m.recipe_id WHERE m.id = $1', [m.id]);
      if (!row) continue;
      items.push(...recipeItems(row, row.persons || row.servings, m.only));
      ids.push(m.id);
    }
    if (!ids.length) return reply.code(404).send({ error: 'Kein Rezept gefunden' });
    const added = items.length ? await addItems(listId, items, uid, { merge: true }) : [];
    await q('UPDATE meals SET shopped_at = now() WHERE id = ANY($1::uuid[])', [ids]);
    broadcast('shopping', uid);
    broadcast('meals', uid);
    return { added: new Set(added.map((i) => i.id)).size };
  });
}
