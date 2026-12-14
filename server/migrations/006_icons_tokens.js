// 1) Emojis in Aufgaben, Listen, Budget-Kategorien und Belohnungen durch Icon-Schlüssel ersetzen (professionelleres Erscheinungsbild).
// 2) Persönliche Zugangsschlüssel für MCP/API.
import { seal } from '../src/crypto.js';

const MAP = {
  '🧹': 'clean', '🧽': 'spray', '🍽️': 'dishes', '🍽': 'dishes', '🗑️': 'trash', '🗑': 'trash', '♻️': 'recycle', '🧺': 'laundry', '👕': 'shirt',
  '🛁': 'bath', '🚿': 'shower', '🚽': 'toilet', '🛏️': 'bed', '🛏': 'bed', '🛋️': 'sofa', '🪴': 'plant', '🌱': 'garden', '🌳': 'tree',
  '🐕': 'dog', '🐶': 'dog', '🐈': 'cat', '🐱': 'cat', '🐾': 'pet', '🛒': 'cart', '🧊': 'fridge', '🍳': 'cook', '🚗': 'car', '🚲': 'bike',
  '📦': 'package', '🔧': 'tools', '🔨': 'hammer', '👶': 'baby', '💧': 'water', '💡': 'light', '🏠': 'home', '🪟': 'spray', '✂️': 'scissors',
  '🏪': 'store', '💊': 'pharmacy', '🍷': 'wine', '🎁': 'gift', '🎬': 'film', '🍕': 'pizza', '🍦': 'icecream', '🎮': 'game', '🛌': 'sleep',
  '☕': 'coffee', '🎵': 'music', '🎉': 'party', '🎂': 'cake', '🏆': 'trophy', '❤️': 'heart', '⭐': 'star', '🥦': 'produce', '🍎': 'apple',
  '🥖': 'bread', '🧀': 'milk', '🥛': 'milk', '🥩': 'meat', '🐟': 'fish', '🥤': 'drinks', '🍺': 'beer', '🍫': 'sweets', '💶': 'money',
  '💰': 'money', '💵': 'money', '🪙': 'coins', '🐷': 'savings', '🧾': 'receipt', '⛽': 'fuel', '🏥': 'health', '🎓': 'school', '✈️': 'travel',
  '⚡': 'power', '📱': 'phone', '📺': 'tv', '🏦': 'bank', '💼': 'work', '🎟️': 'ticket', '🏋️': 'sport', '📚': 'book', '🚌': 'bus',
};
const DEFAULTS = { chores: 'clean', shopping_lists: 'cart', budget_categories: 'money', rewards: 'gift' };

export async function up(c, log) {
  let n = 0;
  for (const [table, fallback] of Object.entries(DEFAULTS)) {
    const rows = (await c.query(`SELECT id, emoji FROM ${table}`)).rows;
    for (const r of rows) {
      const v = String(r.emoji || '').trim();
      if (/^[a-z]+$/.test(v)) continue; // schon ein Schlüssel
      const key = MAP[v] || MAP[v.replace(/️/g, '')] || (v ? fallback : (table === 'chores' ? '' : fallback));
      await c.query(`UPDATE ${table} SET emoji = $2 WHERE id = $1`, [r.id, seal(key)]);
      n++;
    }
  }
  await c.query(`ALTER TABLE chores ALTER COLUMN emoji SET DEFAULT ''`);
  await c.query(`ALTER TABLE shopping_lists ALTER COLUMN emoji SET DEFAULT ''`);
  await c.query(`ALTER TABLE budget_categories ALTER COLUMN emoji SET DEFAULT ''`);

  await c.query(`
    CREATE TABLE api_tokens (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name        text NOT NULL,                 -- verschlüsselt
      token_hash  text NOT NULL UNIQUE,          -- sha256, der Schlüssel selbst wird nie gespeichert
      hint        text NOT NULL,                 -- letzte Zeichen zur Wiedererkennung
      created_at  timestamptz NOT NULL DEFAULT now(),
      last_used   timestamptz,
      expires_at  timestamptz
    )`);
  log.info(`Icons: ${n} Einträge umgestellt; Tabelle api_tokens angelegt`);
}
