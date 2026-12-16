// Eigene Artikel: Was jemand einträgt und nicht in der mitgelieferten Lebensmittel-Liste steht, merkt sich casadu.
// owner NULL = für alle im Haushalt; sonst nur für dieses Mitglied (Artikel aus Listen mit eingeschränkter Sichtbarkeit).
import { blind, seal } from '../src/crypto.js';
import { isLearnable } from '../src/groceries.js';

export async function up(c, log) {
  await c.query(`
    CREATE TABLE learned_groceries (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      owner       uuid REFERENCES users(id) ON DELETE CASCADE,
      name_key    text NOT NULL,                 -- Pseudonym (HMAC) zum Wiederfinden
      name        text NOT NULL,                 -- verschlüsselt
      category    text NOT NULL,                 -- verschlüsselt
      created_at  timestamptz NOT NULL DEFAULT now()
    )`);
  await c.query(`CREATE UNIQUE INDEX learned_groceries_key ON learned_groceries (name_key, COALESCE(owner, '00000000-0000-0000-0000-000000000000'::uuid))`);
  // Schon eingetragene Artikel der gemeinsamen Listen übernehmen
  const rows = (await c.query('SELECT i.name, i.category FROM shopping_items i JOIN shopping_lists l ON l.id = i.list_id WHERE l.members IS NULL ORDER BY i.created_at DESC')).rows;
  let n = 0;
  for (const r of rows) {
    const name = String(r.name || '').trim();
    if (!isLearnable(name)) continue;
    n += (await c.query('INSERT INTO learned_groceries (name_key, name, category) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [blind(name), seal(name), seal(r.category || 'Sonstiges')])).rowCount;
  }
  log.info(`Eigene Artikel: ${n} aus den Einkaufslisten übernommen`);
}
