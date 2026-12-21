// Push-Benachrichtigungen (Web Push mit VAPID). Inhalte sind auf dem Weg zum Gerät
// Ende-zu-Ende-verschlüsselt (RFC 8291) – Apple/Google/Mozilla sehen nur verschlüsselte Daten.
import * as webpush from 'web-push';
import { q, one } from './db.js';
import { sha256 } from './crypto.js';
import { getSetting, setSetting, portalUrl } from './settings.js';

export const DEFAULT_PREFS = { chores: true, shopping: true, events: true, budget: true, eventLead: 60, digestHour: 8 };

let vapid = null;
export async function vapidKeys() {
  if (vapid) return vapid;
  let k = await getSetting('vapid', null);
  if (!k) {
    k = webpush.generateVAPIDKeys();
    await setSetting('vapid', k);
  }
  vapid = k;
  return k;
}

const prefsOf = (row) => ({ ...DEFAULT_PREFS, ...(row || {}) });

/**
 * Schickt eine Benachrichtigung an alle Geräte der genannten Personen.
 * topic: chores | shopping | events | budget | null (immer, z. B. Test)
 * payload: { title, body, url, tag }
 */
export async function sendToUsers(userIds, topic, payload) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return 0;
  const rows = (await q(
    `SELECT s.id, s.subscription, u.notify FROM push_subscriptions s JOIN users u ON u.id = s.user_id
      WHERE s.user_id = ANY($1) AND NOT u.disabled`,
    [ids],
  )).rows;
  if (!rows.length) return 0;
  const k = await vapidKeys();
  const subject = (await portalUrl()) || 'mailto:admin@localhost';
  let sent = 0;
  await Promise.all(rows.map(async (r) => {
    if (topic && !prefsOf(r.notify)[topic]) return;
    try {
      await webpush.sendNotification(r.subscription, JSON.stringify(payload), {
        TTL: 6 * 3600,
        urgency: topic === 'budget' ? 'normal' : 'high', // high: kommt auch an, wenn das Handy ruht,
        vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey },
        timeout: 10_000,
      });
      sent++;
      await q('UPDATE push_subscriptions SET last_used = now() WHERE id = $1', [r.id]);
    } catch (e) {
      // Gerät abgemeldet / Abo abgelaufen -> entfernen
      if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subscriptions WHERE id = $1', [r.id]);
    }
  }));
  return sent;
}

async function activeMembers() {
  return (await q('SELECT id, display_name, notify FROM users WHERE NOT disabled')).rows;
}

/** an alle außer der Person, die es ausgelöst hat */
export async function notifyOthers(byUserId, topic, payload) {
  const ids = (await activeMembers()).map((m) => m.id).filter((id) => id !== byUserId);
  return sendToUsers(ids, topic, payload);
}

async function nameOf(userId) {
  return (await one('SELECT display_name FROM users WHERE id = $1', [userId]))?.display_name?.split(' ')[0] || 'Jemand';
}

/** Fehler beim Benachrichtigen dürfen nie die eigentliche Aktion stören */
export const fire = (p) => { Promise.resolve(p).catch(() => {}); };

// ---------- Ereignisse aus den Modulen ----------
export async function onItemsAdded(byUserId, items, members = null) {
  if (!items.length) return;
  const who = await nameOf(byUserId);
  const names = items.map((i) => i.name);
  const body = names.length > 4 ? `${names.slice(0, 4).join(', ')} +${names.length - 4}` : names.join(', ');
  const payload = { title: `${who} hat auf die Einkaufsliste gesetzt`, body, url: '/einkauf', tag: 'shopping' };
  // private Listen: nur die Mitglieder der Liste benachrichtigen
  if (members) await sendToUsers(members.filter((id) => id !== byUserId), 'shopping', payload);
  else await notifyOthers(byUserId, 'shopping', payload);
}

