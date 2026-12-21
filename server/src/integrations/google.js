// Google-Anbindung (OAuth 2.0 + Calendar API v3) ohne zusätzliche Bibliothek.
// Die OAuth-Zugangsdaten (Client-ID/-Secret) trägt die Verwaltung in den Einstellungen ein;
// sie liegen verschlüsselt in der Datenbank, die Konto-Schlüssel ebenso.
import crypto from 'node:crypto';
import { q, one } from '../db.js';
import { encrypt, decrypt, seal, blind } from '../crypto.js';
import { getSetting, portalUrl } from '../settings.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token'; // überschreibbar nur für Tests
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const API = process.env.GOOGLE_API_BASE || 'https://www.googleapis.com/calendar/v3';
const TASKS_API = process.env.GOOGLE_TASKS_API_BASE || 'https://tasks.googleapis.com/tasks/v1';
export const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
export const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar', TASKS_SCOPE];
/** Ältere Verbindungen (vor Google Tasks) haben die Berechtigung noch nicht */
export const hasTasksScope = (account) => String(account.scopes || '').split(/\s+/).includes(TASKS_SCOPE);

export async function redirectUri() {
  return `${await portalUrl()}/api/integrations/google/callback`;
}

export async function googleConfig() {
  const c = await getSetting('integration_google', null);
  if (!c?.clientId || !c?.secret_enc) return null;
  return { clientId: c.clientId, clientSecret: decrypt(c.secret_enc) };
}

// ---- OAuth-Ablauf: state + PKCE, 15 Minuten gültig, an die Person gebunden ----
const pending = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of pending) if (v.exp < now) pending.delete(k); }, 60_000).unref();

export async function authStart(userId) {
  const cfg = await googleConfig();
  if (!cfg) throw new Error('Google ist noch nicht eingerichtet (Verwaltung → Integrationen)');
  const state = crypto.randomBytes(24).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  pending.set(state, { userId, verifier, exp: Date.now() + 15 * 60_000 });
  const p = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: await redirectUri(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent', // sonst liefert Google beim zweiten Verbinden keinen Aktualisierungsschlüssel
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `Google-Anmeldung fehlgeschlagen (${res.status})`);
    err.code = data.error;
    throw err;
  }
  return data;
}

/** Rückkehr von Google: Code gegen Schlüssel tauschen und Konto speichern */
export async function authFinish(userId, state, code) {
  const p = pending.get(state);
  pending.delete(state);
  if (!p || p.exp < Date.now() || p.userId !== userId) throw new Error('Die Anmeldung ist abgelaufen. Bitte noch einmal verbinden.');
  const cfg = await googleConfig();
  if (!cfg) throw new Error('Google ist nicht eingerichtet');
  const t = await tokenRequest({
    code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: await redirectUri(),
    grant_type: 'authorization_code', code_verifier: p.verifier,
  });
  if (!t.refresh_token) throw new Error('Google hat keinen dauerhaften Zugang erteilt. Bitte unter myaccount.google.com → Sicherheit → Drittanbieter-Apps casa.do entfernen und erneut verbinden.');
  const claims = t.id_token ? JSON.parse(Buffer.from(t.id_token.split('.')[1], 'base64url').toString('utf8')) : {};
  const sub = claims.sub || claims.email || crypto.randomUUID();
  const tokens = { access: t.access_token, refresh: t.refresh_token, exp: Date.now() + (t.expires_in - 60) * 1000 };
  const row = await one(
    `INSERT INTO integration_accounts (user_id, provider, account, account_key, tokens_enc, scopes)
     VALUES ($1, 'google', $2, $3, $4, $5)
     ON CONFLICT (user_id, account_key) DO UPDATE SET tokens_enc = EXCLUDED.tokens_enc, scopes = EXCLUDED.scopes, account = EXCLUDED.account, last_error = NULL
     RETURNING id`,
    [userId, seal(claims.email || 'Google-Konto'), blind(`google:${sub}`), encrypt(JSON.stringify(tokens)), t.scope || ''],
  );
  return row.id;
}

