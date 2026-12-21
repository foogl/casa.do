import { z } from 'zod';
import { q, one } from '../db.js';
import { requireUser } from '../auth.js';
import { encrypt, seal, randomToken, sha256 } from '../crypto.js';
import { broadcast } from '../live.js';
import { syncSource, syncNow } from '../calendar-sync.js';
import { fire, onEventCreated } from '../push.js';
import { portalUrl, getSetting } from '../settings.js';
import { scheduleTwoWaySync, detachSources } from '../integrations/google-calendar-sync.js';

export const CATEGORY_COLORS = { termin: '#0ea5e9', arzt: '#ef4444', schule: '#f59e0b', arbeit: '#6366f1', geburtstag: '#ec4899', handwerker: '#14b8a6', freizeit: '#22c55e' };

/** Farbe für Termine, die in casa.do angelegt wurden (Herkunft „casa.do“) */
export const CASADU_COLOR = '#8b5cf6';

/** Herkunft verknüpfter Termine: aus welchem abgeglichenen Kalender importiert (origin = remote) */
export async function eventOrigins(ids) {
  if (!ids.length) return new Map();
  const r = await q(
    `SELECT l.event_id, s.id, s.name, s.color FROM event_links l JOIN calendar_sources s ON s.id = l.source_id
      WHERE l.event_id = ANY($1::uuid[]) AND l.origin = 'remote'`,
    [ids],
  );
  return new Map(r.rows.map((x) => [x.event_id, { key: x.id, name: x.name, color: x.color }]));
}
const CASADU_CAL = { key: 'casadu', name: 'casa.do', color: CASADU_COLOR };
/** Termin mit Farbe und Kalender seiner Herkunft */
const withOrigin = (api, origin) => {
  const cal = origin || CASADU_CAL;
  return { ...api, color: cal.color, sourceName: origin ? origin.name : '', calendar: cal };
};

export const eventSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(4000).optional().default(''),
  location: z.string().max(300).optional().default(''),
  category: z.string().max(30).optional().default('termin'),
  start: z.string().datetime({ offset: true }),
  end: z.string().datetime({ offset: true }).optional().nullable(),
  allDay: z.boolean().optional().default(false),
  participants: z.array(z.string().uuid()).max(20).optional().default([]),
  // auch in den abgeglichenen Google-Kalender eintragen (neu: Standard ja; beim Ändern ohne Angabe unverändert)
  syncGoogle: z.boolean().optional(),
});

const eventToApi = (e) => ({
  id: e.id, title: e.title, description: e.description, location: e.location, category: e.category,
  start: e.start_at, end: e.end_at, allDay: e.all_day, participants: e.participants, createdBy: e.created_by,
  syncGoogle: e.sync_google !== false,
  color: CATEGORY_COLORS[e.category] || '#0ea5e9', source: 'app',
});

