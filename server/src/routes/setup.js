import fs from 'node:fs';
import { z } from 'zod';
import { one, tx } from '../db.js';
import { encrypt, seal, blind, hashPassword, newTotp, checkTotp, passwordProblem, randomToken, safeEqual } from '../crypto.js';
import { setSetting, getSetting } from '../settings.js';
import { createSession, clientIp, tooManyAttempts, recordAttempt } from '../auth.js';
import { sendMail, mailLayout } from '../mail.js';
import { systemSchema, normalizeSystem, systemParams } from './systems.js';

const TOKEN_FILE = process.env.SETUP_TOKEN_FILE || '/etc/homeapp/setup-token';

export async function needsSetup() {
  const done = await getSetting('setup_complete', false);
  if (done) return false;
  const r = await one('SELECT count(*)::int AS n FROM users');
  return r.n === 0;
}

/** Beim Start: Einrichtungs-Code erzeugen, solange die App nicht eingerichtet ist. */
export async function ensureSetupToken(log) {
  if (!(await needsSetup())) {
    if (fs.existsSync(TOKEN_FILE)) fs.rmSync(TOKEN_FILE);
    return;
  }
  if (!fs.existsSync(TOKEN_FILE)) {
    fs.writeFileSync(TOKEN_FILE, randomToken(9).replace(/[-_]/g, 'x') + '\n', { mode: 0o600 });
  }
  log.warn(`Einrichtung ausstehend. Einrichtungs-Code steht in ${TOKEN_FILE}`);
}

function tokenOk(t) {
  try {
    const real = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    return real.length > 0 && safeEqual(String(t || '').trim(), real);
  } catch {
    return false;
  }
}

const smtpSchema = z.object({
  host: z.string().min(1).max(200),
  port: z.coerce.number().int().min(1).max(65535),
  user: z.string().max(200).optional().default(''),
  pass: z.string().max(500).optional().default(''),
  from: z.string().min(3).max(200),
});

export const aiSchema = z.object({
  provider: z.enum(['anthropic', 'openai', 'google', 'mistral', 'ollama', 'openai-compatible', 'none']),
  model: z.string().max(200).optional().default(''),
  apiKey: z.string().max(500).optional().default(''),
  baseUrl: z.string().max(500).optional().default(''),
});

const completeSchema = z.object({
  token: z.string(),
  household: z.object({ name: z.string().min(1).max(80) }),
  domain: z.object({
    base: z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, 'Ungültige Domain'),
    portal: z.string().regex(/^[a-z0-9-]+$/i).default('portal'),
  }),
  admin: z.object({
    name: z.string().min(1).max(60),
    email: z.string().email().max(200),
    password: z.string(),
  }),
  totp: z.object({ secret: z.string().min(16).max(64), code: z.string() }).nullable().optional(),
  smtp: smtpSchema.nullable().optional(),
  ai: aiSchema.nullable().optional(),
  systems: z.array(systemSchema).max(50).optional().default([]),
});

export default async function setupRoutes(app) {
  app.get('/api/setup/status', async () => ({ needsSetup: await needsSetup() }));

  // Schritt 1: Code prüfen (mit Sperre gegen Durchprobieren)
  app.post('/api/setup/start', async (req, reply) => {
    if (!(await needsSetup())) return reply.code(409).send({ error: 'Bereits eingerichtet' });
    const ip = clientIp(req);
    if (await tooManyAttempts(ip, 'setup')) return reply.code(429).send({ error: 'Zu viele Versuche. Bitte 15 Minuten warten.' });
    const ok = tokenOk(req.body?.token);
    await recordAttempt(ip, 'setup', ok);
    if (!ok) return reply.code(403).send({ error: 'Einrichtungs-Code ist falsch' });
    return { ok: true };
  });

  app.post('/api/setup/smtp-test', async (req, reply) => {
    if (!(await needsSetup()) || !tokenOk(req.body?.token)) return reply.code(403).send({ error: 'Nicht erlaubt' });
    const s = smtpSchema.safeParse(req.body?.smtp);
    const to = z.string().email().safeParse(req.body?.to);
    if (!s.success || !to.success) return reply.code(400).send({ error: 'Angaben unvollständig' });
    try {
      await sendMail(
        { to: to.data, subject: 'Testmail von casa.do', html: mailLayout('Mail-Versand funktioniert ✓', '<p>Diese Testmail kommt aus dem Einrichtungs-Assistenten.</p>') },
        s.data,
      );
      return { ok: true };
    } catch (e) {
      return reply.code(400).send({ error: `Versand fehlgeschlagen: ${e.message}` });
    }
  });

  app.post('/api/setup/complete', async (req, reply) => {
    if (!(await needsSetup())) return reply.code(409).send({ error: 'Bereits eingerichtet' });
    const parsed = completeSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message || 'Ungültige Angaben' });
    const d = parsed.data;
    if (!tokenOk(d.token)) return reply.code(403).send({ error: 'Einrichtungs-Code ist falsch' });
    const pwErr = passwordProblem(d.admin.password);
    if (pwErr) return reply.code(400).send({ error: pwErr });
    if (d.totp && !checkTotp(d.totp.code, d.totp.secret)) return reply.code(400).send({ error: 'Der Code aus der Authenticator-App stimmt nicht. Bitte neuen Code eingeben.' });

    const hash = await hashPassword(d.admin.password);
    const user = await tx(async (c) => {
      const u = (await c.query(
        `INSERT INTO users (email, email_hash, display_name, password_hash, role, totp_secret_enc, totp_last_code, totp_last_at)
         VALUES ($1, $2, $3, $4, 'admin', $5, $6, CASE WHEN $5::text IS NULL THEN NULL ELSE now() END) RETURNING id`,
        [seal(d.admin.email.trim()), blind(d.admin.email), seal(d.admin.name.trim()), hash, d.totp ? encrypt(d.totp.secret) : null, d.totp?.code ?? null],
      )).rows[0];
      await setSetting('household', { name: d.household.name.trim() }, c);
      await setSetting('domain', { base: d.domain.base.toLowerCase(), portal: d.domain.portal.toLowerCase() }, c);
      if (d.smtp) {
        const { pass, ...rest } = d.smtp;
        await setSetting('smtp', { ...rest, pass_enc: encrypt(pass) }, c);
      }
      if (d.ai && d.ai.provider !== 'none') {
        const { apiKey, ...rest } = d.ai;
        await setSetting('ai', { ...rest, apiKey_enc: encrypt(apiKey) }, c);
      }
      let sort = 0;
      for (const s of d.systems) {
        const n = normalizeSystem(s);
        await c.query(
          `INSERT INTO systems (name, description, icon, subdomain, target_url, tls_insecure, access, show_tile, subdomain_hash, sort)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
          [...systemParams(n), sort++],
        );
      }
      await setSetting('setup_complete', true, c);
      return u;
    });
    try { fs.rmSync(TOKEN_FILE); } catch { /* egal */ }
    await createSession(req, reply, user.id, true);
    return { ok: true };
  });
}