async function accessToken(account) {
  const tokens = JSON.parse(decrypt(account.tokens_enc));
  if (tokens.access && tokens.exp > Date.now()) return tokens.access;
  const cfg = await googleConfig();
  if (!cfg) throw new Error('Google ist nicht mehr eingerichtet');
  try {
    const t = await tokenRequest({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: tokens.refresh, grant_type: 'refresh_token' });
    const next = { ...tokens, access: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 };
    if (t.refresh_token) next.refresh = t.refresh_token;
    account.tokens_enc = encrypt(JSON.stringify(next));
    await q('UPDATE integration_accounts SET tokens_enc = $2, last_error = NULL WHERE id = $1', [account.id, account.tokens_enc]);
    return next.access;
  } catch (e) {
    const msg = e.code === 'invalid_grant' ? 'Zugang abgelaufen oder widerrufen: bitte Google-Konto neu verbinden' : e.message;
    await q('UPDATE integration_accounts SET last_error = $2 WHERE id = $1', [account.id, seal(msg)]);
    throw new Error(msg);
  }
}

export async function revoke(account) {
  try {
    const tokens = JSON.parse(decrypt(account.tokens_enc));
    await fetch(REVOKE_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: tokens.refresh }), signal: AbortSignal.timeout(10000) });
  } catch { /* egal: Konto wird trotzdem getrennt */ }
}

/** Aufruf der Calendar- bzw. Tasks-API mit automatischem Token-Refresh */
export async function gapi(account, method, path, { query, body, base = API } = {}) {
  const token = await accessToken(account);
  const url = `${base}${path}${query ? `?${new URLSearchParams(query)}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error?.message || `Google: Fehler ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function listCalendars(account) {
  const out = [];
  let pageToken;
  do {
    const d = await gapi(account, 'GET', '/users/me/calendarList', { query: { maxResults: '250', ...(pageToken ? { pageToken } : {}) } });
    out.push(...(d.items || []));
    pageToken = d.nextPageToken;
  } while (pageToken);
  return out.map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor, primary: !!c.primary, writable: ['owner', 'writer'].includes(c.accessRole) }));
}

/** Alle Termine (Wiederholungen aufgelöst) im Zeitfenster */
export async function listEvents(account, calendarId, from, to) {
  const out = [];
  let pageToken;
  do {
    const d = await gapi(account, 'GET', `/calendars/${encodeURIComponent(calendarId)}/events`, {
      query: { singleEvents: 'true', timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: '2500', ...(pageToken ? { pageToken } : {}) },
    });
    out.push(...(d.items || []));
    pageToken = d.nextPageToken;
  } while (pageToken && out.length < 10000);
  return out.filter((e) => e.status !== 'cancelled');
}

export const insertEvent = (account, calendarId, body) => gapi(account, 'POST', `/calendars/${encodeURIComponent(calendarId)}/events`, { body });
export const patchEvent = (account, calendarId, id, body) => gapi(account, 'PATCH', `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`, { body });
export async function deleteEvent(account, calendarId, id) {
  try {
    await gapi(account, 'DELETE', `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status !== 404 && e.status !== 410) throw e; // schon weg
  }
}

// ---- Google Tasks ----
const tapi = (account, method, path, opts = {}) => gapi(account, method, path, { ...opts, base: TASKS_API });

export async function listTaskLists(account) {
  const out = [];
  let pageToken;
  do {
    const d = await tapi(account, 'GET', '/users/@me/lists', { query: { maxResults: '100', ...(pageToken ? { pageToken } : {}) } });
    out.push(...(d.items || []));
    pageToken = d.nextPageToken;
  } while (pageToken);
  return out.map((l) => ({ id: l.id, name: l.title }));
}

/** Alle Aufgaben einer Liste: offene vollständig, erledigte der letzten 30 Tage */
export async function listTasks(account, listId) {
  const out = [];
  let pageToken;
  const completedMin = new Date(Date.now() - 30 * 86400000).toISOString();
  do {
    const d = await tapi(account, 'GET', `/lists/${encodeURIComponent(listId)}/tasks`, {
      query: { maxResults: '100', showCompleted: 'true', showHidden: 'true', showDeleted: 'false', ...(pageToken ? { pageToken } : {}) },
    });
    out.push(...(d.items || []));
    pageToken = d.nextPageToken;
  } while (pageToken && out.length < 5000);
  return out.filter((t) => !t.deleted && (t.status !== 'completed' || !t.completed || t.completed >= completedMin));
}

export const insertTask = (account, listId, body) => tapi(account, 'POST', `/lists/${encodeURIComponent(listId)}/tasks`, { body });
export const patchTask = (account, listId, id, body) => tapi(account, 'PATCH', `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(id)}`, { body });
export async function deleteTask(account, listId, id) {
  try {
    await tapi(account, 'DELETE', `/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.status !== 404 && e.status !== 410) throw e;
  }
}
