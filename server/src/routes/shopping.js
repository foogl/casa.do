import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../live.js';
import { blind, seal } from '../crypto.js';
import { fire, onItemsAdded } from '../push.js';
import { GROCERIES, isLearnable, lookupGrocery } from '../groceries.js';

// Einfache Zuordnung zu Gängen im Supermarkt (ohne KI)
const CATEGORIES = [
  ['Obst & Gemüse', /apfel|äpfel|banane|birne|orange|zitrone|limette|traube|beere|erdbeer|kiwi|mango|ananas|melone|tomate|gurke|paprika|salat|karotte|möhre|zwiebel|knoblauch|kartoffel|zucchini|aubergine|brokkoli|blumenkohl|spinat|lauch|pilz|champignon|avocado|ingwer|kräuter|petersilie|basilikum|schnittlauch|obst|gemüse|radieschen|sellerie|kohl|kürbis|mais/i],
  ['Brot & Backwaren', /brot|brötchen|toast|baguette|croissant|semmel|laugen|brezel|knäcke|kuchen|zwieback/i],
  ['Milch & Käse', /milch|joghurt|quark|käse|butter|sahne|schmand|frischkäse|mozzarella|parmesan|feta|ei$|eier|margarine|skyr|kefir|creme fraiche|crème/i],
  ['Fleisch & Fisch', /fleisch|hack|huhn|hähnchen|pute|rind|schwein|wurst|salami|schinken|speck|lachs|fisch|thunfisch|garnele|steak|schnitzel|bratwurst|aufschnitt/i],
  ['Vorrat', /nudel|pasta|spaghetti|reis|mehl|zucker|salz|pfeffer|öl|essig|gewürz|konserve|dose|tomatenmark|passata|linsen|bohnen|kichererbsen|haferflocken|müsli|cornflakes|honig|marmelade|nutella|brühe|soße|sauce|ketchup|senf|mayo|backpulver|hefe|vanille/i],
  ['Tiefkühl', /tiefkühl|tk-|tk |pizza|eis$|eiscreme|pommes|fischstäbchen|spinat tk/i],
  ['Getränke', /wasser|saft|cola|limo|bier|wein|sekt|kaffee|tee|kakao|sprudel|schorle|energy|smoothie/i],
  ['Süßes & Snacks', /schokolade|chips|keks|gummibär|bonbon|süßigkeit|riegel|nüsse|popcorn|cracker|salzstangen/i],
  ['Drogerie', /zahnpasta|zahnbürste|shampoo|duschgel|seife|deo|toilettenpapier|klopapier|taschentuch|windel|creme|rasier|watte|tampon|binde|pflaster|sonnencreme/i],
  ['Haushalt', /spülmittel|waschmittel|reiniger|müllbeutel|schwamm|küchenrolle|alufolie|frischhalte|backpapier|batterie|glühbirne|spülmaschine|tabs|weichspüler|putz/i],
  ['Tier', /katzenfutter|hundefutter|katzenstreu|futter/i],
];
export const CATEGORY_ORDER = [...CATEGORIES.map((c) => c[0]), 'Sonstiges'];

export function guessCategory(name) {
  const g = lookupGrocery(name);
  if (g) return g.category;
  for (const [cat, re] of CATEGORIES) if (re.test(name)) return cat;
  return 'Sonstiges';
}

/** "200 g" + "400 g" -> "600 g"; unterschiedliche Einheiten bleiben getrennt lesbar */
export function mergeQuantity(a, b) {
  const A = String(a || '').trim(); const B = String(b || '').trim();
  if (!A) return B; if (!B) return A;
  const re = /^(\d+(?:[.,]\d+)?)\s*(.*)$/;
  const x = A.match(re); const y = B.match(re);
  if (x && y && x[2].toLowerCase() === y[2].toLowerCase()) {
    const sum = Math.round((parseFloat(x[1].replace(',', '.')) + parseFloat(y[1].replace(',', '.'))) * 100) / 100;
    return `${String(sum).replace('.', ',')}${x[2] ? ` ${x[2]}` : ''}`;
  }
  return `${A} + ${B}`.slice(0, 40);
}

const itemToApi = (i) => ({
  id: i.id, listId: i.list_id, name: i.name, quantity: i.quantity, category: i.category,
  checked: i.checked, checkedAt: i.checked_at, checkedBy: i.checked_by, addedBy: i.added_by, createdAt: i.created_at,
});

