import { z } from 'zod';
import { q, one, tx } from '../db.js';
import { encrypt, seal, blind, hashPassword, newTotp, checkTotp, passwordProblem, randomToken, sha256 } from '../crypto.js';
import { requireAdmin, requireUser, photoUrl, createSession, clientIp, tooManyAttempts, recordAttempt } from '../auth.js';
import { getSetting, portalUrl } from '../settings.js';
import { sendMail, smtpConfigured, mailLayout, mailButton, esc } from '../mail.js';

const COLORS = ['#6366f1', '#ec4899', '#14b8a6', '#f59e0b', '#22c55e', '#0ea5e9', '#ef4444', '#a855f7'];

async function findInvite(token) {
  if (!token || token.length > 100) return null;
  return one(
    `SELECT * FROM invites WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()`,
    [sha256(token)],
  );
}

async function createInvite({ email, role, userId = null, invitedBy, inviterName, reset = false }) {
  const token = randomToken(32);
  await q('DELETE FROM invites WHERE email_hash = $1 AND accepted_at IS NULL', [blind(email)]);
  await q(
    `INSERT INTO invites (token_hash, email, email_hash, role, user_id, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + interval '7 days')`,
    [sha256(token), seal(email), blind(email), role, userId, invitedBy],
  );
  const link = `${await portalUrl()}/invite/${token}`;
  let mailed = false;
  let mailError = null;
  if (await smtpConfigured()) {
    const household = await getSetting('household', { name: 'Zuhause' });
    const title = reset ? 'Zugang neu einrichten' : `Einladung zu „${esc(household.name)}“`;
    const intro = reset
      ? '<p>Für dein Konto wurde ein neuer Zugang angelegt. Lege über den Link ein neues Passwort fest. Die 2FA ist danach ausgeschaltet und kann in den Einstellungen neu eingerichtet werden.</p>'
      : `<p>${esc(inviterName)} lädt dich in den gemeinsamen Haushalt <b>${esc(household.name)}</b> ein: Aufgaben, Einkaufsliste, Kalender, Rezepte und mehr.</p>`;
    try {
      await sendMail({
        to: email,
        subject: reset ? 'Zugang neu einrichten' : `Einladung: ${household.name}`,
        html: mailLayout(title, `${intro}${mailButton(link, reset ? 'Zugang einrichten' : 'Einladung annehmen')}<p style="font-size:12px;color:#94a3b8">Der Link ist 7 Tage gültig.</p>`),
        text: `${reset ? 'Zugang neu einrichten' : 'Einladung'}: ${link}`,
      });
      mailed = true;
    } catch (e) {
      mailError = e.message;
    }
  }
  return { link, mailed, mailError };
}

