import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { seal, blind } from '../crypto.js';
import { vapidKeys, sendToUsers, DEFAULT_PREFS } from '../push.js';

// Nur echte Push-Dienste der Browser-Hersteller (verhindert, dass der Server beliebige Adressen aufruft)
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com|mozaws\.net)$/i;

const subSchema = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(1000),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  }),
  device: z.string().max(120).optional().default(''),
});

const prefsSchema = z.object({
  chores: z.boolean(), shopping: z.boolean(), events: z.boolean(), budget: z.boolean(),
  eventLead: z.coerce.number().int().min(0).max(1440),
  digestHour: z.coerce.number().int().min(0).max(23),
});

export default async function pushRoutes(app) {
  app.addHook('preHandler', async (req, reply) => {
    if (req.url.startsWith('/api/push')) return requireUser(req, reply);
  });

  app.get('/api/push', async (req) => {
    const k = await vapidKeys();
    const u = await one('SELECT notify FROM users WHERE id = $1', [req.auth.user.id]);
    const devices = (await q('SELECT id, device, created_at, last_used FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at', [req.auth.user.id])).rows;
    return {
      publicKey: k.publicKey,
      prefs: { ...DEFAULT_PREFS, ...(u?.notify || {}) },
      devices: devices.map((d) => ({ id: d.id, device: d.device, createdAt: d.created_at, lastUsed: d.last_used })),
    };
  });

  app.post('/api/push/subscribe', async (req, reply) => {
    const p = subSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültiges Abo' });
    const url = new URL(p.data.subscription.endpoint);
    if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname)) return reply.code(400).send({ error: 'Unbekannter Push-Dienst' });
    const row = await one(
      `INSERT INTO push_subscriptions (user_id, endpoint_hash, subscription, device) VALUES ($1, $2, $3, $4)
       ON CONFLICT (endpoint_hash) DO UPDATE SET user_id = EXCLUDED.user_id, subscription = EXCLUDED.subscription, device = EXCLUDED.device
       RETURNING id`,
      [req.auth.user.id, blind(p.data.subscription.endpoint), seal(p.data.subscription), seal(p.data.device)],
    );
    return { ok: true, id: row.id };
  });

  app.post('/api/push/unsubscribe', async (req) => {
    const endpoint = String(req.body?.endpoint || '');
    if (endpoint) await q('DELETE FROM push_subscriptions WHERE endpoint_hash = $1 AND user_id = $2', [blind(endpoint), req.auth.user.id]);
    return { ok: true };
  });

  app.delete('/api/push/devices/:id', async (req) => {
    await q('DELETE FROM push_subscriptions WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
    return { ok: true };
  });

  app.put('/api/push/prefs', async (req, reply) => {
    const p = prefsSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
    await q('UPDATE users SET notify = $2 WHERE id = $1', [req.auth.user.id, JSON.stringify(p.data)]);
    return { ok: true };
  });

  app.post('/api/push/test', async (req, reply) => {
    const n = await sendToUsers([req.auth.user.id], null, { title: 'Benachrichtigungen funktionieren', body: 'So sehen Hinweise von casa.do aus.', url: '/einstellungen', tag: 'test' });
    if (!n) return reply.code(400).send({ error: 'Kein Gerät erreicht. Bitte Benachrichtigungen auf diesem Gerät erst aktivieren.' });
    return { ok: true, sent: n };
  });
}
