// Alle Inhalte verschlüsseln: Spalten werden zu Text mit "e1.<AES-256-GCM>",
// Suchfelder (E-Mail, Subdomain) bekommen einen blinden Index, Protokolle werden pseudonymisiert.
import { seal, blind } from '../src/crypto.js';

const SEALED = {
  users: ['email', 'display_name'],
  sessions: ['ip', 'user_agent'],
  invites: ['email'],
  systems: ['name', 'description', 'icon', 'subdomain', 'target_url'],
  chores: ['title', 'notes', 'emoji'],
  chore_completions: ['title'],
  shopping_lists: ['name', 'emoji'],
  shopping_items: ['name', 'quantity', 'category'],
  events: ['title', 'description', 'location'],
  calendar_sources: ['name', 'url', 'username', 'last_error'],
  recipes: ['title', 'description', 'image_url', 'ingredients', 'steps', 'tags', 'source_url'],
  budget_categories: ['name', 'emoji', 'monthly_limit'],
  transactions: ['amount', 'description'],
};

// Spalten, die bisher keine Texte waren: erst in Text umwandeln, beim Verschlüsseln zurück in den Ursprungstyp
const RETYPE = {
  recipes: { ingredients: 'ingredients::text', steps: 'steps::text', tags: 'array_to_json(tags)::text' },
  budget_categories: { monthly_limit: 'monthly_limit::text' },
  transactions: { amount: 'amount::text' },
};
const PARSE = {
  'recipes.ingredients': (v) => JSON.parse(v),
  'recipes.steps': (v) => JSON.parse(v),
  'recipes.tags': (v) => JSON.parse(v),
  'budget_categories.monthly_limit': (v) => Number(v),
  'transactions.amount': (v) => Number(v),
};

export async function up(c, log) {
  for (const [table, cols] of Object.entries(RETYPE)) {
    for (const [col, using] of Object.entries(cols)) {
      await c.query(`ALTER TABLE ${table} ALTER COLUMN ${col} DROP DEFAULT`);
      await c.query(`ALTER TABLE ${table} ALTER COLUMN ${col} TYPE text USING ${using}`);
    }
  }

  // blinde Indizes statt Klartext-Suche
  await c.query('DROP INDEX IF EXISTS users_email_lower');
  await c.query('DROP INDEX IF EXISTS systems_subdomain');
  await c.query('ALTER TABLE users ADD COLUMN email_hash text');
  await c.query('ALTER TABLE invites ADD COLUMN email_hash text');
  await c.query('ALTER TABLE systems ADD COLUMN subdomain_hash text');
  for (const t of ['users', 'invites']) {
    for (const r of (await c.query(`SELECT id, email FROM ${t}`)).rows) {
      await c.query(`UPDATE ${t} SET email_hash = $2 WHERE id = $1`, [r.id, blind(r.email)]);
    }
  }
  for (const r of (await c.query('SELECT id, subdomain FROM systems')).rows) {
    await c.query('UPDATE systems SET subdomain_hash = $2 WHERE id = $1', [r.id, blind(r.subdomain)]);
  }
  await c.query('ALTER TABLE users ALTER COLUMN email_hash SET NOT NULL');
  await c.query('CREATE UNIQUE INDEX users_email_hash ON users (email_hash)');
  await c.query('ALTER TABLE invites ALTER COLUMN email_hash SET NOT NULL');
  await c.query('ALTER TABLE systems ALTER COLUMN subdomain_hash SET NOT NULL');
  await c.query('CREATE UNIQUE INDEX systems_subdomain_hash ON systems (subdomain_hash)');

  // Inhalte verschlüsseln
  let n = 0;
  for (const [table, cols] of Object.entries(SEALED)) {
    const rows = (await c.query(`SELECT ctid::text AS rid, ${cols.join(', ')} FROM ${table}`)).rows;
    for (const r of rows) {
      const vals = cols.map((col) => {
        const v = r[col];
        if (v === null || v === undefined) return null;
        const parse = PARSE[`${table}.${col}`];
        return seal(parse && typeof v === 'string' ? parse(v) : v);
      });
      await c.query(
        `UPDATE ${table} SET ${cols.map((col, i) => `${col} = $${i + 2}`).join(', ')} WHERE ctid = $1::tid`,
        [r.rid, ...vals],
      );
      n++;
    }
  }

  // Einstellungen (Haushaltsname, Mail-Server, KI …) als Ganzes verschlüsseln
  for (const r of (await c.query('SELECT key, value FROM settings')).rows) {
    await c.query('UPDATE settings SET value = $2 WHERE key = $1', [r.key, JSON.stringify(seal(r.value))]);
  }

  // Zwischenspeicher der Handy-Kalender neu aufbauen (wird ab jetzt verschlüsselt geschrieben)
  await c.query('DELETE FROM calendar_cache');
  await c.query('UPDATE calendar_sources SET last_sync = NULL');
  // Anmelde-Protokoll nur noch pseudonymisiert
  await c.query('DELETE FROM login_attempts');
  log?.info?.(`Verschlüsselung: ${n} Datensätze umgestellt`);
}
