// Updates & Backups: Die App reicht Anfragen von Admins an den Supervisor weiter
// (der Supervisor selbst ist von außen nicht erreichbar und braucht ein geheimes Token).
import { request } from 'undici';
import { requireAdmin } from '../auth.js';
import { VERSION } from '../version.js';

const URL_ = (process.env.SUPERVISOR_URL || '').replace(/\/+$/, '');
const TOKEN = process.env.SUPERVISOR_TOKEN || '';

async function sv(method, path, { body, raw, stream } = {}) {
  const r = await request(`${URL_}${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(raw ? { 'content-type': 'application/octet-stream' } : {}) },
    body: raw || (body !== undefined ? JSON.stringify(body) : undefined),
    headersTimeout: 30_000,
    bodyTimeout: stream ? 0 : 120_000,
  });
  return r;
}

export default async function systemRoutes(app) {
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 200 * 1024 * 1024 }, (req, body, done) => done(null, body));

  app.get('/api/system', { preHandler: requireAdmin }, async () => {
    if (!URL_ || !TOKEN) return { version: VERSION, supervisor: null };
    try {
      const r = await sv('GET', '/status');
      return { version: VERSION, supervisor: await r.body.json() };
    } catch (e) {
      return { version: VERSION, supervisor: null, error: `Supervisor nicht erreichbar: ${e.message}` };
    }
  });

  app.get('/api/system/backups/:id/download', { preHandler: requireAdmin }, async (req, reply) => {
    const r = await sv('GET', `/backups/${encodeURIComponent(req.params.id)}/download`, { stream: true });
    if (r.statusCode !== 200) return reply.code(r.statusCode).send(await r.body.json().catch(() => ({ error: 'Fehler' })));
    reply.header('Content-Type', 'application/gzip');
    reply.header('Content-Disposition', `attachment; filename="${req.params.id.replace(/[^\w.-]/g, '')}"`);
    return reply.send(r.body);
  });

  app.post('/api/system/backups/upload', { preHandler: requireAdmin, bodyLimit: 200 * 1024 * 1024 }, async (req, reply) => {
    if (!Buffer.isBuffer(req.body)) return reply.code(400).send({ error: 'Bitte Backup-Datei senden' });
    const r = await sv('POST', '/backups/upload', { raw: req.body });
    return reply.code(r.statusCode).send(await r.body.json());
  });

  // alle übrigen Aktionen (Update prüfen/installieren, Backup anlegen/wiederherstellen/löschen, Einstellungen)
  app.route({
    method: ['POST', 'PUT', 'DELETE'],
    url: '/api/system/*',
    preHandler: requireAdmin,
    handler: async (req, reply) => {
      if (!URL_ || !TOKEN) return reply.code(400).send({ error: 'Kein Supervisor vorhanden (Installation ohne Docker)' });
      const path = req.url.replace(/^\/api\/system/, '').split('?')[0];
      const r = await sv(req.method, path, { body: req.method === 'DELETE' ? undefined : (req.body ?? {}) });
      return reply.code(r.statusCode).send(await r.body.json().catch(() => ({})));
    },
  });
}