export async function createEvent(d, userId) {
  const start = new Date(d.start);
  const end = d.end ? new Date(d.end) : new Date(start.getTime() + (d.allDay ? 86400000 : 3600000));
  const row = await one(
    `INSERT INTO events (title, description, location, category, start_at, end_at, all_day, participants, created_by, sync_google)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [seal(d.title.trim()), seal(d.description || ''), seal(d.location || ''), d.category || 'termin', start, end < start ? start : end, !!d.allDay, d.participants || [], userId, d.syncGoogle !== false],
  );
  fire(onEventCreated(userId, row));
  scheduleTwoWaySync();
  return eventToApi(row);
}

// ---- ICS-Ausgabe für den Abo-Link ----
const icsEscape = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsUtc = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsDate = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
};
function fold(line) {
  const out = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 73) {
    let cut = 73;
    while (Buffer.byteLength(rest.slice(0, cut)) > 73) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

export default async function calendarRoutes(app) {
  // Öffentlicher, geheimer Abo-Link (für Handy-Kalender)
  app.get('/api/calendar/feed/:token', async (req, reply) => {
    const token = String(req.params.token).replace(/\.ics$/, '');
    if (token.length < 20) return reply.code(404).send('not found');
    const u = await one('SELECT id, display_name FROM users WHERE feed_token = $1 AND NOT disabled', [sha256(token)]);
    if (!u) return reply.code(404).send('not found');
    const household = await getSetting('household', { name: 'Zuhause' });
    const ev = await q(`SELECT * FROM events WHERE end_at > now() - interval '90 days' ORDER BY start_at LIMIT 2000`);
    const chores = await q(
      `SELECT c.*, u.display_name AS who FROM chores c LEFT JOIN users u ON u.id = c.assignee
        WHERE NOT c.done AND c.due_date IS NOT NULL AND c.assignee = $1`,
      [u.id],
    );
    const base = await portalUrl();
    const host = base.replace(/^https?:\/\//, '') || 'casadu';
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//casa.do//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEscape(household.name)}`, 'X-WR-TIMEZONE:Europe/Berlin', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M',
    ];
    const stamp = icsUtc(new Date());
    for (const e of ev.rows) {
      lines.push('BEGIN:VEVENT', `UID:${e.id}@${host}`, `DTSTAMP:${stamp}`, `LAST-MODIFIED:${icsUtc(e.updated_at)}`);
      if (e.all_day) {
        const endDay = new Date(e.end_at);
        if (icsDate(endDay) === icsDate(e.start_at)) endDay.setDate(endDay.getDate() + 1);
        lines.push(`DTSTART;VALUE=DATE:${icsDate(e.start_at)}`, `DTEND;VALUE=DATE:${icsDate(endDay)}`);
      } else {
        lines.push(`DTSTART:${icsUtc(e.start_at)}`, `DTEND:${icsUtc(e.end_at)}`);
      }
      lines.push(`SUMMARY:${icsEscape(e.title)}`);
      if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
      if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
      lines.push(`CATEGORIES:${icsEscape(e.category)}`, 'END:VEVENT');
    }
    for (const c of chores.rows) {
      const d = new Date(c.due_date);
      const n = new Date(d); n.setDate(n.getDate() + 1);
      lines.push('BEGIN:VEVENT', `UID:chore-${c.id}-${icsDate(d)}@${host}`, `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(d)}`, `DTEND;VALUE=DATE:${icsDate(n)}`,
        `SUMMARY:${icsEscape(`Aufgabe: ${c.title}`)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    reply.header('Content-Type', 'text/calendar; charset=utf-8');
    reply.header('Content-Disposition', 'inline; filename="casa.do.ics"');
    return lines.map(fold).join('\r\n') + '\r\n';
  });

  app.register(async (priv) => {
    priv.addHook('preHandler', requireUser);

    // App/Widget im Vordergrund: Google-Kalender und Google Tasks gleich abgleichen.
    // Wartet höchstens 8 s; neue Daten kommen sonst per Live-Aktualisierung nach.
    priv.post('/api/sync/now', async (req) => {
      if (process.env.NO_BACKGROUND_JOBS === '1') return { skipped: true };
      const run = syncNow(req.log);
      return Promise.race([run, new Promise((r) => setTimeout(() => r({ pending: true }), 8000))]);
    });

    // Alles im Zeitraum: eigene Termine + Handy-Kalender + fällige Aufgaben
    priv.get('/api/calendar', async (req, reply) => {
      const from = new Date(String(req.query.from || ''));
      const to = new Date(String(req.query.to || ''));
      if (Number.isNaN(+from) || Number.isNaN(+to) || to - from > 400 * 86400000) return reply.code(400).send({ error: 'Zeitraum ungültig' });
      const uid = req.auth.user.id;
      const [ev, ext, chores] = await Promise.all([
        q('SELECT * FROM events WHERE start_at < $2 AND end_at > $1 ORDER BY start_at', [from, to]),
        q(
          `SELECT c.*, s.name AS source_name, s.color, s.user_id FROM calendar_cache c JOIN calendar_sources s ON s.id = c.source_id
            WHERE c.start_at < $2 AND c.end_at > $1 AND (s.shared OR s.user_id = $3) ORDER BY c.start_at`,
          [from, to, uid],
        ),
        q(
          `SELECT c.id, c.title, c.emoji, c.due_date, c.assignee, u.color FROM chores c LEFT JOIN users u ON u.id = c.assignee
            WHERE NOT c.done AND c.due_date >= $1::date AND c.due_date < $2::date`,
          [from, to],
        ),
      ]);
      // Termin steht in einem „nur anzeigen“-Kalender UND als casadu-Termin (z. B. gemeinsamer Termin in beiden Kalendern):
      // nur einmal zeigen – als casadu-Termin (bearbeitbar), aber in Farbe und mit Namen des anderen Kalenders
      const key = (e) => `${String(e.title).trim().toLowerCase()}|${+new Date(e.start_at)}|${+new Date(e.end_at)}`;
      const extByKey = new Map(ext.rows.map((e) => [key(e), e]));
      const own = new Set(ev.rows.map(key));
      const extRows = ext.rows.filter((e) => !own.has(key(e)));
      const origins = await eventOrigins(ev.rows.map((e) => e.id));
      return [
        ...ev.rows.map((e) => {
          const x = extByKey.get(key(e));
          const api = withOrigin(eventToApi(e), origins.get(e.id));
          // auch in einem angezeigten Kalender (z. B. gemeinsamer Termin): dessen Farbe, in beiden Filtern sichtbar
          return x ? { ...api, color: x.color, sourceName: x.source_name, alsoIn: x.source_name, calendar: { key: x.source_id, name: x.source_name, color: x.color }, calendars: [api.calendar.key, x.source_id] } : api;
        }),
        ...extRows.map((e) => ({
          id: `${e.source_id}:${e.uid}:${new Date(e.start_at).getTime()}`, title: e.title, location: e.location, description: e.description,
          start: e.start_at, end: e.end_at, allDay: e.all_day, color: e.color, source: 'external', sourceName: e.source_name, ownerId: e.user_id,
          calendar: { key: e.source_id, name: e.source_name, color: e.color },
        })),
        ...chores.rows.map((c) => {
          const d = new Date(c.due_date);
          return { id: `chore:${c.id}`, choreId: c.id, title: c.title, icon: c.emoji, start: d, end: new Date(+d + 86400000), allDay: true, color: c.color || '#6366f1', source: 'chore', assignee: c.assignee, calendar: { key: 'chores', name: 'Aufgaben', color: '#6366f1' } };
        }),
      ];
    });

    priv.get('/api/events', async () => {
      const r = await q(`SELECT * FROM events WHERE end_at > now() - interval '1 day' ORDER BY start_at LIMIT 300`);
      const origins = await eventOrigins(r.rows.map((e) => e.id));
      return r.rows.map((e) => withOrigin(eventToApi(e), origins.get(e.id)));
    });

    priv.post('/api/events', async (req, reply) => {
      const p = eventSchema.safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const e = await createEvent(p.data, req.auth.user.id);
      broadcast('calendar', req.auth.user.id);
      return e;
    });

    priv.put('/api/events/:id', async (req, reply) => {
      const p = eventSchema.safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const d = p.data;
      const start = new Date(d.start);
      const end = d.end ? new Date(d.end) : new Date(+start + (d.allDay ? 86400000 : 3600000));
      const row = await one(
        `UPDATE events SET title=$2, description=$3, location=$4, category=$5, start_at=$6, end_at=$7, all_day=$8, participants=$9,
                sync_google = COALESCE($10, sync_google), updated_at=now()
          WHERE id=$1 RETURNING *`,
        [req.params.id, seal(d.title.trim()), seal(d.description), seal(d.location), d.category, start, end < start ? start : end, d.allDay, d.participants, d.syncGoogle ?? null],
      );
      if (!row) return reply.code(404).send({ error: 'Nicht gefunden' });
      // nicht mehr in Google: Verknüpfung lösen, der nächste Abgleich löscht den Google-Termin (casadu-Termin bleibt)
      if (!row.sync_google) await q('UPDATE event_links SET event_id = NULL WHERE event_id = $1', [row.id]);
      scheduleTwoWaySync(req.log);
      broadcast('calendar', req.auth.user.id);
      return eventToApi(row);
    });

    priv.delete('/api/events/:id', async (req) => {
      await q('DELETE FROM events WHERE id = $1', [req.params.id]);
      scheduleTwoWaySync(req.log);
      broadcast('calendar', req.auth.user.id);
      return { ok: true };
    });

    // ---- Kalender-Quellen (eigene Handy-Kalender) ----
    priv.get('/api/calendar/sources', async (req) => {
      const r = await q(
        `SELECT s.id, s.name, s.color, s.kind, s.mode, s.account_id, s.url, s.username, s.shared, s.last_sync, s.last_error, s.user_id, u.display_name AS owner
           FROM calendar_sources s JOIN users u ON u.id = s.user_id
          WHERE s.user_id = $1 OR s.shared ORDER BY s.created_at`,
        [req.auth.user.id],
      );
      return r.rows.map((s) => ({
        id: s.id, name: s.name, color: s.color, kind: s.kind, mode: s.mode, accountId: s.account_id, shared: s.shared, owner: s.owner, mine: s.user_id === req.auth.user.id,
        url: s.user_id === req.auth.user.id && s.kind !== 'google' ? s.url : undefined, username: s.user_id === req.auth.user.id ? s.username : undefined,
        lastSync: s.last_sync, lastError: s.last_error,
      }));
    });

    const sourceSchema = z.object({
      name: z.string().min(1).max(60),
      color: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#0ea5e9'),
      kind: z.enum(['ics', 'caldav']),
      url: z.string().min(8).max(1000),
      username: z.string().max(200).optional().default(''),
      password: z.string().max(500).optional().default(''),
      shared: z.boolean().optional().default(true),
    });

    priv.post('/api/calendar/sources', async (req, reply) => {
      const p = sourceSchema.safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: p.error.issues[0]?.message });
      const d = p.data;
      const url = d.url.trim().replace(/^webcals?:\/\//i, 'https://');
      const src = await one(
        `INSERT INTO calendar_sources (user_id, name, color, kind, url, username, password_enc, shared)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [req.auth.user.id, seal(d.name), d.color, d.kind, seal(url), seal(d.username), encrypt(d.password), d.shared],
      );
      const res = await syncSource(src);
      if (!res.ok) {
        await q('DELETE FROM calendar_sources WHERE id = $1', [src.id]);
        return reply.code(400).send({ error: `Kalender konnte nicht geladen werden: ${res.error}` });
      }
      broadcast('calendar', req.auth.user.id);
      return { ok: true, count: res.count };
    });

    priv.patch('/api/calendar/sources/:id', async (req, reply) => {
      const p = z.object({ name: z.string().min(1).max(60).optional(), color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), shared: z.boolean().optional() }).safeParse(req.body);
      if (!p.success) return reply.code(400).send({ error: 'Ungültige Angaben' });
      const r = await one(
        `UPDATE calendar_sources SET name = COALESCE($3, name), color = COALESCE($4, color), shared = COALESCE($5, shared)
          WHERE id = $1 AND user_id = $2 RETURNING id`,
        [req.params.id, req.auth.user.id, seal(p.data.name ?? null), p.data.color ?? null, p.data.shared ?? null],
      );
      if (!r) return reply.code(404).send({ error: 'Nicht gefunden' });
      broadcast('calendar');
      return { ok: true };
    });

    priv.post('/api/calendar/sources/:id/sync', async (req, reply) => {
      const src = await one('SELECT * FROM calendar_sources WHERE id = $1 AND (user_id = $2 OR shared)', [req.params.id, req.auth.user.id]);
      if (!src) return reply.code(404).send({ error: 'Nicht gefunden' });
      const res = await syncSource(src);
      broadcast('calendar');
      return res;
    });

    priv.delete('/api/calendar/sources/:id', async (req) => {
      if (await one('SELECT 1 FROM calendar_sources WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id])) await detachSources([req.params.id]);
      await q('DELETE FROM calendar_sources WHERE id = $1 AND user_id = $2', [req.params.id, req.auth.user.id]);
      broadcast('calendar');
      return { ok: true };
    });

    // ---- Abo-Link (neu erzeugen macht den alten ungültig) ----
    priv.post('/api/calendar/feed', async (req) => {
      const token = randomToken(24);
      await q('UPDATE users SET feed_token = $2 WHERE id = $1', [req.auth.user.id, sha256(token)]);
      const url = `${await portalUrl()}/api/calendar/feed/${token}.ics`;
      return { url, webcal: url.replace(/^https?:/, 'webcal:') };
    });

    priv.get('/api/calendar/feed-status', async (req) => {
      const u = await one('SELECT feed_token IS NOT NULL AS active FROM users WHERE id = $1', [req.auth.user.id]);
      return { active: u.active };
    });

    priv.delete('/api/calendar/feed', async (req) => {
      await q('UPDATE users SET feed_token = NULL WHERE id = $1', [req.auth.user.id]);
      return { ok: true };
    });
  });
}
