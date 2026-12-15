import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { broadcast } from '../live.js';
import { seal } from '../crypto.js';
import { fetchText } from '../net.js';
import { aiJson, AiError } from '../ai.js';
import { addItems, defaultListId, listAllowed } from './shopping.js';

const ingredientSchema = z.object({ amount: z.union([z.string(), z.number()]).nullable().optional(), unit: z.string().max(30).nullable().optional(), name: z.string().min(1).max(120) });
export const recipeSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional().default(''),
  imageUrl: z.string().max(1000).optional().default(''),
  servings: z.coerce.number().int().min(1).max(100).optional().default(2),
  prepMinutes: z.coerce.number().int().min(0).max(2000).nullable().optional().default(null),
  cookMinutes: z.coerce.number().int().min(0).max(5000).nullable().optional().default(null),
  ingredients: z.array(ingredientSchema).max(100).optional().default([]),
  steps: z.array(z.string().max(4000)).max(100).optional().default([]),
  tags: z.array(z.string().max(30)).max(20).optional().default([]),
  sourceUrl: z.string().max(1000).optional().default(''),
});

const toApi = (r) => ({
  id: r.id, title: r.title, description: r.description, imageUrl: r.image_url, servings: r.servings,
  prepMinutes: r.prep_minutes, cookMinutes: r.cook_minutes, ingredients: r.ingredients, steps: r.steps,
  tags: r.tags, sourceUrl: r.source_url, favorite: r.favorite, createdAt: r.created_at,
});

const normIngredients = (list) => list.map((i) => ({ amount: i.amount == null || i.amount === '' ? '' : String(i.amount), unit: i.unit || '', name: i.name.trim() }));

