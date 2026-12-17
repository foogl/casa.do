// Abgleich mit Google-Kalendern.
// mode 'read': Termine nur anzeigen (wie ICS/CalDAV über calendar_cache).
// mode 'sync': Zwei-Wege-Abgleich mit den casadu-Terminen (Tabelle events) über event_links.
//   - neu in Google  -> neuer casadu-Termin
//   - neu in casadu  -> neuer Google-Termin
//   - geändert       -> auf der anderen Seite übernehmen (bei Änderung auf beiden Seiten gewinnt die jüngere)
//   - gelöscht       -> auf der anderen Seite löschen
import { q, one, tx } from '../db.js';
import { seal, blind } from '../crypto.js';
import { listEvents, insertEvent, patchEvent, deleteEvent } from './google.js';

const PAST_DAYS = 30;
const FUTURE_DAYS = 400;
const TZ = process.env.TZ || 'Europe/Berlin';

// ---- Datumshilfen (ganztägige Termine: Mitternacht in der Haushalts-Zeitzone, Ende exklusiv) ----
function ymd(d) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}-${g('month')}-${g('day')}`;
}
function midnight(dateStr) {
  // Mitternacht dieses Tages in TZ als Date
  const guess = new Date(`${dateStr}T00:00:00Z`);
  const off = (d) => {
    const s = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(d).find((x) => x.type === 'timeZoneName').value;
    const m = s.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
  };
  let t = guess.getTime() - off(guess) * 60000;
  t = guess.getTime() - off(new Date(t)) * 60000;
  return new Date(t);
}
const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function fromGoogle(g) {
  const allDay = !!g.start?.date;
  let start; let end;
  if (allDay) {
    start = midnight(g.start.date);
    end = midnight(g.end?.date || addDays(g.start.date, 1));
  } else {
    start = new Date(g.start.dateTime);
    end = g.end?.dateTime ? new Date(g.end.dateTime) : new Date(+start + 3600000);
  }
  if (end <= start) end = new Date(+start + (allDay ? 86400000 : 3600000));
  return {
    title: (g.summary || '(ohne Titel)').slice(0, 200),
    description: (g.description || '').slice(0, 4000),
    location: (g.location || '').slice(0, 300),
    start, end, allDay,
  };
}

export function toGoogle(e) {
  const body = { summary: e.title, description: e.description || '', location: e.location || '' };
  if (e.all_day) {
    const s = ymd(new Date(e.start_at));
    let en = ymd(new Date(new Date(e.end_at).getTime() - 1));
    en = en < s ? addDays(s, 1) : addDays(en, 1);
    body.start = { date: s };
    body.end = { date: en };
  } else {
    body.start = { dateTime: new Date(e.start_at).toISOString(), timeZone: TZ };
    body.end = { dateTime: new Date(e.end_at).toISOString(), timeZone: TZ };
  }
  return body;
}

function windowRange() {
  return { from: new Date(Date.now() - PAST_DAYS * 86400000), to: new Date(Date.now() + FUTURE_DAYS * 86400000) };
}

async function loadAccount(src) {
  const a = await one('SELECT * FROM integration_accounts WHERE id = $1', [src.account_id]);
  if (!a) throw new Error('Google-Konto nicht mehr verbunden');
  return a;
}

/** Nur anzeigen */
const readPrints = new Map();
/** Nur-anzeigen-Kalender neu laden; liefert, ob sich seit dem letzten Abruf etwas geändert hat */
export async function syncGoogleRead(src) {
  const account = await loadAccount(src);
  const { from, to } = windowRange();
  const items = await listEvents(account, src.url, from, to);
  const print = items.map((g) => `${g.id}:${g.updated || g.etag || ''}`).sort().join('|');
  const changed = readPrints.get(src.id) !== print;
  readPrints.set(src.id, print);
  if (!changed) return { count: items.length, changed: false };
  await tx(async (c) => {
    await c.query('DELETE FROM calendar_cache WHERE source_id = $1', [src.id]);
    for (const g of items) {
      const e = fromGoogle(g);
      await c.query(
        `INSERT INTO calendar_cache (source_id, uid, start_at, end_at, all_day, title, location, description)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [src.id, blind(g.id), e.start, e.end, e.allDay, seal(e.title), seal(e.location), seal(e.description)],
      );
    }
  });
  return { count: items.length, changed: true };
}

const norm = (t) => String(t || '').trim().toLowerCase();
/** gleicher Termin: Titel, Beginn, Ende und ganztägig stimmen überein */
export const sameEvent = (e, d) => norm(e.title) === norm(d.title) && +new Date(e.start_at) === +d.start && +new Date(e.end_at) === +d.end && !!e.all_day === !!d.allDay;

/**
 * Kalender trennen (Quelle löschen, Konto entfernen oder auf „nur anzeigen“ umstellen):
 * aus dem Kalender importierte Termine aus casadu entfernen, in casadu angelegte bleiben.
 * Verknüpfungen werden in derselben Transaktion entfernt, damit kein Abgleich die Termine extern löscht.
 */
