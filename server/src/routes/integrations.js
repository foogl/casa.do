// Integrationen: verbundene Dienste (zuerst Google Kalender)
import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser, requireAdmin } from '../auth.js';
import { encrypt, seal, blind } from '../crypto.js';
import { getSetting, setSetting, portalUrl } from '../settings.js';
import { broadcast } from '../live.js';
import { syncSource } from '../calendar-sync.js';
import { authStart, authFinish, listCalendars, listTaskLists, hasTasksScope, redirectUri, revoke } from '../integrations/google.js';
import { syncTodoList } from '../integrations/google-tasks-sync.js';
import { detachSources } from '../integrations/google-calendar-sync.js';

const COLORS = ['#0ea5e9', '#22c55e', '#f59e0b', '#ec4899', '#a855f7', '#14b8a6', '#ef4444', '#64748b'];

export default async function integrationRoutes(app) {
  // ---- Verwaltung: OAuth-Zugangsdaten des Haushalts ----
  app.get('/api/settings/integrations', { preHandler: requireAdmin }, async () => {
    const g = await getSetting('integration_google', null);
    const base = await portalUrl();
    return {
      google: {
        configured: !!(g?.clientId && g?.secret_enc),
        clientId: g?.clientId || '',
        redirectUri: base ? await redirectUri() : '',
        origin: base,
      },
    };
  });

  app.put('/api/settings/integrations/google', { preHandler: requireAdmin }, async (req, reply) => {
    if (req.body?.remove) {
      await setSetting('integration_google', null);
      return { ok: true };
    }
    const p = z.object({
      clientId: z.string().trim().regex(/^[\w.-]+\.apps\.googleusercontent\.com$/, 'Die Client-ID endet auf .apps.googleusercontent.com'),
      clientSecret: z.string().trim().max(200).optional().default(''),
    }).safeParse(req.body);
    if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
    const old = await getSetting('integration_google', null);
    if (!p.data.clientSecret && !old?.secret_enc) return reply.code(400).send({ error: 'Clientschlüssel (Client Secret) fehlt' });
    await setSetting('integration_google', {
      clientId: p.data.clientId,
      secret_enc: p.data.clientSecret ? encrypt(p.data.clientSecret) : old.secret_enc,
    });
    return { ok: true };
  });

  // ---- Rückkehr von Google (Browser-Weiterleitung, daher GET + eigene Prüfung) ----
  app.get('/api/integrations/google/callback', async (req, reply) => {
    const back = (msg, ok = false) => reply.redirect(`/einstellungen?integration=google&${ok ? 'ok=1' : `error=${encodeURIComponent(msg)}`}#integrationen`);
    if (!req.auth?.user) return reply.redirect(`/login?rd=${encodeURIComponent('/einstellungen#integrationen')}`);
    const { code, state, error } = req.query || {};
    if (error) return back(error === 'access_denied' ? 'Zugriff bei Google abgelehnt' : String(error));
    if (!code || !state) return back('Ungültige Antwort von Google');
    try {
      await authFinish(req.auth.user.id, String(state), String(code));
      return back('', true);
    } catch (e) {
      req.log.warn(`Google-Verbindung: ${e.message}`);
      return back(e.message);
    }
  });

  app.register(async (priv) => {
    priv.addHook('preHandler', requireUser);

    priv.get('/api/integrations', async (req) => {
      const g = await getSetting('integration_google', null);
      const accounts = (await q(
        'SELECT id, provider, account, scopes, last_error, created_at FROM integration_accounts WHERE user_id = $1 ORDER BY created_at',
        [req.auth.user.id],
      )).rows;
      const sources = (await q(
        `SELECT id, name, color, url, mode, shared, account_id, last_sync, last_error FROM calendar_sources
          WHERE kind = 'google' AND user_id = $1 ORDER BY created_at`,
        [req.auth.user.id],
      )).rows;
      const taskLists = (await q(
        'SELECT id, name, account_id, remote_id, last_sync, last_error FROM todo_lists WHERE user_id = $1 AND account_id IS NOT NULL ORDER BY created_at',
        [req.auth.user.id],
      )).rows;
      return {
        google: { available: !!(g?.clientId && g?.secret_enc), isAdmin: req.auth.user.role === 'admin' },
        accounts: accounts.map((a) => ({
          id: a.id, provider: a.provider, account: a.account, error: a.last_error, since: a.created_at,
          tasksScope: hasTasksScope(a),
          taskLists: taskLists.filter((l) => l.account_id === a.id).map((l) => ({
            listId: l.id, remoteId: l.remote_id, name: l.name, lastSync: l.last_sync, lastError: l.last_error,
          })),
          calendars: sources.filter((s) => s.account_id === a.id).map((s) => ({
            sourceId: s.id, calendarId: s.url, name: s.name, color: s.color, mode: s.mode, shared: s.shared, lastSync: s.last_sync, lastError: s.last_error,
          })),
        })),
      };
    });

    priv.post('/api/integrations/google/start', async (req, reply) => {
      try {
        return { url: await authStart(req.auth.user.id) };
      } catch (e) {
        return reply.code(400).send({ error: e.message });
      }
    });

    const myAccount = (id, uid) => one('SELECT * FROM integration_accounts WHERE id = $1 AND user_id = $2', [id, uid]);

    priv.get('/api/integrations/:id/calendars', async (req, reply) => {
      const a = await myAccount(req.params.id, req.auth.user.id);
      if (!a) return reply.code(404).send({ error: 'Nicht gefunden' });
      try {
        return await listCalendars(a);
      } catch (e) {
        return reply.code(502).send({ error: e.message });
      }
    });

    // Kalender ein-/ausschalten bzw. Modus ändern: mode 'off' | 'read' | 'sync'
    priv.put('/api/integrations/:id/calendars', async (req, reply) => {
      const a = await myAccount(req.params.id, req.auth.user.id);
      if (!a) return reply.code(404).send({ error: 'Nicht gefunden' });
      const p = z.object({
        calendarId: z.string().min(1).max(300),
        name: z.string().min(1).max(60),
        color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
        mode: z.enum(['off', 'read', 'sync']),
        shared: z.boolean().optional().default(true),
      }).safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const d = p.data;
      const existing = (await q(`SELECT id, url FROM calendar_sources WHERE account_id = $1 AND kind = 'google'`, [a.id])).rows.find((s) => s.url === d.calendarId);
      if (d.mode === 'off') {
        if (existing) { await detachSources([existing.id]); await q('DELETE FROM calendar_sources WHERE id = $1', [existing.id]); }
        broadcast('calendar');
        return { ok: true };
      }
      if (d.mode === 'sync') {
        // Nur ein Zwei-Wege-Kalender pro Konto, sonst landen Termine doppelt
        const others = (await q(`SELECT id, url FROM calendar_sources WHERE account_id = $1 AND mode = 'sync' AND kind = 'google'`, [a.id])).rows.filter((s) => s.url !== d.calendarId);
        if (others.length) return reply.code(400).send({ error: 'Pro Google-Konto kann nur ein Kalender mit casa.do abgeglichen werden. Die anderen lassen sich anzeigen.' });
      }
      let src;
      if (existing) {
        src = await one(
          'UPDATE calendar_sources SET mode = $2, shared = $3, color = COALESCE($4, color), last_error = NULL WHERE id = $1 RETURNING *',
          [existing.id, d.mode, d.shared, d.color ?? null],
        );
        if (d.mode === 'read') await detachSources([src.id]); // importierte Termine weg, Anzeige kommt aus dem Kalender selbst
        else await q('DELETE FROM calendar_cache WHERE source_id = $1', [src.id]);
      } else {
        const used = (await q('SELECT color FROM calendar_sources')).rows.map((r) => r.color);
        src = await one(
          `INSERT INTO calendar_sources (user_id, name, color, kind, url, shared, account_id, mode)
           VALUES ($1,$2,$3,'google',$4,$5,$6,$7) RETURNING *`,
          [req.auth.user.id, seal(d.name), d.color || COLORS.find((c) => !used.includes(c)) || COLORS[0], seal(d.calendarId), d.shared, a.id, d.mode],
        );
      }
      const res = await syncSource(src);
      broadcast('calendar');
      return res;
    });

    // ---- Google Tasks: Listen auswählen, die mit casadu-To-dos abgeglichen werden ----
    priv.get('/api/integrations/:id/tasklists', async (req, reply) => {
      const a = await myAccount(req.params.id, req.auth.user.id);
      if (!a) return reply.code(404).send({ error: 'Nicht gefunden' });
      if (!hasTasksScope(a)) return { needsReconnect: true, lists: [] };
      try {
        return { needsReconnect: false, lists: await listTaskLists(a) };
      } catch (e) {
        return reply.code(502).send({ error: e.message });
      }
    });

    priv.put('/api/integrations/:id/tasklists', async (req, reply) => {
      const a = await myAccount(req.params.id, req.auth.user.id);
      if (!a) return reply.code(404).send({ error: 'Nicht gefunden' });
      const p = z.object({ remoteId: z.string().min(1).max(300), name: z.string().min(1).max(60), enabled: z.boolean() }).safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const key = blind(`gtasks:${p.data.remoteId}`);
      const existing = await one('SELECT id FROM todo_lists WHERE account_id = $1 AND remote_key = $2', [a.id, key]);
      if (!p.data.enabled) {
        // casadu-Kopie entfernen; bei Google bleibt alles erhalten
        if (existing) await q('DELETE FROM todo_lists WHERE id = $1', [existing.id]);
        broadcast('todos', req.auth.user.id);
        return { ok: true };
      }
      if (!hasTasksScope(a)) return reply.code(400).send({ error: 'Bitte das Google-Konto einmal neu verbinden, damit casa.do auf Google Tasks zugreifen darf.' });
      const l = existing || await one(
        'INSERT INTO todo_lists (user_id, name, account_id, remote_id, remote_key) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [req.auth.user.id, seal(p.data.name), a.id, seal(p.data.remoteId), key],
      );
      const res = await syncTodoList(l.id);
      broadcast('todos', req.auth.user.id);
      return res;
    });

    priv.delete('/api/integrations/:id', async (req, reply) => {
      const a = await myAccount(req.params.id, req.auth.user.id);
      if (!a) return reply.code(404).send({ error: 'Nicht gefunden' });
      await revoke(a);
      // importierte Termine aus casa.do entfernen, dann Konto (Quellen + Verknüpfungen fallen mit weg)
      await detachSources((await q('SELECT id FROM calendar_sources WHERE account_id = $1', [a.id])).rows.map((x) => x.id));
      await q('DELETE FROM integration_accounts WHERE id = $1', [a.id]);
      broadcast('calendar');
      return { ok: true };
    });
  });
}
