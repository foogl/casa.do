import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { decrypt, encrypt, seal, blind, randomToken, sha256, verifyPassword, hashPassword, checkTotp, newTotp, passwordProblem, newRecoveryCode, recoveryHash } from '../crypto.js';
import {
  clientIp, createSession, destroySession, tooManyAttempts, recordAttempt, requireUser, publicUser, requireBrowser,
} from '../auth.js';
import { getSetting, getDomain } from '../settings.js';

// Gegen Timing-Unterschiede bei unbekannter E-Mail
const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

/** Prüft TOTP und verhindert, dass derselbe Code zweimal benutzt wird. */
export async function verifyUserTotp(userRow, code) {
  const secret = decrypt(userRow.totp_secret_enc);
  if (!secret || !checkTotp(code, secret)) return false;
  const reused = userRow.totp_last_code === String(code)
    && userRow.totp_last_at && Date.now() - new Date(userRow.totp_last_at).getTime() < 120_000;
  if (reused) return false;
  await q('UPDATE users SET totp_last_code = $2, totp_last_at = now() WHERE id = $1', [userRow.id, String(code)]);
  return true;
}

/** Löst einen Backup-Code ein. Das UPDATE ist unteilbar, jeder Code gilt also nur einmal. */
async function redeemRecoveryCode(userId, code) {
  const hash = recoveryHash(userId, code);
  if (!hash) return false;
  return !!(await one('UPDATE recovery_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING id', [userId, hash]));
}

