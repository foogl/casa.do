import { z } from 'zod';
import { Agent, request } from 'undici';
import { q, one } from '../db.js';
import { requireUser, requireAdmin, fromTrustedProxy } from '../auth.js';
import { seal, blind } from '../crypto.js';
import { getDomain, portalUrl } from '../settings.js';
import { esc } from '../mail.js';

const RESERVED = new Set(['www', 'auth', 'api', 'mail']);

export const systemSchema = z.object({
  name: z.string().min(1).max(60),
  description: z.string().max(120).optional().default(''),
  icon: z.string().max(300).optional().default(''),
  subdomain: z.string().regex(/^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/i, 'Subdomain: nur Buchstaben, Zahlen und Bindestrich'),
  targetUrl: z.string().url('Ziel muss eine URL sein, z. B. https://192.168.1.10'),
  tlsInsecure: z.boolean().optional().default(true),
  access: z.enum(['public', 'members', 'admins']).optional().default('members'),
  showTile: z.boolean().optional().default(true),
});

export function normalizeSystem(s) {
  const u = new URL(s.targetUrl);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Nur http oder https');
  return {
    name: s.name.trim(),
    description: (s.description || '').trim(),
    icon: (s.icon || '').trim(),
    subdomain: s.subdomain.toLowerCase(),
    target_url: `${u.protocol}//${u.host}`,
    tls_insecure: s.tlsInsecure ?? true,
    access: s.access || 'members',
    show_tile: s.showTile ?? true,
  };
}

/** Parameter $1..$9 für INSERT/UPDATE: Inhalte verschlüsselt, Subdomain zusätzlich als blinder Index */
export const systemParams = (n) => [seal(n.name), seal(n.description), seal(n.icon), seal(n.subdomain), seal(n.target_url), n.tls_insecure, n.access, n.show_tile, blind(n.subdomain)];

const toApi = (r) => ({
  id: r.id, name: r.name, description: r.description, icon: r.icon, subdomain: r.subdomain,
  targetUrl: r.target_url, tlsInsecure: r.tls_insecure, access: r.access, showTile: r.show_tile, sort: r.sort,
});

const insecureAgent = new Agent({ connect: { rejectUnauthorized: false, timeout: 4000 } });
const statusCache = { at: 0, data: {} };

async function probe(url) {
  try {
    const r = await request(url, { method: 'GET', dispatcher: insecureAgent, headersTimeout: 4000, bodyTimeout: 4000, maxRedirections: 0 });
    r.body.resume();
    return { up: true, code: r.statusCode };
  } catch {
    return { up: false };
  }
}

function errorPage(title, text) {
  return `<!doctype html><html lang="de"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1020;color:#e2e8f0;font-family:system-ui,sans-serif">
<div style="text-align:center;padding:24px"><h1 style="font-size:22px">${esc(title)}</h1><p style="color:#94a3b8">${esc(text)}</p></div></body></html>`;
}

