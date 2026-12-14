import { q, one } from './db.js';
import { seal, unseal } from './crypto.js';

const cache = new Map();

export async function getSetting(key, fallback = null) {
  if (cache.has(key)) return cache.get(key);
  const row = await one('SELECT value FROM settings WHERE key = $1', [key]);
  const v = row ? unseal(row.value) : fallback;
  if (row) cache.set(key, v);
  return v;
}

export async function setSetting(key, value, client = null) {
  const run = client ? client.query.bind(client) : q;
  await run(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(seal(value))],
  );
  cache.set(key, value);
}

export function clearSettingsCache() {
  cache.clear();
}

/** { base: 'example.org', portal: 'portal' } */
export async function getDomain() {
  return getSetting('domain', null);
}

export async function portalUrl() {
  const d = await getDomain();
  return d ? `https://${d.portal}.${d.base}` : '';
}
