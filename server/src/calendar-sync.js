import ICAL from 'ical.js';
import { createDAVClient } from 'tsdav';
import { q, tx } from './db.js';
import { decrypt, seal, blind } from './crypto.js';
import { fetchText } from './net.js';
import { syncGoogleRead, syncGoogleTwoWay } from './integrations/google-calendar-sync.js';
import { syncAllTodoLists } from './integrations/google-tasks-sync.js';
import { broadcast } from './live.js';

const WINDOW_PAST_DAYS = 60;
const WINDOW_FUTURE_DAYS = 400;
const MAX_OCCURRENCES = 1500;

/** Parst ICS-Text und liefert Termine im Zeitfenster (Wiederholungen aufgelöst). */
export function expandIcs(icsTexts, from, to) {
  const out = [];
  for (const text of icsTexts) {
    let comp;
    try { comp = new ICAL.Component(ICAL.parse(text)); } catch { continue; }
    for (const tz of comp.getAllSubcomponents('vtimezone')) {
      try { ICAL.TimezoneService.register(tz); } catch { /* doppelt */ }
    }
    const vevents = comp.getAllSubcomponents('vevent');
    const masters = new Map();
    const exceptions = [];
    for (const v of vevents) {
      const ev = new ICAL.Event(v);
      if (ev.isRecurrenceException()) exceptions.push(ev); else masters.set(ev.uid, ev);
    }
    for (const ex of exceptions) masters.get(ex.uid)?.relateException(ex);

    for (const ev of masters.values()) {
      if (!ev.startDate) continue;
      const allDay = ev.startDate.isDate;
      const push = (start, end, item) => {
        const s = start.toJSDate();
        let e = end ? end.toJSDate() : new Date(s.getTime() + (allDay ? 86400000 : 3600000));
        if (e <= s) e = new Date(s.getTime() + (allDay ? 86400000 : 3600000));
        if (e < from || s > to) return;
        out.push({
          uid: ev.uid || `${item.summary}-${s.toISOString()}`,
          start: s, end: e, allDay,
          title: (item.summary || '(ohne Titel)').slice(0, 300),
          location: (item.location || '').slice(0, 300),
          description: (item.description || '').slice(0, 2000),
        });
      };
      if (!ev.isRecurring()) {
        push(ev.startDate, ev.endDate, ev);
        continue;
      }
      const it = ev.iterator();
      let n = 0;
      let next;
      const toTime = ICAL.Time.fromJSDate(to, true);
      while ((next = it.next()) && n < MAX_OCCURRENCES) {
        if (next.compare(toTime) > 0) break;
        const d = ev.getOccurrenceDetails(next);
        push(d.startDate, d.endDate, d.item);
        n++;
      }
    }
  }
  return out;
}

async function loadIcsTexts(src) {
  if (src.kind === 'ics') {
    const headers = {};
    if (src.username) headers.Authorization = `Basic ${Buffer.from(`${src.username}:${decrypt(src.password_enc) || ''}`).toString('base64')}`;
    const { text } = await fetchText(src.url, { headers });
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('Unter dieser Adresse liegt kein Kalender (ICS)');
    return [text];
  }
  // CalDAV (iCloud, Nextcloud, Fastmail, mailbox.org …)
  const client = await createDAVClient({
    serverUrl: src.url,
    credentials: { username: src.username, password: decrypt(src.password_enc) || '' },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  });
  const calendars = await client.fetchCalendars();
  const now = Date.now();
  const timeRange = {
    start: new Date(now - WINDOW_PAST_DAYS * 86400000).toISOString(),
    end: new Date(now + WINDOW_FUTURE_DAYS * 86400000).toISOString(),
  };
  const texts = [];
  for (const cal of calendars) {
    const comps = Array.isArray(cal.components) ? cal.components : [];
    if (comps.length && !comps.includes('VEVENT')) continue; // Erinnerungen/Aufgaben-Listen überspringen
    const objs = await client.fetchCalendarObjects({ calendar: cal, timeRange });
    for (const o of objs) if (o.data) texts.push(o.data);
  }
  return texts;
}

export async function syncSource(src) {
  const from = new Date(Date.now() - WINDOW_PAST_DAYS * 86400000);
  const to = new Date(Date.now() + WINDOW_FUTURE_DAYS * 86400000);
  if (src.kind === 'google') {
    try {
      const res = src.mode === 'sync' ? await syncGoogleTwoWay(src) : await syncGoogleRead(src);
      await q('UPDATE calendar_sources SET last_sync = now(), last_error = NULL WHERE id = $1', [src.id]);
      // offene Seiten und das Widget sofort neu laden lassen, wenn von Google etwas Neues kam
      if (res.changed || res.in || res.updatedIn || res.deletedIn) broadcast('calendar');
      return { ok: true, ...res };
    } catch (e) {
      const msg = String(e.message || e).slice(0, 300);
      await q('UPDATE calendar_sources SET last_sync = now(), last_error = $2 WHERE id = $1', [src.id, seal(msg)]);
      return { ok: false, error: msg };
    }
  }
  try {
    const texts = await loadIcsTexts(src);
    const items = expandIcs(texts, from, to);
    await tx(async (c) => {
      await c.query('DELETE FROM calendar_cache WHERE source_id = $1', [src.id]);
      const seen = new Set();
      for (const it of items) {
        const key = `${it.uid}|${it.start.toISOString()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        await c.query(
          `INSERT INTO calendar_cache (source_id, uid, start_at, end_at, all_day, title, location, description)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
          [src.id, blind(it.uid), it.start, it.end, it.allDay, seal(it.title), seal(it.location), seal(it.description)],
        );
      }
      await c.query('UPDATE calendar_sources SET last_sync = now(), last_error = NULL WHERE id = $1', [src.id]);
    });
    return { ok: true, count: items.length };
  } catch (e) {
    const msg = /401|403|Unauthorized/i.test(e.message) ? 'Anmeldung abgelehnt: Benutzer oder Passwort prüfen' : e.message;
    await q('UPDATE calendar_sources SET last_sync = now(), last_error = $2 WHERE id = $1', [src.id, seal(msg.slice(0, 300))]);
    return { ok: false, error: msg };
  }
}

export async function syncAll(log) {
  const r = await q('SELECT * FROM calendar_sources');
  for (const src of r.rows) {
    const res = await syncSource(src);
    if (!res.ok) log?.warn(`Kalender ${src.name}: ${res.error}`);
  }
}

/** Alle Google-Kalender (Abgleich und Nur-anzeigen) */
export async function syncTwoWay(log) {
  const r = await q(`SELECT * FROM calendar_sources WHERE kind = 'google'`);
  for (const src of r.rows) {
    const res = await syncSource(src);
    if (!res.ok) log?.warn(`Kalender ${src.name}: ${res.error}`);
  }
}

// Sofort-Abgleich, wenn jemand die App öffnet oder wieder in den Vordergrund holt
// (höchstens alle 30 Sekunden, laufende Abgleiche werden nicht doppelt gestartet)
let lastNow = 0;
let nowRun = null;
export function syncNow(log) {
  if (nowRun) return nowRun;
  if (Date.now() - lastNow < 30_000) return Promise.resolve({ skipped: true });
  lastNow = Date.now();
  nowRun = Promise.all([syncTwoWay(log), syncAllTodoLists(log)])
    .then(() => ({ ok: true }))
    .catch((e) => { log?.error(e); return { ok: false }; })
    .finally(() => { nowRun = null; });
  return nowRun;
}