/** Eigene Artikel, die das Mitglied sehen darf: gemeinsame und die aus seinen eingeschränkten Listen */
export async function learnedGroceries(userId) {
  const rows = (await q('SELECT name, category, owner FROM learned_groceries WHERE owner IS NULL OR owner = $1 ORDER BY (owner IS NULL) DESC, created_at', [userId])).rows;
  return [...new Map(rows.map((g) => [String(g.name).toLowerCase(), { name: g.name, category: g.category, unit: '', own: true }])).values()];
}

/** Unbekannte Artikel merken. Aus eingeschränkten Listen nur für die Person selbst, damit andere sie nicht als Vorschlag sehen. */
async function learnItems(listId, items, userId) {
  const owner = (await listMembers(listId)) ? userId : null;
  for (const i of items) {
    const name = String(i.name).trim();
    if (!isLearnable(name)) continue;
    await q(`INSERT INTO learned_groceries (owner, name_key, name, category) VALUES ($1,$2,$3,$4)
      ON CONFLICT (name_key, COALESCE(owner, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET category = EXCLUDED.category`, [owner, blind(name), seal(name), seal(i.category || 'Sonstiges')]);
  }
}

/** Vertippt oder von Alexa falsch verstanden: Wird der Artikel gleich wieder gelöscht oder umbenannt, vergisst casadu ihn */
const forgetFresh = (name) => q(`DELETE FROM learned_groceries WHERE name_key = $1 AND created_at > now() - interval '10 minutes'`, [blind(name)]);