export default async function systemRoutes(app) {
  // ---- Forward-Auth für Caddy: entscheidet über Zugriff UND Ziel ----
  app.get('/api/auth/verify', async (req, reply) => {
    if (!fromTrustedProxy(req)) return reply.code(403).send('forbidden');
    const domain = await getDomain();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase().split(':')[0];
    if (!domain || !host.endsWith(`.${domain.base}`)) return reply.code(404).type('text/html').send(errorPage('Unbekannte Adresse', host));
    const sub = host.slice(0, -(domain.base.length + 1));
    const sys = await one('SELECT * FROM systems WHERE subdomain_hash = $1', [blind(sub)]);
    if (!sys) return reply.code(404).type('text/html').send(errorPage('Nicht gefunden', `${host} ist nicht eingerichtet.`));

    if (sys.access !== 'public') {
      // Zugangsschlüssel (MCP/API) gelten nur für die Haushalts-Funktionen, nie für geschützte Systeme
      if (req.auth?.viaToken) req.auth = null;
      if (!req.auth) {
        const uri = String(req.headers['x-forwarded-uri'] || '/');
        const rd = `https://${host}${uri.startsWith('/') ? uri : '/'}`;
        return reply.redirect(`${await portalUrl()}/login?rd=${encodeURIComponent(rd)}`, 302);
      }
      if (sys.access === 'admins' && req.auth.user.role !== 'admin') {
        return reply.code(403).type('text/html').send(errorPage('Kein Zugriff', `${sys.name} ist nur für Admins freigegeben.`));
      }
    }
    const u = new URL(sys.target_url);
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    reply.header('X-Upstream-Host', `${u.hostname}:${port}`);
    reply.header('X-Upstream-Scheme', u.protocol === 'https:' ? (sys.tls_insecure ? 'https-insecure' : 'https') : 'http');
    if (req.auth) {
      reply.header('Remote-User', req.auth.user.email);
      reply.header('Remote-Name', encodeURIComponent(req.auth.user.name));
      reply.header('Remote-Groups', req.auth.user.role === 'admin' ? 'admins' : 'members');
    }
    return reply.code(200).send('ok');
  });

  app.get('/api/systems', { preHandler: requireUser }, async (req) => {
    const isAdmin = req.auth.user.role === 'admin';
    const r = await q('SELECT * FROM systems ORDER BY sort, created_at');
    const d = await getDomain();
    return r.rows
      .filter((s) => isAdmin || s.access !== 'admins')
      .map((s) => ({ ...toApi(s), url: d ? `https://${s.subdomain}.${d.base}` : null, ...(isAdmin ? {} : { targetUrl: undefined }) }));
  });

  app.get('/api/systems/status', { preHandler: requireUser }, async () => {
    if (Date.now() - statusCache.at < 30_000) return statusCache.data;
    const r = await q('SELECT id, target_url FROM systems');
    const results = await Promise.all(r.rows.map(async (s) => [s.id, await probe(s.target_url)]));
    statusCache.data = Object.fromEntries(results);
    statusCache.at = Date.now();
    return statusCache.data;
  });

  app.post('/api/systems', { preHandler: requireAdmin }, async (req, reply) => {
    const p = systemSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const n = normalizeSystem(p.data);
    const d = await getDomain();
    if (RESERVED.has(n.subdomain) || n.subdomain === d?.portal) return reply.code(400).send({ error: 'Diese Subdomain ist reserviert' });
    try {
      const max = await one('SELECT COALESCE(max(sort), 0) + 1 AS s FROM systems');
      const row = await one(
        `INSERT INTO systems (name, description, icon, subdomain, target_url, tls_insecure, access, show_tile, subdomain_hash, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [...systemParams(n), max.s],
      );
      statusCache.at = 0;
      return toApi(row);
    } catch (e) {
      if (e.code === '23505') return reply.code(409).send({ error: 'Diese Subdomain ist schon vergeben' });
      throw e;
    }
  });

  app.put('/api/systems/:id', { preHandler: requireAdmin }, async (req, reply) => {
    const p = systemSchema.safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const n = normalizeSystem(p.data);
    const d = await getDomain();
    if (RESERVED.has(n.subdomain) || n.subdomain === d?.portal) return reply.code(400).send({ error: 'Diese Subdomain ist reserviert' });
    try {
      const row = await one(
        `UPDATE systems SET name=$2, description=$3, icon=$4, subdomain=$5, target_url=$6, tls_insecure=$7, access=$8, show_tile=$9, subdomain_hash=$10
          WHERE id = $1 RETURNING *`,
        [req.params.id, ...systemParams(n)],
      );
      if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
      statusCache.at = 0;
      return toApi(row);
    } catch (e) {
      if (e.code === '23505') return reply.code(409).send({ error: 'Diese Subdomain ist schon vergeben' });
      throw e;
    }
  });

  app.post('/api/systems/order', { preHandler: requireAdmin }, async (req) => {
    const ids = z.array(z.string().uuid()).parse(req.body?.ids || []);
    for (let i = 0; i < ids.length; i++) await q('UPDATE systems SET sort = $2 WHERE id = $1', [ids[i], i]);
    return { ok: true };
  });

  app.delete('/api/systems/:id', { preHandler: requireAdmin }, async (req) => {
    await q('DELETE FROM systems WHERE id = $1', [req.params.id]);
    statusCache.at = 0;
    return { ok: true };
  });
}