export async function onChoreAssigned(byUserId, chore, { turn = false, forwarded = false } = {}) {
  if (!chore.assignee || chore.assignee === byUserId) return;
  const who = await nameOf(byUserId);
  const title = forwarded ? `${who} hat dir eine Aufgabe gegeben: ${chore.title}` : turn ? `Du bist dran: ${chore.title}` : `Neue Aufgabe für dich: ${chore.title}`;
  const due = chore.due_date ? new Date(chore.due_date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : null;
  await sendToUsers([chore.assignee], 'chores', { title, body: turn && !forwarded ? `${who} hat zuletzt erledigt.${due ? ` Fällig ${due}.` : ''}` : `Von ${who}${due ? ` · fällig ${due}` : ''}`, url: `/aufgaben?aufgabe=${chore.id}`, tag: `chore-${chore.id}` });
}

export async function onEventCreated(byUserId, ev) {
  const who = await nameOf(byUserId);
  const when = new Date(ev.start_at || ev.start).toLocaleString('de-DE', ev.all_day || ev.allDay ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const targets = ev.participants?.length ? ev.participants.filter((id) => id !== byUserId) : (await activeMembers()).map((m) => m.id).filter((id) => id !== byUserId);
  await sendToUsers(targets, 'events', { title: `📅 Neuer Termin: ${ev.title}`, body: `${when}${ev.location ? ` · ${ev.location}` : ''} (von ${who})`, url: `/kalender?termin=${ev.id}&tag=${ymd(new Date(ev.start_at || ev.start))}`, tag: `event-${ev.id}` });
}

/** Wurde durch eine Buchung das Monatslimit einer Kategorie überschritten? */
export async function onTransaction(byUserId, tx) {
  if (!tx.categoryId || tx.amount >= 0) return;
  const cat = await one('SELECT name, emoji, monthly_limit FROM budget_categories WHERE id = $1', [tx.categoryId]);
  if (!cat?.monthly_limit) return;
  const month = tx.bookedOn.slice(0, 7);
  const rows = (await q(
    `SELECT id, amount FROM transactions WHERE category_id = $1 AND to_char(booked_on, 'YYYY-MM') = $2`,
    [tx.categoryId, month],
  )).rows;
  const spent = -rows.reduce((s, r) => s + (Number(r.amount) < 0 ? Number(r.amount) : 0), 0);
  const before = spent + tx.amount; // ohne diese Buchung
  const limit = Number(cat.monthly_limit);
  const eur = (n) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  let title = null;
  if (before <= limit && spent > limit) title = `${cat.name}: Budget überschritten`;
  else if (before < limit * 0.8 && spent >= limit * 0.8 && spent <= limit) title = `${cat.name}: 80 % vom Budget erreicht`;
  if (!title) return;
  const ids = (await activeMembers()).map((m) => m.id);
  await sendToUsers(ids, 'budget', { title, body: `${eur(spent)} von ${eur(limit)} in diesem Monat`, url: '/budget', tag: `budget-${tx.categoryId}` });
}

// ---------- Erinnerungen (läuft jede Minute) ----------
async function once(key) {
  return !!(await one('INSERT INTO push_log (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key', [sha256(key)]));
}

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export async function reminderTick() {
  const subscribed = new Set((await q('SELECT DISTINCT user_id FROM push_subscriptions')).rows.map((r) => r.user_id));
  if (!subscribed.size) return;
  const users = (await activeMembers()).filter((u) => subscribed.has(u.id)).map((u) => ({ ...u, prefs: prefsOf(u.notify) }));
  const now = new Date();

  // 1) Termine: x Minuten vorher
  const events = (await q(
    `SELECT id, title, location, start_at, participants FROM events
      WHERE NOT all_day AND start_at > now() AND start_at < now() + interval '1 day'`,
  )).rows;
  for (const e of events) {
    for (const u of users) {
      if (!u.prefs.events || !u.prefs.eventLead) continue;
      if (e.participants.length && !e.participants.includes(u.id)) continue;
      const mins = Math.round((new Date(e.start_at) - now) / 60000);
      if (mins > u.prefs.eventLead) continue;
      if (!(await once(`event:${e.id}:${+new Date(e.start_at)}:${u.id}`))) continue;
      await sendToUsers([u.id], 'events', {
        title: `⏰ ${mins <= 1 ? 'Jetzt' : `In ${mins} Min`}: ${e.title}`,
        body: `${hm(e.start_at)} Uhr${e.location ? ` · ${e.location}` : ''}`,
        url: `/kalender?termin=${e.id}&tag=${ymd(new Date(e.start_at))}`, tag: `event-${e.id}`,
      });
    }
  }

  // 2) Tagesüberblick morgens
  const today = ymd(now);
  const due = users.filter((u) => now.getHours() === u.prefs.digestHour && (u.prefs.chores || u.prefs.events));
  if (!due.length) return;
  const chores = (await q(`SELECT title, emoji, assignee FROM chores WHERE NOT done AND due_date <= $1::date`, [today])).rows;
  const todays = (await q(
    `SELECT title, start_at, all_day, participants FROM events WHERE start_at < ($1::date + interval '1 day') AND end_at > $1::date ORDER BY start_at`,
    [today],
  )).rows;
  for (const u of due) {
    if (!(await once(`digest:${u.id}:${today}`))) continue;
    const mine = u.prefs.chores ? chores.filter((c) => c.assignee === u.id) : [];
    const evs = u.prefs.events ? todays.filter((e) => !e.participants.length || e.participants.includes(u.id)) : [];
    if (!mine.length && !evs.length) continue;
    const parts = [];
    if (evs.length) parts.push(evs.slice(0, 3).map((e) => `${e.all_day ? '' : `${hm(e.start_at)} `}${e.title}`).join(', '));
    if (mine.length) parts.push(`Aufgaben: ${mine.slice(0, 3).map((c) => c.title).join(', ')}${mine.length > 3 ? ` +${mine.length - 3}` : ''}`);
    await sendToUsers([u.id], null, {
      title: `☀️ Heute: ${[evs.length && `${evs.length} Termin${evs.length > 1 ? 'e' : ''}`, mine.length && `${mine.length} Aufgabe${mine.length > 1 ? 'n' : ''}`].filter(Boolean).join(' und ')}`,
      body: parts.join(' · '), url: '/', tag: 'digest',
    });
  }
}

export async function cleanupPushLog() {
  await q(`DELETE FROM push_log WHERE sent_at < now() - interval '30 days'`);
}