export default async function userRoutes(app) {
  app.get('/api/users', { preHandler: requireAdmin }, async () => {
    const r = await q(
      `SELECT u.id, u.email, u.display_name, u.role, u.color, u.disabled, u.created_at, u.avatar_v,
              (SELECT max(last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen
         FROM users u ORDER BY u.created_at`,
    );
    return r.rows.map((u) => ({
      id: u.id, email: u.email, name: u.display_name, role: u.role, color: u.color, photo: photoUrl(u),
      disabled: u.disabled, createdAt: u.created_at, lastSeen: u.last_seen,
    }));
  });

  // Mitglieder für alle sichtbar (für Aufgaben-Zuweisung etc.)
  app.get('/api/members', async (req, reply) => {
    if (!req.auth) return reply.code(401).send({ error: 'Nicht angemeldet' });
    const r = await q(`SELECT id, display_name, color, role, avatar_v FROM users WHERE NOT disabled ORDER BY created_at`);
    return r.rows.map((u) => ({ id: u.id, name: u.display_name, color: u.color, role: u.role, photo: photoUrl(u) }));
  });

  // ---- Profilfotos (verschlüsselt in der Datenbank) ----
  app.get('/api/avatar/:id', { preHandler: requireUser }, async (req, reply) => {
    const u = await one('SELECT avatar FROM users WHERE id = $1', [req.params.id]);
    if (!u?.avatar) return reply.code(404).send({ error: 'Kein Foto' });
    reply.header('Cache-Control', 'private, max-age=31536000, immutable');
    return reply.type('image/jpeg').send(Buffer.from(u.avatar, 'base64'));
  });

  app.put('/api/users/:id/avatar', { preHandler: requireUser, bodyLimit: 1024 * 1024 }, async (req, reply) => {
    if (req.params.id !== req.auth.user.id && req.auth.user.role !== 'admin') return reply.code(403).send({ error: 'Nur eigenes Foto oder als Admin' });
    const data = String(req.body?.image || '');
    const buf = Buffer.from(data, 'base64');
    if (buf.length < 100 || buf.length > 600 * 1024 || buf[0] !== 0xff || buf[1] !== 0xd8) return reply.code(400).send({ error: 'Bitte ein Foto (JPEG, max. 600 KB)' });
    const v = Date.now();
    const r = await one('UPDATE users SET avatar = $2, avatar_v = $3 WHERE id = $1 RETURNING id, avatar_v', [req.params.id, seal(buf.toString('base64')), v]);
    if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
    return { photo: photoUrl(r) };
  });

  app.delete('/api/users/:id/avatar', { preHandler: requireUser }, async (req, reply) => {
    if (req.params.id !== req.auth.user.id && req.auth.user.role !== 'admin') return reply.code(403).send({ error: 'Nicht erlaubt' });
    await q('UPDATE users SET avatar = NULL, avatar_v = NULL WHERE id = $1', [req.params.id]);
    return { photo: null };
  });

  app.patch('/api/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const p = z.object({ role: z.enum(['admin', 'member']).optional(), disabled: z.boolean().optional() }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    if (req.params.id === req.auth.user.id) return reply.code(400).send({ error: 'Eigenes Konto hier nicht änderbar' });
    const u = await one(
      `UPDATE users SET role = COALESCE($2, role), disabled = COALESCE($3, disabled) WHERE id = $1 RETURNING id, disabled`,
      [req.params.id, p.data.role ?? null, p.data.disabled ?? null],
    );
    if (!u) return reply.code(404).send({ error: 'Nicht gefunden' });
    if (u.disabled) await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    return { ok: true };
  });

  app.delete('/api/users/:id', { preHandler: requireAdmin }, async (req, reply) => {
    if (req.params.id === req.auth.user.id) return reply.code(400).send({ error: 'Du kannst dich nicht selbst löschen' });
    await q('DELETE FROM users WHERE id = $1', [req.params.id]);
    return { ok: true };
  });

  // Admin setzt Passwort + TOTP eines Mitglieds zurück -> Link zum Neu-Einrichten
  app.post('/api/users/:id/reset', { preHandler: requireAdmin }, async (req, reply) => {
    const u = await one('SELECT id, email, role FROM users WHERE id = $1', [req.params.id]);
    if (!u) return reply.code(404).send({ error: 'Nicht gefunden' });
    await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
    return createInvite({ email: u.email, role: u.role, userId: u.id, invitedBy: req.auth.user.id, inviterName: req.auth.user.name, reset: true });
  });

  // ---- Einladungen ----
  app.get('/api/invites', { preHandler: requireAdmin }, async () => {
    const r = await q(
      `SELECT id, email, role, created_at, expires_at FROM invites
        WHERE accepted_at IS NULL AND expires_at > now() AND user_id IS NULL ORDER BY created_at DESC`,
    );
    return r.rows.map((i) => ({ id: i.id, email: i.email, role: i.role, createdAt: i.created_at, expiresAt: i.expires_at }));
  });

  app.post('/api/invites', { preHandler: requireAdmin }, async (req, reply) => {
    const p = z.object({ email: z.string().email().max(200), role: z.enum(['admin', 'member']).default('member') }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Bitte gültige E-Mail angeben' });
    const exists = await one('SELECT 1 FROM users WHERE email_hash = $1', [blind(p.data.email)]);
    if (exists) return reply.code(409).send({ error: 'Diese E-Mail gehört schon zu einem Mitglied' });
    return createInvite({ email: p.data.email.trim(), role: p.data.role, invitedBy: req.auth.user.id, inviterName: req.auth.user.name });
  });

  app.delete('/api/invites/:id', { preHandler: requireAdmin }, async (req) => {
    await q('DELETE FROM invites WHERE id = $1 AND accepted_at IS NULL', [req.params.id]);
    return { ok: true };
  });

  // ---- öffentlich: Einladung annehmen ----
  app.get('/api/invites/accept/:token', async (req, reply) => {
    const inv = await findInvite(req.params.token);
    if (!inv) return reply.code(404).send({ error: 'Einladung ungültig oder abgelaufen' });
    const household = await getSetting('household', { name: 'Zuhause' });
    let name = '';
    if (inv.user_id) name = (await one('SELECT display_name FROM users WHERE id = $1', [inv.user_id]))?.display_name || '';
    return { email: inv.email, household: household.name, reset: !!inv.user_id, name };
  });

  app.post('/api/invites/accept/:token', async (req, reply) => {
    const ip = clientIp(req);
    if (await tooManyAttempts(ip, null)) return reply.code(429).send({ error: 'Zu viele Versuche. Bitte später erneut.' });
    const inv = await findInvite(req.params.token);
    if (!inv) {
      await recordAttempt(ip, null, false);
      return reply.code(404).send({ error: 'Einladung ungültig oder abgelaufen' });
    }
    const p = z.object({
      name: z.string().min(1).max(60),
      password: z.string(),
      totpSecret: z.string().min(16).max(64).optional(),
      code: z.string().optional(),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Bitte alle Felder ausfüllen' });
    const err = passwordProblem(p.data.password);
    if (err) return reply.code(400).send({ error: err });
    const secret = p.data.totpSecret || null;
    if (secret && !checkTotp(p.data.code || '', secret)) return reply.code(400).send({ error: 'Der Code aus der Authenticator-App stimmt nicht' });
    const hash = await hashPassword(p.data.password);
    const userId = await tx(async (c) => {
      let id = inv.user_id;
      if (id) {
        await c.query(
          `UPDATE users SET display_name = $2, password_hash = $3, totp_secret_enc = $4, totp_pending_enc = NULL,
                  totp_last_code = $5, totp_last_at = CASE WHEN $4::text IS NULL THEN NULL ELSE now() END, disabled = false WHERE id = $1`,
          [id, seal(p.data.name.trim()), hash, secret && encrypt(secret), secret && p.data.code],
        );
        await c.query('DELETE FROM recovery_codes WHERE user_id = $1', [id]);
      } else {
        const n = (await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
        id = (await c.query(
          `INSERT INTO users (email, email_hash, display_name, password_hash, role, color, totp_secret_enc, totp_last_code, totp_last_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $7::text IS NULL THEN NULL ELSE now() END) RETURNING id`,
          [seal(inv.email), blind(inv.email), seal(p.data.name.trim()), hash, inv.role, COLORS[n % COLORS.length], secret && encrypt(secret), secret && p.data.code],
        )).rows[0].id;
      }
      await c.query('UPDATE invites SET accepted_at = now() WHERE id = $1', [inv.id]);
      return id;
    });
    await createSession(req, reply, userId, true);
    return { ok: true };
  });
}
