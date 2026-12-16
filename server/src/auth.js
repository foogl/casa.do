import { q, one } from './db.js';
import { randomToken, sha256, seal, blind } from './crypto.js';
import { getDomain } from './settings.js';

export const COOKIE = 'home_sid';
const SHORT_TTL_MS = 12 * 3600 * 1000;      // ohne "angemeldet bleiben"
const LONG_TTL_MS = 30 * 24 * 3600 * 1000;  // mit "angemeldet bleiben"
const INACTIVITY_MS = 2 * 3600 * 1000;      // kurze Sitzung läuft nach 2 h Inaktivität ab

const TRUSTED_PROXIES = (process.env.TRUSTED_PROXIES || '127.0.0.1,::1')
  .split(',').map((s) => s.trim()).filter(Boolean);

const ipv4ToInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
/** Eintrag ist eine IP oder ein IPv4-Netz in CIDR-Schreibweise (z. B. 172.16.0.0/12) */
function matchesProxy(ip) {
  return TRUSTED_PROXIES.some((entry) => {
    if (!entry.includes('/')) return entry === ip;
    const [net, bits] = entry.split('/');
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip) || !/^\d+\.\d+\.\d+\.\d+$/.test(net)) return false;
    const mask = Number(bits) === 0 ? 0 : (~0 << (32 - Number(bits))) >>> 0;
    return (ipv4ToInt(ip) & mask) === (ipv4ToInt(net) & mask);
  });
}

const remoteOf = (req) => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

/** Echte Client-IP: nur vom vertrauenswürdigen Proxy (Caddy) wird X-Real-IP übernommen. */
export function clientIp(req) {
  const remote = remoteOf(req);
  if (matchesProxy(remote) && req.headers['x-real-ip']) {
    return String(req.headers['x-real-ip']).slice(0, 64);
  }
  return remote;
}

export function fromTrustedProxy(req) {
  return matchesProxy(remoteOf(req));
}

async function cookieOptions(maxAgeSec) {
  const d = await getDomain();
  const o = { path: '/', httpOnly: true, secure: true, sameSite: 'lax' };
  if (d?.base) o.domain = `.${d.base}`;
  if (maxAgeSec) o.maxAge = maxAgeSec;
  return o;
}

export async function createSession(req, reply, userId, remember) {
  const token = randomToken(32);
  const ttl = remember ? LONG_TTL_MS : SHORT_TTL_MS;
  await q(
    `INSERT INTO sessions (id, user_id, remember, ip, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + ($6 || ' milliseconds')::interval)`,
    [sha256(token), userId, !!remember, seal(clientIp(req)), seal(String(req.headers['user-agent'] || '').slice(0, 300)), String(ttl)],
  );
  reply.setCookie(COOKIE, token, await cookieOptions(remember ? Math.floor(ttl / 1000) : undefined));
}

export async function destroySession(req, reply) {
  const token = req.cookies?.[COOKIE];
  if (token) await q('DELETE FROM sessions WHERE id = $1', [sha256(token)]);
  reply.clearCookie(COOKIE, await cookieOptions());
}

