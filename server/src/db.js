import pg from 'pg';
import { unseal, SEAL_PREFIX } from './crypto.js';

// Verschlüsselte Inhalte werden beim Lesen automatisch entschlüsselt (Text-Spalten, OID 25).
pg.types.setTypeParser(25, (v) => (v.startsWith(SEAL_PREFIX) ? unseal(v) : v));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

export const q = (text, params) => pool.query(text, params);

export async function one(text, params) {
  const r = await pool.query(text, params);
  return r.rows[0] ?? null;
}

export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