export async function addItems(listId, items, userId, { merge = false } = {}) {
  const added = [];
  // offene Positionen (entschlüsselt) – gleiche Artikel nicht doppelt anlegen
  const open = (await q('SELECT * FROM shopping_items WHERE list_id = $1 AND NOT checked', [listId])).rows;
  // abgehakte Positionen, zuletzt abgehakte zuerst – erneut hinzugefügte kommen von dort zurück auf die Liste
  const done = (await q('SELECT * FROM shopping_items WHERE list_id = $1 AND checked ORDER BY checked_at DESC NULLS LAST, created_at DESC', [listId])).rows;
  const own = userId ? new Map((await learnedGroceries(userId)).map((g) => [g.name.toLowerCase(), g.category])) : new Map();
  for (const it of items) {
    const name = String(it.name || '').trim().slice(0, 120);
    if (!name) continue;
    const existing = open.find((o) => String(o.name).toLowerCase() === name.toLowerCase());
    if (existing) {
      if (it.quantity && (merge || it.quantity !== existing.quantity)) {
        const qty = merge ? mergeQuantity(existing.quantity, it.quantity) : String(it.quantity);
        const row = await one('UPDATE shopping_items SET quantity = $2 WHERE id = $1 RETURNING *', [existing.id, seal(qty.slice(0, 40))]);
        existing.quantity = row.quantity;
        added.push(row);
      }
      continue;
    }
    const category = it.category && CATEGORY_ORDER.includes(it.category) ? it.category : null;
    const back = done.findIndex((d) => String(d.name).toLowerCase() === name.toLowerCase());
    if (back >= 0) {
      const [old] = done.splice(back, 1);
      const row = await one(
        `UPDATE shopping_items SET checked = false, checked_at = NULL, checked_by = NULL, quantity = $2, added_by = $3, created_at = now()
         WHERE id = $1 RETURNING *`,
        [old.id, seal(String(it.quantity || '').slice(0, 40)), userId],
      );
      if (row) { open.push(row); added.push(row); continue; }
    }
    const row = await one(
      `INSERT INTO shopping_items (list_id, name, quantity, category, added_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [listId, seal(name), seal(String(it.quantity || '').slice(0, 40)), seal(category || own.get(name.toLowerCase()) || guessCategory(name)), userId],
    );
    open.push(row);
    added.push(row);
  }
  if (userId) fire(listMembers(listId).then((m) => onItemsAdded(userId, added, m)));
  return added.map(itemToApi);
}

/** SQL-Bedingung: Liste ist für die Person sichtbar (members NULL = alle) */
export const visibleSql = (alias, n) => `(${alias}.members IS NULL OR $${n}::uuid = ANY(${alias}.members))`;

export async function listAllowed(listId, userId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(listId || ''))) return false;
  return !!(await one(`SELECT 1 FROM shopping_lists l WHERE l.id = $1 AND ${visibleSql('l', 2)}`, [listId, userId]));
}

async function itemAllowed(itemId, userId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(itemId || ''))) return false;
  return !!(await one(`SELECT 1 FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE i.id = $1 AND ${visibleSql('l', 2)}`, [itemId, userId]));
}

/** Wer eine Liste sieht (für Push) – null = alle */
async function listMembers(listId) {
  return (await one('SELECT members FROM shopping_lists WHERE id = $1', [listId]))?.members || null;
}

const membersSchema = z.array(z.string().uuid()).max(50).nullable().optional();
async function cleanMembers(members, userId) {
  if (!members || !members.length) return null;
  const ids = [...new Set([...members, userId])];
  const valid = (await q('SELECT id FROM users WHERE id = ANY($1::uuid[])', [ids])).rows.map((x) => x.id);
  return valid.length ? valid : null;
}

export async function defaultListId(userId) {
  const l = userId
    ? await one(`SELECT l.id FROM shopping_lists l WHERE ${visibleSql('l', 1)} ORDER BY l.sort, l.created_at LIMIT 1`, [userId])
    : await one('SELECT id FROM shopping_lists WHERE members IS NULL ORDER BY sort, created_at LIMIT 1');
  if (l) return l.id;
  return (await one('INSERT INTO shopping_lists (name, emoji) VALUES ($1, $2) RETURNING id', [seal('Einkauf'), seal('cart')])).id;
}

export default async function shoppingRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/shopping', async (req) => {
    const lists = await q(
      `SELECT l.*, count(i.*) FILTER (WHERE NOT i.checked)::int AS open FROM shopping_lists l
         LEFT JOIN shopping_items i ON i.list_id = l.id WHERE ${visibleSql('l', 1)} GROUP BY l.id ORDER BY l.sort, l.created_at`,
      [req.auth.user.id],
    );
    return { lists: lists.rows.map((l) => ({ id: l.id, name: l.name, emoji: l.emoji, open: l.open, members: l.members || null })), categories: CATEGORY_ORDER };
  });

  app.post('/api/shopping/lists', async (req, reply) => {
    const p = z.object({ name: z.string().min(1).max(60), emoji: z.string().max(16).optional().default('cart'), members: membersSchema }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Name fehlt' });
    const max = await one('SELECT COALESCE(max(sort), 0) + 1 AS s FROM shopping_lists');
    const members = await cleanMembers(p.data.members, req.auth.user.id);
    const l = await one('INSERT INTO shopping_lists (name, emoji, sort, members) VALUES ($1,$2,$3,$4) RETURNING *', [seal(p.data.name), seal(p.data.emoji), max.s, members]);
    broadcast('shopping');
    return { id: l.id, name: l.name, emoji: l.emoji, members: l.members || null };
  });

  app.put('/api/shopping/lists/:id', async (req, reply) => {
    const p = z.object({ name: z.string().min(1).max(60), emoji: z.string().max(16).optional().default('cart'), members: membersSchema }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Name fehlt' });
    if (!(await listAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    if (p.data.members === undefined) {
      await q('UPDATE shopping_lists SET name = $2, emoji = $3 WHERE id = $1', [req.params.id, seal(p.data.name), seal(p.data.emoji)]);
    } else {
      const members = await cleanMembers(p.data.members, req.auth.user.id);
      await q('UPDATE shopping_lists SET name = $2, emoji = $3, members = $4 WHERE id = $1', [req.params.id, seal(p.data.name), seal(p.data.emoji), members]);
    }
    broadcast('shopping');
    return { ok: true };
  });

  app.delete('/api/shopping/lists/:id', async (req, reply) => {
    const n = await one('SELECT count(*)::int AS n FROM shopping_lists');
    if (n.n <= 1) return reply.code(400).send({ error: 'Die letzte Liste kann nicht gelöscht werden' });
    if (!(await listAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    await q('DELETE FROM shopping_lists WHERE id = $1', [req.params.id]);
    broadcast('shopping');
    return { ok: true };
  });

  app.get('/api/shopping/lists/:id/items', async (req, reply) => {
    if (!(await listAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    const open = await q('SELECT * FROM shopping_items WHERE list_id = $1 AND NOT checked ORDER BY created_at', [req.params.id]);
    // „Im Wagen“: zuletzt abgehakte zuerst, höchstens 50
    const done = await q(
      'SELECT * FROM shopping_items WHERE list_id = $1 AND checked ORDER BY checked_at DESC NULLS LAST, created_at DESC LIMIT 50',
      [req.params.id],
    );
    return [...open.rows, ...done.rows].map(itemToApi);
  });

  // Lebensmittel-Datenbank für die Autovervollständigung: mitgelieferte und selbst gelernte Artikel
  app.get('/api/shopping/catalog', async (req) => {
    return [...GROCERIES, ...await learnedGroceries(req.auth.user.id)];
  });

  // Häufig gekaufte Artikel als Vorschläge
  app.get('/api/shopping/suggestions', async (req) => {
    const r = await q(`SELECT i.name FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id
      WHERE i.created_at > now() - interval '120 days' AND ${visibleSql('l', 1)} ORDER BY i.created_at DESC`, [req.auth.user.id]);
    const count = new Map();
    for (const { name } of r.rows) {
      const k = String(name).toLowerCase();
      const e = count.get(k) || { name, n: 0 };
      e.n++;
      count.set(k, e);
    }
    return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 30).map((x) => x.name);
  });

  app.post('/api/shopping/lists/:id/items', async (req, reply) => {
    const p = z.object({ items: z.array(z.object({ name: z.string().max(120), quantity: z.string().max(40).optional(), category: z.string().max(40).optional() })).min(1).max(100) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    if (!(await listAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    const added = await addItems(req.params.id, p.data.items, req.auth.user.id);
    await learnItems(req.params.id, added, req.auth.user.id);
    broadcast('shopping', req.auth.user.id);
    return added;
  });

  app.patch('/api/shopping/items/:id', async (req, reply) => {
    const p = z.object({
      checked: z.boolean().optional(),
      name: z.string().min(1).max(120).optional(),
      quantity: z.string().max(40).optional(),
      category: z.string().max(40).optional(),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    if (!(await itemAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    const d = p.data;
    const before = d.name || d.category ? await one('SELECT name, list_id FROM shopping_items WHERE id = $1', [req.params.id]) : null;
    const row = await one(
      `UPDATE shopping_items SET
         checked = COALESCE($2, checked),
         -- schon abgehakt: Zeitpunkt und Person vom ersten Abhaken bleiben
         checked_at = CASE WHEN $2::boolean IS TRUE AND NOT checked THEN now() WHEN $2::boolean IS FALSE THEN NULL ELSE checked_at END,
         checked_by = CASE WHEN $2::boolean IS TRUE AND NOT checked THEN $6::uuid WHEN $2::boolean IS FALSE THEN NULL ELSE checked_by END,
         name = COALESCE($3, name), quantity = COALESCE($4, quantity), category = COALESCE($5, category)
       WHERE id = $1 RETURNING *`,
      [req.params.id, d.checked ?? null, seal(d.name ?? null), seal(d.quantity ?? null), seal(d.category ?? null), req.auth.user.id],
    );
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    if (before) {
      if (String(before.name).toLowerCase() !== String(row.name).toLowerCase()) await forgetFresh(before.name);
      await learnItems(row.list_id, [row], req.auth.user.id);
    }
    broadcast('shopping', req.auth.user.id);
    return itemToApi(row);
  });

  app.delete('/api/shopping/items/:id', async (req, reply) => {
    if (!(await itemAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    const gone = await one('DELETE FROM shopping_items WHERE id = $1 RETURNING name, checked', [req.params.id]);
    if (gone && !gone.checked) await forgetFresh(gone.name);
    broadcast('shopping', req.auth.user.id);
    return { ok: true };
  });

  app.post('/api/shopping/lists/:id/clear-checked', async (req, reply) => {
    if (!(await listAllowed(req.params.id, req.auth.user.id))) return reply.code(404).send({ error: 'Nicht gefunden' });
    await q('DELETE FROM shopping_items WHERE list_id = $1 AND checked', [req.params.id]);
    broadcast('shopping', req.auth.user.id);
    return { ok: true };
  });
}