/** Liefert { session, user } oder null. Aktualisiert last_seen gedrosselt. */
export async function loadSession(req) {
  const authz = String(req.headers.authorization || '');
  if (authz.startsWith('Bearer cdu_')) return loadApiToken(authz.slice(7).trim());
  if (authz.startsWith(`Bearer ${INTERNAL_PREFIX}`)) return loadInternal(authz.slice(7).trim());
  const token = req.cookies?.[COOKIE];
  if (!token || token.length > 100) return null;
  const id = sha256(token);
  const row = await one(
    `SELECT s.id AS sid, s.remember, s.last_seen, s.expires_at,
            u.id, u.email, u.display_name, u.role, u.color, u.disabled, u.avatar_v
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [id],
  );
  if (!row || row.disabled) return null;
  const idle = Date.now() - new Date(row.last_seen).getTime();
  if (!row.remember && idle > INACTIVITY_MS) {
    await q('DELETE FROM sessions WHERE id = $1', [id]);
    return null;
  }
  if (idle > 60 * 1000) await q('UPDATE sessions SET last_seen = now() WHERE id = $1', [id]);
  return {
    sessionId: row.sid,
    user: { id: row.id, email: row.email, name: row.display_name, role: row.role, color: row.color, avatar_v: row.avatar_v },
  };
}

/** Persönlicher Zugangsschlüssel (MCP/API): gleiche Rechte wie das Mitglied, aber keine Admin-Funktionen */
export const API_TOKEN_PREFIX = 'cdu_';
async function loadApiToken(token) {
  if (!token || token.length > 100) return null;
  const row = await one(
    `SELECT t.id AS tid, t.last_used, u.id, u.email, u.display_name, u.role, u.color, u.disabled, u.avatar_v
       FROM api_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND (t.expires_at IS NULL OR t.expires_at > now())`,
    [sha256(token)],
  );
  if (!row || row.disabled) return null;
  if (!row.last_used || Date.now() - new Date(row.last_used).getTime() > 60 * 1000) await q('UPDATE api_tokens SET last_used = now() WHERE id = $1', [row.tid]);
  return { tokenId: row.tid, viaToken: true, user: { id: row.id, email: row.email, name: row.display_name, role: row.role, color: row.color, avatar_v: row.avatar_v } };
}

// Kurzlebiger Schlüssel nur im Arbeitsspeicher: casadu ruft damit die eigene API für ein Mitglied auf (Alexa)
const INTERNAL_PREFIX = 'cin_';
const internal = new Map();
async function loadInternal(token) {
  const userId = internal.get(token);
  const u = userId && await one('SELECT id, email, display_name, role, color, avatar_v FROM users WHERE id = $1 AND NOT disabled', [userId]);
  return u ? { viaToken: true, user: { id: u.id, email: u.email, name: u.display_name, role: u.role, color: u.color, avatar_v: u.avatar_v } } : null;
}
export async function withInternalToken(userId, fn) {
  const token = `${INTERNAL_PREFIX}${randomToken(32)}`;
  internal.set(token, userId);
  try { return await fn(token); } finally { internal.delete(token); }
}

export const photoUrl = (u) => (u.avatar_v ? `/api/avatar/${u.id}?v=${u.avatar_v}` : null);

export function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name ?? u.display_name, role: u.role, color: u.color, photo: photoUrl(u) };
}

// ---- Schutz gegen Durchprobieren ----
const WINDOW = '15 minutes';
export async function tooManyAttempts(ip, email) {
  const r = await one(
    `SELECT count(*) FILTER (WHERE ip = $1)::int AS by_ip,
            count(*) FILTER (WHERE email = $2)::int AS by_email
       FROM login_attempts WHERE success = false AND at > now() - interval '${WINDOW}'`,
    [blind(ip), blind(email) || ''],
  );
  return r.by_ip >= 10 || (email && r.by_email >= 5);
}

export async function recordAttempt(ip, email, success) {
  await q('INSERT INTO login_attempts (ip, email, success) VALUES ($1, $2, $3)', [blind(ip), blind(email), success]);
}

export async function cleanup() {
  await q(`DELETE FROM sessions WHERE expires_at < now()`);
  await q(`DELETE FROM auth_challenges WHERE expires_at < now()`);
  await q(`DELETE FROM login_attempts WHERE at < now() - interval '30 days'`);
}

// ---- Fastify-Guards ----
export async function requireUser(req, reply) {
  if (!req.auth) return reply.code(401).send({ error: 'Nicht angemeldet' });
}

export async function requireAdmin(req, reply) {
  if (!req.auth) return reply.code(401).send({ error: 'Nicht angemeldet' });
  if (req.auth.viaToken) return reply.code(403).send({ error: 'Mit einem Zugangsschlüssel nicht erlaubt' });
  if (req.auth.user.role !== 'admin') return reply.code(403).send({ error: 'Nur für Admins' });
}

/** Nur mit echter Anmeldung im Browser (nicht per Zugangsschlüssel) – z. B. Schlüssel verwalten, Passwort ändern */
export async function requireBrowser(req, reply) {
  if (!req.auth) return reply.code(401).send({ error: 'Nicht angemeldet' });
  if (req.auth.viaToken) return reply.code(403).send({ error: 'Mit einem Zugangsschlüssel nicht erlaubt' });
}