export default async function authRoutes(app) {
  app.post('/api/auth/login', async (req, reply) => {
    const ip = clientIp(req);
    const email = String(req.body?.email || '').trim().slice(0, 200);
    const password = String(req.body?.password || '');
    if (await tooManyAttempts(ip, email)) {
      return reply.code(429).send({ error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
    }
    const u = await one('SELECT * FROM users WHERE email_hash = $1', [blind(email)]);
    const ok = await verifyPassword(u?.password_hash || DUMMY_HASH, password);
    if (!u || !ok || u.disabled) {
      await recordAttempt(ip, email, false);
      return reply.code(401).send({ error: 'E-Mail oder Passwort falsch' });
    }
    // 2FA ist freiwillig: ohne hinterlegte Authenticator-App reicht das Passwort
    if (!u.totp_secret_enc) {
      await recordAttempt(ip, email, true);
      await createSession(req, reply, u.id, !!req.body?.remember);
      return { next: 'done' };
    }
    const challenge = randomToken(24);
    await q(
      `INSERT INTO auth_challenges (id, user_id, expires_at) VALUES ($1, $2, now() + interval '5 minutes')`,
      [sha256(challenge), u.id],
    );
    return { next: 'totp', challenge };
  });

  app.post('/api/auth/totp', async (req, reply) => {
    const ip = clientIp(req);
    const challenge = String(req.body?.challenge || '');
    const code = String(req.body?.code || '').replace(/\s/g, '');
    const ch = await one(
      `SELECT c.id AS cid, c.attempts, u.* FROM auth_challenges c JOIN users u ON u.id = c.user_id
        WHERE c.id = $1 AND c.expires_at > now()`,
      [sha256(challenge)],
    );
    if (!ch) return reply.code(401).send({ error: 'Anmeldung abgelaufen. Bitte neu anmelden.', restart: true });
    if (await tooManyAttempts(ip, ch.email)) {
      await q('DELETE FROM auth_challenges WHERE id = $1', [ch.cid]);
      return reply.code(429).send({ error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.', restart: true });
    }
    // 6 Ziffern = Authenticator-App, sonst Backup-Code
    const valid = /^\d{6}$/.test(code) ? await verifyUserTotp(ch, code) : await redeemRecoveryCode(ch.id, code);
    if (!valid) {
      await recordAttempt(ip, ch.email, false);
      const r = await one('UPDATE auth_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts', [ch.cid]);
      if (r.attempts >= 5) {
        await q('DELETE FROM auth_challenges WHERE id = $1', [ch.cid]);
        return reply.code(401).send({ error: 'Zu viele falsche Codes. Bitte neu anmelden.', restart: true });
      }
      return reply.code(401).send({ error: 'Code ist falsch, abgelaufen oder schon benutzt' });
    }
    await q('DELETE FROM auth_challenges WHERE id = $1', [ch.cid]);
    await recordAttempt(ip, ch.email, true);
    await createSession(req, reply, ch.id, !!req.body?.remember);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await destroySession(req, reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const household = await getSetting('household', { name: 'Zuhause' });
    const domain = await getDomain();
    if (!req.auth) return { user: null, household, domain };
    return { user: publicUser(req.auth.user), household, domain };
  });

  // ---- eigenes Profil ----
  app.patch('/api/me', { preHandler: requireBrowser }, async (req, reply) => {
    const p = z.object({
      name: z.string().min(1).max(60).optional(),
      color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const u = await one(
      `UPDATE users SET display_name = COALESCE($2, display_name), color = COALESCE($3, color)
        WHERE id = $1 RETURNING id, email, display_name, role, color, avatar_v`,
      [req.auth.user.id, p.data.name ? seal(p.data.name.trim()) : null, p.data.color ?? null],
    );
    return { user: publicUser(u) };
  });

  // Persönliche Oberfläche: Navigation (Reihenfolge, ausgeblendet, verknüpfte Listen) + Dashboard-Kacheln
  const uiKey = z.string().max(80).regex(/^(\/[a-z-]*|list:[0-9a-f-]{36})$/i);
  const uiSchema = z.object({
    nav: z.array(z.object({ key: uiKey, hidden: z.boolean().optional().default(false) })).max(40).optional(),
    tiles: z.array(uiKey).max(20).optional(),
  });
  app.get('/api/me/ui', { preHandler: requireUser }, async (req) => (await one('SELECT ui_prefs FROM users WHERE id = $1', [req.auth.user.id]))?.ui_prefs || {});
  app.put('/api/me/ui', { preHandler: requireBrowser }, async (req, reply) => {
    const p = uiSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    const r = await one(`UPDATE users SET ui_prefs = ui_prefs || $2::jsonb WHERE id = $1 RETURNING ui_prefs`, [req.auth.user.id, JSON.stringify(p.data)]);
    return r.ui_prefs;
  });

  app.post('/api/me/password', { preHandler: requireBrowser }, async (req, reply) => {
    const u = await one('SELECT * FROM users WHERE id = $1', [req.auth.user.id]);
    if (!(await verifyPassword(u.password_hash, String(req.body?.current || '')))) {
      await recordAttempt(clientIp(req), u.email, false);
      return reply.code(400).send({ error: 'Aktuelles Passwort ist falsch' });
    }
    const err = passwordProblem(req.body?.next);
    if (err) return reply.code(400).send({ error: err });
    await q('UPDATE users SET password_hash = $2 WHERE id = $1', [u.id, await hashPassword(req.body.next)]);
    // alle anderen Sitzungen beenden
    await q('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [u.id, req.auth.sessionId]);
    return { ok: true };
  });

  app.get('/api/me/totp', { preHandler: requireBrowser }, async (req) => {
    const u = await one('SELECT totp_secret_enc IS NOT NULL AS on FROM users WHERE id = $1', [req.auth.user.id]);
    const r = await one('SELECT count(*)::int AS total, count(*) FILTER (WHERE used_at IS NULL)::int AS left FROM recovery_codes WHERE user_id = $1', [req.auth.user.id]);
    return { enabled: !!u?.on, recovery: { total: r.total, left: r.left } };
  });

  // Neue Backup-Codes erstellen – nur mit aktuellem Passwort; frühere Codes werden ungültig.
  // Die Codes gibt es nur in dieser einen Antwort, danach kennt sie auch der Server nicht mehr.
  app.post('/api/me/recovery-codes', { preHandler: requireBrowser }, async (req, reply) => {
    const ip = clientIp(req);
    const u = await one('SELECT * FROM users WHERE id = $1', [req.auth.user.id]);
    if (await tooManyAttempts(ip, u.email)) return reply.code(429).send({ error: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.' });
    if (!(await verifyPassword(u.password_hash, String(req.body?.password || '')))) {
      await recordAttempt(ip, u.email, false);
      return reply.code(400).send({ error: 'Passwort ist falsch' });
    }
    if (!u.totp_secret_enc) return reply.code(400).send({ error: 'Bitte zuerst die 2FA einrichten' });
    const codes = Array.from({ length: 10 }, newRecoveryCode);
    await tx(async (c) => {
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [u.id]);
      await c.query('DELETE FROM recovery_codes WHERE user_id = $1', [u.id]);
      for (const code of codes) await c.query('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)', [u.id, recoveryHash(u.id, code)]);
    });
    reply.header('Cache-Control', 'no-store');
    return { codes };
  });

  // 2FA ausschalten – nur mit aktuellem Passwort
  app.post('/api/me/totp/disable', { preHandler: requireBrowser }, async (req, reply) => {
    const u = await one('SELECT * FROM users WHERE id = $1', [req.auth.user.id]);
    if (!(await verifyPassword(u.password_hash, String(req.body?.password || '')))) {
      await recordAttempt(clientIp(req), u.email, false);
      return reply.code(400).send({ error: 'Passwort ist falsch' });
    }
    await q('UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_last_code = NULL, totp_last_at = NULL WHERE id = $1', [u.id]);
    await q('DELETE FROM recovery_codes WHERE user_id = $1', [u.id]);
    return { ok: true };
  });

  app.post('/api/me/totp/begin', { preHandler: requireBrowser }, async (req) => {
    const household = await getSetting('household', { name: 'Zuhause' });
    const t = await newTotp(req.auth.user.email, household.name);
    await q('UPDATE users SET totp_pending_enc = $2 WHERE id = $1', [req.auth.user.id, encrypt(t.secret)]);
    return t;
  });

  app.post('/api/me/totp/confirm', { preHandler: requireBrowser }, async (req, reply) => {
    const u = await one('SELECT totp_pending_enc FROM users WHERE id = $1', [req.auth.user.id]);
    const secret = decrypt(u?.totp_pending_enc);
    if (!secret || !checkTotp(String(req.body?.code || ''), secret)) {
      return reply.code(400).send({ error: 'Code stimmt nicht' });
    }
    await q(
      `UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL,
              totp_last_code = $2, totp_last_at = now() WHERE id = $1`,
      [req.auth.user.id, String(req.body.code)],
    );
    return { ok: true };
  });

  app.get('/api/me/sessions', { preHandler: requireBrowser }, async (req) => {
    const r = await q(
      `SELECT id, ip, user_agent, created_at, last_seen, remember FROM sessions
        WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen DESC`,
      [req.auth.user.id],
    );
    return r.rows.map((s) => ({
      id: s.id.slice(0, 16), ip: s.ip, userAgent: s.user_agent, createdAt: s.created_at,
      lastSeen: s.last_seen, remember: s.remember, current: s.id === req.auth.sessionId,
    }));
  });

  app.delete('/api/me/sessions/:id', { preHandler: requireBrowser }, async (req) => {
    await q(`DELETE FROM sessions WHERE user_id = $1 AND left(id, 16) = $2 AND id <> $3`,
      [req.auth.user.id, String(req.params.id), req.auth.sessionId]);
    return { ok: true };
  });
}