export async function detachSources(sourceIds) {
  const ids = (sourceIds || []).filter(Boolean);
  if (!ids.length) return 0;
  return tx(async (c) => {
    // nur Termine, die an keiner anderen (verbleibenden) Quelle hängen
    const del = await c.query(
      `DELETE FROM events e USING event_links l
        WHERE l.event_id = e.id AND l.source_id = ANY($1::uuid[]) AND l.origin = 'remote'
          AND NOT EXISTS (SELECT 1 FROM event_links o WHERE o.event_id = e.id AND NOT (o.source_id = ANY($1::uuid[])))
        RETURNING e.id`,
      [ids],
    );
    await c.query('DELETE FROM event_links WHERE source_id = ANY($1::uuid[])', [ids]);
    return del.rowCount;
  });
}

// Ein Abgleich je Quelle gleichzeitig
const running = new Map();

/** Zwei-Wege-Abgleich */
export function syncGoogleTwoWay(src) {
  if (running.has(src.id)) return running.get(src.id);
  const p = doTwoWay(src).finally(() => running.delete(src.id));
  running.set(src.id, p);
  return p;
}

async function doTwoWay(src) {
  const account = await loadAccount(src);
  const cal = src.url;
  const { from, to } = windowRange();
  const stats = { in: 0, out: 0, updatedIn: 0, updatedOut: 0, deletedIn: 0, deletedOut: 0 };

  // 1) In casadu gelöschte Termine in Google löschen
  for (const l of (await q('SELECT * FROM event_links WHERE source_id = $1 AND event_id IS NULL', [src.id])).rows) {
    await deleteEvent(account, cal, l.remote_id);
    await q('DELETE FROM event_links WHERE id = $1', [l.id]);
    stats.deletedOut++;
  }

  const remote = await listEvents(account, cal, from, to);
  const remoteById = new Map(remote.map((g) => [g.id, g]));
  const links = (await q(
    `SELECT l.*, e.updated_at AS ev_updated, e.start_at AS ev_start, e.end_at AS ev_end
       FROM event_links l JOIN events e ON e.id = l.event_id WHERE l.source_id = $1`,
    [src.id],
  )).rows;
  const linkedRemote = new Set(links.map((l) => l.remote_id));

  // 2) Verknüpfte Termine: Änderungen/Löschungen abgleichen
  for (const l of links) {
    const g = remoteById.get(l.remote_id);
    // Herkunft für ältere Verknüpfungen nachtragen (von casadu angelegte Google-Termine tragen casaduId)
    if (g && !l.origin) await q('UPDATE event_links SET origin = $2 WHERE id = $1', [l.id, g.extendedProperties?.private?.casaduId ? 'local' : 'remote']);
    const ev = await one('SELECT * FROM events WHERE id = $1', [l.event_id]);
    if (!ev) continue;
    if (!ev.sync_google) {
      // „nicht in Google eintragen“ gewählt: dort löschen, casadu-Termin bleibt
      if (g) await deleteEvent(account, cal, l.remote_id);
      await q('DELETE FROM event_links WHERE id = $1', [l.id]);
      stats.deletedOut++;
      continue;
    }
    const localChanged = !l.local_version || +new Date(ev.updated_at) !== +new Date(l.local_version);
    if (!g) {
      // In Google nicht mehr da: nur löschen, wenn der Termin im Zeitfenster liegt (sonst ist er nur herausgefallen)
      const inWindow = new Date(ev.end_at) > from && new Date(ev.start_at) < to;
      if (!inWindow) continue;
      if (localChanged) {
        // In casadu inzwischen geändert -> wieder anlegen statt löschen
        const created = await insertEvent(account, cal, { ...toGoogle(ev), extendedProperties: { private: { casaduId: ev.id } } });
        await q('UPDATE event_links SET remote_id = $2, remote_etag = $3, local_version = $4 WHERE id = $1', [l.id, created.id, created.etag || '', ev.updated_at]);
        stats.out++;
      } else {
        await q('DELETE FROM events WHERE id = $1', [ev.id]);
        await q('DELETE FROM event_links WHERE id = $1', [l.id]);
        stats.deletedIn++;
      }
      continue;
    }
    const remoteChanged = g.etag !== l.remote_etag;
    if (remoteChanged && (!localChanged || new Date(g.updated) >= new Date(ev.updated_at))) {
      const d = fromGoogle(g);
      const row = await one(
        `UPDATE events SET title=$2, description=$3, location=$4, start_at=$5, end_at=$6, all_day=$7, updated_at=now() WHERE id=$1 RETURNING updated_at`,
        [ev.id, seal(d.title), seal(d.description), seal(d.location), d.start, d.end, d.allDay],
      );
      await q('UPDATE event_links SET remote_etag = $2, local_version = $3 WHERE id = $1', [l.id, g.etag || '', row.updated_at]);
      stats.updatedIn++;
    } else if (localChanged) {
      const upd = await patchEvent(account, cal, l.remote_id, toGoogle(ev));
      await q('UPDATE event_links SET remote_etag = $2, local_version = $3 WHERE id = $1', [l.id, upd.etag || '', ev.updated_at]);
      stats.updatedOut++;
    }
  }

  // 3) Neu in Google -> in casadu anlegen
  // noch nicht mit dieser Quelle verknüpfte casadu-Termine im Zeitfenster (für den Abgleich auf Gleichheit)
  const unlinked = (await q(
    `SELECT e.id, e.title, e.start_at, e.end_at, e.all_day, e.updated_at FROM events e
      WHERE e.end_at > $2 AND e.start_at < $3 AND e.sync_google
        AND NOT EXISTS (SELECT 1 FROM event_links l WHERE l.event_id = e.id AND l.source_id = $1)`,
    [src.id, from, to],
  )).rows;
  for (const g of remote) {
    if (linkedRemote.has(g.id)) continue;
    // Von casadu angelegt, aber Verknüpfung fehlt (z. B. Abbruch mitten im Abgleich) -> nur verknüpfen
    const casaduId = g.extendedProperties?.private?.casaduId;
    if (casaduId) {
      const ev = await one('SELECT id, updated_at, sync_google FROM events WHERE id = $1', [casaduId]).catch(() => null);
      if (ev && !ev.sync_google) {
        // Termin soll nicht (mehr) in Google stehen
        await deleteEvent(account, cal, g.id);
        stats.deletedOut++;
        continue;
      }
      if (ev) {
        await q(
          `INSERT INTO event_links (source_id, event_id, remote_id, remote_etag, local_version, origin) VALUES ($1,$2,$3,$4,$5,'local')
           ON CONFLICT (source_id, remote_id) DO NOTHING`,
          [src.id, ev.id, g.id, g.etag || '', ev.updated_at],
        );
        continue;
      }
    }
    const d = fromGoogle(g);
    // Gleicher Termin schon in casadu (z. B. nach Trennen und erneutem Verbinden)? -> verknüpfen statt doppelt anlegen
    const twin = unlinked.find((e) => sameEvent(e, d));
    if (twin) {
      unlinked.splice(unlinked.indexOf(twin), 1);
      await q(
        `INSERT INTO event_links (source_id, event_id, remote_id, remote_etag, local_version, origin) VALUES ($1,$2,$3,$4,$5,'remote')
         ON CONFLICT (source_id, remote_id) DO NOTHING`,
        [src.id, twin.id, g.id, g.etag || '', twin.updated_at],
      );
      continue;
    }
    await tx(async (c) => {
      const ev = (await c.query(
        `INSERT INTO events (title, description, location, category, start_at, end_at, all_day, participants, created_by)
         VALUES ($1,$2,$3,'termin',$4,$5,$6,'{}',$7) RETURNING id, updated_at`,
        [seal(d.title), seal(d.description), seal(d.location), d.start, d.end, d.allDay, src.user_id],
      )).rows[0];
      await c.query(
        "INSERT INTO event_links (source_id, event_id, remote_id, remote_etag, local_version, origin) VALUES ($1,$2,$3,$4,$5,'remote')",
        [src.id, ev.id, g.id, g.etag || '', ev.updated_at],
      );
    });
    stats.in++;
  }

  // 4) Neu in casadu (noch nicht mit dieser Quelle verknüpft) -> in Google anlegen
  const fresh = (await q(
    `SELECT e.* FROM events e
      WHERE e.end_at > $2 AND e.start_at < $3 AND e.sync_google
        AND NOT EXISTS (SELECT 1 FROM event_links l WHERE l.event_id = e.id AND l.source_id = $1)
      ORDER BY e.start_at LIMIT 500`,
    [src.id, from, to],
  )).rows;
  for (const ev of fresh) {
    const created = await insertEvent(account, cal, { ...toGoogle(ev), extendedProperties: { private: { casaduId: ev.id } } });
    await q(
      `INSERT INTO event_links (source_id, event_id, remote_id, remote_etag, local_version, origin) VALUES ($1,$2,$3,$4,$5,'local')
       ON CONFLICT (source_id, remote_id) DO NOTHING`,
      [src.id, ev.id, created.id, created.etag || '', ev.updated_at],
    );
    stats.out++;
  }
  return stats;
}

/** Nach einer Änderung in casadu: alle Zwei-Wege-Kalender kurz danach abgleichen */
let timer = null;
export function scheduleTwoWaySync(log) {
  if (process.env.NO_BACKGROUND_JOBS === '1' && !process.env.SYNC_ON_CHANGE) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const { syncSource } = await import('../calendar-sync.js');
    for (const src of (await q(`SELECT * FROM calendar_sources WHERE kind = 'google' AND mode = 'sync'`)).rows) {
      const r = await syncSource(src);
      if (!r.ok) log?.warn?.(`Google-Kalender ${src.name}: ${r.error}`);
    }
  }, 3000);
  timer.unref?.();
}