export async function createRecipe(d, userId) {
  const row = await one(
    `INSERT INTO recipes (title, description, image_url, servings, prep_minutes, cook_minutes, ingredients, steps, tags, source_url, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [seal(d.title.trim()), seal(d.description), seal(d.imageUrl), d.servings, d.prepMinutes, d.cookMinutes, seal(normIngredients(d.ingredients)), seal(d.steps.filter(Boolean)), seal(d.tags), seal(d.sourceUrl), userId],
  );
  return toApi(row);
}

/** Menge umrechnen: "200", "1,5", "1/2", "½", "1 ½", "1-2"; anderes bleibt unverändert */
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
function scaleAmount(amount, factor) {
  if (factor === 1) return amount;
  const num = (t) => {
    const m = t.trim().match(/^(?:(\d+)\s*\/\s*(\d+)|(\d+(?:[.,]\d+)?)?\s*([½¼¾⅓⅔⅛])?)$/);
    if (!m || !t.trim()) return NaN;
    return m[1] ? Number(m[1]) / Number(m[2]) : Number((m[3] || '0').replace(',', '.')) + (FRACTIONS[m[4]] || 0);
  };
  const parts = String(amount ?? '').split('-').map(num);
  if (parts.length > 2 || !parts.every(Number.isFinite)) return amount;
  return parts.map((n) => String(Math.round(n * factor * (n * factor < 1 ? 100 : 10)) / (n * factor < 1 ? 100 : 10)).replace('.', ',')).join('-');
}

/** Zutaten eines Rezepts als Einkaufsartikel für X Personen (only = nur diese Zutaten) */
export function recipeItems(r, servings, only = null) {
  const factor = servings / (r.servings || 1);
  const names = only ? new Set(only) : null;
  return r.ingredients.filter((i) => !names || names.has(i.name))
    .map((i) => ({ name: i.name, quantity: [scaleAmount(i.amount, factor), i.unit].filter(Boolean).join(' ') }));
}

// ---- Import: zuerst strukturierte Daten (schema.org/Recipe) der Seite, sonst KI ----
function isoMinutes(iso) {
  const m = String(iso || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!m) return null;
  const v = (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0));
  return v || null;
}

function findRecipeLd(html) {
  const blocks = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const visit = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) { for (const n of node) { const r = visit(n); if (r) return r; } return null; }
    const t = node['@type'];
    if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return node;
    return visit(node['@graph']) || null;
  };
  for (const b of blocks) {
    try { const r = visit(JSON.parse(b.trim())); if (r) return r; } catch { /* nächster */ }
  }
  return null;
}

const decodeEntities = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, '').trim();

function parseIngredientLine(line) {
  const m = decodeEntities(line).match(/^([\d.,/½¼¾⅓⅔\s-]+)?\s*(g|kg|ml|l|el|tl|esslöffel|teelöffel|prise|prisen|stück|stk\.?|dose|dosen|bund|pck\.?|päckchen|becher|tasse|tassen|zehe|zehen|scheibe|scheiben|msp\.?|cup|cups|tbsp|tsp|oz|lb)?\.?\s+(.+)$/i);
  if (!m) return { amount: '', unit: '', name: decodeEntities(line) };
  return { amount: (m[1] || '').trim(), unit: (m[2] || '').trim(), name: m[3].trim() };
}

function fromLd(ld, url) {
  const img = Array.isArray(ld.image) ? ld.image[0] : ld.image;
  const steps = [];
  const walk = (s) => {
    if (!s) return;
    if (typeof s === 'string') steps.push(decodeEntities(s));
    else if (Array.isArray(s)) s.forEach(walk);
    else if (s.itemListElement) walk(s.itemListElement);
    else if (s.text) steps.push(decodeEntities(s.text));
  };
  walk(ld.recipeInstructions);
  const servings = parseInt(Array.isArray(ld.recipeYield) ? ld.recipeYield[0] : ld.recipeYield, 10);
  return {
    title: decodeEntities(ld.name) || 'Rezept',
    description: decodeEntities(ld.description).slice(0, 2000),
    imageUrl: (typeof img === 'string' ? img : img?.url) || '',
    servings: Number.isFinite(servings) && servings > 0 ? Math.min(servings, 100) : 2,
    prepMinutes: isoMinutes(ld.prepTime),
    cookMinutes: isoMinutes(ld.cookTime) || isoMinutes(ld.totalTime),
    ingredients: (ld.recipeIngredient || []).slice(0, 100).map(parseIngredientLine),
    steps: steps.filter(Boolean).slice(0, 100),
    tags: [ld.recipeCategory, ld.recipeCuisine].flat().filter((t) => typeof t === 'string').slice(0, 5),
    sourceUrl: url,
  };
}

const RECIPE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'servings', 'prepMinutes', 'cookMinutes', 'ingredients', 'steps', 'tags'],
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    servings: { type: 'integer' },
    prepMinutes: { type: ['integer', 'null'] },
    cookMinutes: { type: ['integer', 'null'] },
    ingredients: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['amount', 'unit', 'name'], properties: { amount: { type: 'string' }, unit: { type: 'string' }, name: { type: 'string' } } },
    },
    steps: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

const RECIPE_SYSTEM = `Du extrahierst Rezepte für eine deutschsprachige Haushalts-App.
Gib das Rezept auf Deutsch zurück (übersetze bei Bedarf). Mengen als Text (z. B. "200", "1/2", "1-2"), Einheiten kurz (g, ml, EL, TL, Stück, Prise).
Arbeitsschritte als einzelne, klare Sätze. tags: 1-4 kurze Schlagworte (z. B. vegetarisch, schnell, Pasta).
Wenn Angaben fehlen, schätze sinnvoll; Zeiten in Minuten oder null.
Nenne Mengen in den Arbeitsschritten immer als Zahl mit Einheit vor der Zutat (z. B. "200 g Mehl unterrühren", "2 Eier verquirlen"), damit sie beim Umrechnen auf andere Personenzahlen mitwachsen.`;

const RECIPE_EDIT_SYSTEM = `Du überarbeitest Rezepte einer deutschsprachigen Haushalts-App nach den Wünschen der Nutzer.
Ändere nur, was der Wunsch erfordert; alles andere (Titel, Schritte, Mengen, Zeiten, Schlagworte) bleibt unverändert, außer es muss sinnvoll angepasst werden.
Halte Zutatenliste und Arbeitsschritte stimmig: Wird eine Zutat ersetzt, entfernt oder in der Menge geändert, passe auch die Schritte an.
Portionen (servings) nur ändern, wenn ausdrücklich gewünscht; dann alle Mengen in Zutaten und Schritten umrechnen.
Mengen als Text (z. B. "200", "1/2"), Einheiten kurz (g, ml, EL, TL, Stück, Prise). In den Schritten Mengen als Zahl mit Einheit vor der Zutat (z. B. "200 g Mehl").
Antworte auf Deutsch, ohne Emojis.`;

export default async function recipeRoutes(app) {
  app.addHook('preHandler', requireUser);

  app.get('/api/recipes', async () => {
    const r = await q('SELECT * FROM recipes ORDER BY favorite DESC, updated_at DESC');
    return r.rows.map(toApi);
  });

  app.get('/api/recipes/:id', async (req, reply) => {
    const r = await one('SELECT * FROM recipes WHERE id = $1', [req.params.id]);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    return toApi(r);
  });

  app.post('/api/recipes', async (req, reply) => {
    const p = recipeSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const r = await createRecipe(p.data, req.auth.user.id);
    broadcast('recipes', req.auth.user.id);
    return r;
  });

  app.put('/api/recipes/:id', async (req, reply) => {
    const p = recipeSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const d = p.data;
    const row = await one(
      `UPDATE recipes SET title=$2, description=$3, image_url=$4, servings=$5, prep_minutes=$6, cook_minutes=$7, ingredients=$8,
              steps=$9, tags=$10, source_url=$11, updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, seal(d.title.trim()), seal(d.description), seal(d.imageUrl), d.servings, d.prepMinutes, d.cookMinutes, seal(normIngredients(d.ingredients)), seal(d.steps.filter(Boolean)), seal(d.tags), seal(d.sourceUrl)],
    );
    if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
    broadcast('recipes', req.auth.user.id);
    return toApi(row);
  });

  app.post('/api/recipes/:id/favorite', async (req) => {
    const r = await one('UPDATE recipes SET favorite = NOT favorite WHERE id = $1 RETURNING favorite', [req.params.id]);
    broadcast('recipes', req.auth.user.id);
    return { favorite: r?.favorite };
  });

  app.delete('/api/recipes/:id', async (req) => {
    await q('DELETE FROM recipes WHERE id = $1', [req.params.id]);
    broadcast('recipes', req.auth.user.id);
    return { ok: true };
  });

  // Zutaten auf die Einkaufsliste (optional für andere Portionenzahl)
  app.post('/api/recipes/:id/to-shopping', async (req, reply) => {
    const r = await one('SELECT * FROM recipes WHERE id = $1', [req.params.id]);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    const servings = Number(req.body?.servings) || r.servings;
    const items = recipeItems(r, servings, Array.isArray(req.body?.only) ? req.body.only : null);
    const listId = req.body?.listId || (await defaultListId(req.auth.user.id));
    if (!(await listAllowed(listId, req.auth.user.id))) return reply.code(404).send({ error: 'Liste nicht gefunden' });
    const added = await addItems(listId, items, req.auth.user.id, { merge: true });
    broadcast('shopping', req.auth.user.id);
    return { added: added.length };
  });

  // Import aus URL, Text oder Foto
  // Rezept per KI überarbeiten (z. B. „vegetarisch machen“, „weniger Zucker“) – liefert nur einen Entwurf, gespeichert wird im Formular
  app.post('/api/recipes/:id/ai-edit', async (req, reply) => {
    const p = z.object({ instruction: z.string().trim().min(2).max(2000) }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Bitte beschreiben, was geändert werden soll' });
    const r = await one('SELECT * FROM recipes WHERE id = $1', [req.params.id]);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    const cur = toApi(r);
    const plain = { title: cur.title, description: cur.description, servings: cur.servings, prepMinutes: cur.prepMinutes, cookMinutes: cur.cookMinutes, ingredients: cur.ingredients, steps: cur.steps, tags: cur.tags };
    try {
      const recipe = await aiJson({ system: RECIPE_EDIT_SYSTEM, user: `Aktuelles Rezept (JSON):\n${JSON.stringify(plain)}\n\nWunsch: ${p.data.instruction}`, schema: RECIPE_JSON_SCHEMA });
      return { recipe: { ...cur, ...recipe, id: cur.id } };
    } catch (e) {
      if (e instanceof AiError) return reply.code(400).send({ error: e.message });
      return reply.code(400).send({ error: `Änderung fehlgeschlagen: ${e.message}` });
    }
  });

  app.post('/api/recipes/import', { bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
    const p = z.object({
      url: z.string().max(1000).optional(),
      text: z.string().max(30000).optional(),
      image: z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']), data: z.string().max(11_000_000) }).optional(),
    }).safeParse(req.body);
    if (!p.success || (!p.data.url && !p.data.text && !p.data.image)) return reply.code(400).send({ error: 'Bitte Link, Text oder Foto angeben' });
    try {
      if (p.data.url) {
        const { text: html, url } = await fetchText(p.data.url.trim(), { maxBytes: 5 * 1024 * 1024 });
        const ld = findRecipeLd(html);
        if (ld) return { recipe: fromLd(ld, url), via: 'seite' };
        const plain = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 25000);
        const recipe = await aiJson({ system: RECIPE_SYSTEM, user: `Extrahiere das Rezept von dieser Webseite (${url}):\n\n${plain}`, schema: RECIPE_JSON_SCHEMA });
        return { recipe: { ...recipe, sourceUrl: url }, via: 'ki' };
      }
      if (p.data.image) {
        const recipe = await aiJson({ system: RECIPE_SYSTEM, user: `Lies das Rezept auf diesem Foto aus.${p.data.text ? ` Hinweis: ${p.data.text}` : ''}`, images: [p.data.image], schema: RECIPE_JSON_SCHEMA });
        return { recipe, via: 'ki' };
      }
      const recipe = await aiJson({ system: RECIPE_SYSTEM, user: `Mach aus folgendem Text ein Rezept:\n\n${p.data.text}`, schema: RECIPE_JSON_SCHEMA });
      return { recipe, via: 'ki' };
    } catch (e) {
      if (e instanceof AiError) return reply.code(400).send({ error: e.message });
      return reply.code(400).send({ error: `Import fehlgeschlagen: ${e.message}` });
    }
  });
}
