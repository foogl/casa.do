import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { migrate } from './migrate.js';
import { loadSession, cleanup, clientIp } from './auth.js';
import setupRoutes, { ensureSetupToken, needsSetup } from './routes/setup.js';
import authRoutes from './routes/auth.js';
import systemRoutes from './routes/systems.js';
import userRoutes from './routes/users.js';
import settingsRoutes from './routes/settings.js';
import liveRoutes from './live.js';
import choreRoutes from './routes/chores.js';
import shoppingRoutes from './routes/shopping.js';
import calendarRoutes from './routes/calendar.js';
import integrationRoutes from './routes/integrations.js';
import recipeRoutes from './routes/recipes.js';
import mealRoutes from './routes/meals.js';
import budgetRoutes from './routes/budget.js';
import assistantRoutes from './routes/assistant.js';
import pushRoutes from './routes/push.js';
import sysRoutes from './routes/system.js';
import dashboardRoutes from './routes/dashboard.js';
import mcpRoutes from './routes/mcp.js';
import alexaRoutes from './routes/alexa.js';
import todoRoutes from './routes/todos.js';
import appRoutes from './routes/app.js';
import { syncAllTodoLists } from './integrations/google-tasks-sync.js';
import { VERSION } from './version.js';
import { reminderTick, cleanupPushLog, vapidKeys } from './push.js';
import { syncAll, syncTwoWay } from './calendar-sync.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.WEB_DIST || path.join(here, '..', '..', 'web', 'dist');

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL || 'info' },
  // Datensparsam: keine Protokollierung einzelner Aufrufe (enthielten IP-Adressen und geheime Links)
  disableRequestLogging: true,
  bodyLimit: 2 * 1024 * 1024,
  trustProxy: false, // Client-IP kommt ausschließlich über clientIp() / X-Real-IP vom Proxy
});

await app.register(cookie);

app.decorateRequest('auth', null);

// Schutz gegen Überlastung: höchstens RATE_LIMIT API-Aufrufe pro Minute und IP (Anmeldung hat zusätzlich eine eigene Sperre).
// /api/auth/verify ist ausgenommen: Den ruft der Proxy für jede Datei der dahinterliegenden Dienste auf.
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 600);
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60_000).unref();
function limited(req) {
  if (!RATE_LIMIT || req.url.startsWith('/api/auth/verify')) return false;
  if (!req.url.startsWith('/api/') && !req.url.startsWith('/mcp') && !req.url.startsWith('/alexa')) return false;
  const ip = clientIp(req); const now = Date.now();
  let h = hits.get(ip);
  if (!h || h.reset < now) { h = { n: 0, reset: now + 60_000 }; hits.set(ip, h); }
  return ++h.n > RATE_LIMIT;
}

// Sicherheits-Header: keine Einbettung in fremde Seiten, kein MIME-Raten, keine Plugins, sparsamer Referrer
app.addHook('onSend', async (req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  reply.header('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  reply.header('Content-Security-Policy', "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  return payload;
});

app.addHook('onRequest', async (req, reply) => {
  if (limited(req)) return reply.code(429).header('Retry-After', '60').send({ error: 'Zu viele Anfragen. Bitte kurz warten.' });
  // Schutz gegen CSRF: verändernde API-Aufrufe nur mit eigenem Header (Browser schicken den nicht site-übergreifend)
  if (req.url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    // Zugangsschlüssel kommen nie automatisch vom Browser mit – dort ist kein CSRF-Schutz nötig
    const bearer = String(req.headers.authorization || '').startsWith('Bearer ');
    if (!bearer && req.headers['x-requested-with'] !== 'homeapp') return reply.code(403).send({ error: 'Ungültige Anfrage' });
  }
  if (req.url.startsWith('/api/') || req.url === '/mcp' || req.url.startsWith('/mcp?')) {
    req.auth = await loadSession(req);
    reply.header('Cache-Control', 'no-store');
  }
});

app.setErrorHandler((err, req, reply) => {
  if (err.code === '22P02') return reply.code(400).send({ error: 'Ungültige ID' });
  if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: err.message });
  req.log.error(err);
  reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: 'Interner Fehler' });
});

// Öffentlich, auch für die Handy-App beim Verbinden (prüft, ob unter der Adresse Casadu läuft)
app.get('/api/health', async (req, reply) => { reply.header('Access-Control-Allow-Origin', '*'); return { ok: true, app: 'casadu', version: VERSION }; });
await app.register(setupRoutes);
await app.register(authRoutes);
await app.register(systemRoutes);
await app.register(userRoutes);
await app.register(settingsRoutes);
await app.register(liveRoutes);
await app.register(choreRoutes);
await app.register(shoppingRoutes);
await app.register(calendarRoutes);
await app.register(integrationRoutes);
await app.register(recipeRoutes);
await app.register(mealRoutes);
await app.register(budgetRoutes);
await app.register(assistantRoutes);
await app.register(pushRoutes);
await app.register(sysRoutes);
await app.register(dashboardRoutes);
await app.register(mcpRoutes);
await app.register(alexaRoutes);
await app.register(todoRoutes);
await app.register(appRoutes);

app.all('/api/*', async (req, reply) => reply.code(404).send({ error: 'Nicht gefunden' }));

// ---- Weboberfläche (PWA) ----
if (fs.existsSync(WEB_DIST)) {
  await app.register(fastifyStatic, {
    root: WEB_DIST,
    wildcard: false,
    setHeaders(res, filePath) {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.method !== 'GET') return reply.code(404).send({ error: 'Nicht gefunden' });
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile('index.html');
  });
} else {
  app.log.warn(`Weboberfläche nicht gefunden: ${WEB_DIST}`);
}

app.addHook('onSend', async (req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!req.url.startsWith('/api/auth/verify')) reply.header('X-Frame-Options', 'DENY');
  return payload;
});

await migrate(app.log);
await ensureSetupToken(app.log);
await vapidKeys();
// NO_BACKGROUND_JOBS=1: Testinstanz ohne Kalender-Abgleich, Erinnerungen und Aufräumen
if (process.env.NO_BACKGROUND_JOBS !== '1') {
  setInterval(() => cleanup().catch((e) => app.log.error(e)), 3600_000).unref();
  // Handy-Kalender alle 15 Minuten abgleichen
  const calSync = () => syncAll(app.log).catch((e) => app.log.error(e));
  setTimeout(calSync, 20_000).unref();
  setInterval(calSync, 15 * 60_000).unref();
  // Google-Kalender (Abgleich und Nur-anzeigen) zusätzlich alle 5 Minuten
  setInterval(() => syncTwoWay(app.log).catch((e) => app.log.error(e)), 5 * 60_000).unref();
  // Google Tasks alle 5 Minuten
  setTimeout(() => syncAllTodoLists(app.log).catch((e) => app.log.error(e)), 30_000).unref();
  setInterval(() => syncAllTodoLists(app.log).catch((e) => app.log.error(e)), 5 * 60_000).unref();
  // Erinnerungen & Tagesüberblick per Push
  setInterval(() => reminderTick().catch((e) => app.log.error(e)), 60_000).unref();
  setInterval(() => cleanupPushLog().catch(() => {}), 24 * 3600_000).unref();
}

const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: process.env.HOST || '0.0.0.0' });
app.log.info(`casa.do ${VERSION} läuft auf Port ${port}${(await needsSetup()) ? ' (Einrichtung ausstehend)' : ''}`);
