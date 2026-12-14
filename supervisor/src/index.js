// Casadu-Supervisor – verwaltet den App-Container (wie der Home-Assistant-Supervisor):
// • legt den App-Container an und hält ihn am Laufen
// • Backups der Datenbank (automatisch täglich, vor jedem Update, manuell), Wiederherstellen, Herunterladen
// • prüft auf Updates und spielt sie ein – mit Gesundheitsprüfung und automatischem Zurückrollen
// Nur intern erreichbar; jede Anfrage braucht das geheime Token (bekommt nur die App).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const env = process.env;
const STATE_DIR = env.STATE_DIR || '/state';
const BACKUP_DIR = env.BACKUP_DIR || '/backups';
const DOCKER_SOCK = env.DOCKER_SOCK || '/var/run/docker.sock';
const APP_IMAGE = env.APP_IMAGE || 'casadu';
const APP_CONTAINER = env.APP_CONTAINER || 'casadu-app';
const APP_NETWORK = env.APP_NETWORK || 'casadu_default';
const APP_PORT = env.APP_PORT || '3000';
const APP_BIND = env.APP_BIND ?? '127.0.0.1';
const APP_DATA_VOLUME = env.APP_DATA_VOLUME || 'casadu_app-data';
const DB_HOST = env.DB_HOST || 'db';
const DB_URL = `postgres://${encodeURIComponent(env.POSTGRES_USER || 'casadu')}:${encodeURIComponent(env.POSTGRES_PASSWORD || '')}@${DB_HOST}:${env.DB_PORT || 5432}/${env.POSTGRES_DB || 'casadu'}`;
const HOST_MODE = APP_NETWORK === 'host';
const APP_HEALTH = env.APP_HEALTH_URL || (HOST_MODE ? `http://127.0.0.1:${APP_PORT}/api/health` : `http://${APP_CONTAINER}:3000/api/health`);
const LISTEN = env.SUPERVISOR_LISTEN || (HOST_MODE ? '127.0.0.1' : '0.0.0.0');
const PORT = Number(env.SUPERVISOR_PORT || 8099);
const SELF_URL = env.SUPERVISOR_URL || (HOST_MODE ? `http://127.0.0.1:${PORT}` : `http://casadu-supervisor:${PORT}`);
const UPDATE_REPO = env.UPDATE_REPO || ''; // z. B. "nutzer/casadu" -> GitHub-Releases; leer = lokal gebaute Images
// An die App weitergereichte Einstellungen
const APP_ENV_KEYS = ['APP_KEY', 'TRUSTED_PROXIES', 'TZ', 'LOG_LEVEL'];

fs.mkdirSync(STATE_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- Zustand ----------
const stateFile = path.join(STATE_DIR, 'supervisor.json');
const DEFAULTS = { backupHour: 3, keep: 7, autoUpdate: false, autoBackup: true };
let state = { settings: { ...DEFAULTS }, appVersion: null, lastAutoBackup: null, lastJob: null, update: null };
try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; state.settings = { ...DEFAULTS, ...state.settings }; } catch { /* neu */ }
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });

const tokenFile = path.join(STATE_DIR, 'token');
if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, crypto.randomBytes(32).toString('base64url'), { mode: 0o600 });
const TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();

// ---------- Docker Engine API über den Socket ----------
function docker(method, p, body, { raw = false } = {}) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({ socketPath: DOCKER_SOCK, path: p, method, headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {} }, (res) => {
      if (raw) return resolve(res);
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        let json = null;
        try { json = buf ? JSON.parse(buf) : null; } catch { json = buf; }
        if (res.statusCode >= 400) return reject(Object.assign(new Error(json?.message || `Docker ${res.statusCode}`), { status: res.statusCode }));
        resolve(json);
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const inspect = (name) => docker('GET', `/containers/${encodeURIComponent(name)}/json`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));

async function pullImage(image, tag) {
  const res = await docker('POST', `/images/create?fromImage=${encodeURIComponent(image)}&tag=${encodeURIComponent(tag)}`, undefined, { raw: true });
  let out = '';
  for await (const c of res) out += c;
  const err = out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).find((l) => l.error);
  if (res.statusCode >= 400 || err) throw new Error(err?.error || `Download fehlgeschlagen (${res.statusCode})`);
}

async function localVersions() {
  const imgs = await docker('GET', `/images/json?filters=${encodeURIComponent(JSON.stringify({ reference: [APP_IMAGE] }))}`);
  return imgs.flatMap((i) => i.RepoTags || []).map((t) => t.slice(t.lastIndexOf(':') + 1)).filter((t) => /^\d+\.\d+\.\d+$/.test(t));
}

const semver = (v) => String(v || '0.0.0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
const newer = (a, b) => { const x = semver(a); const y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- App-Container ----------
function appEnv() {
  const e = [`DATABASE_URL=${DB_URL}`, `PORT=${APP_PORT && HOST_MODE ? APP_PORT : 3000}`, 'HOST=0.0.0.0', `SUPERVISOR_URL=${SELF_URL}`, `SUPERVISOR_TOKEN=${TOKEN}`, 'SETUP_TOKEN_FILE=/data/setup-token'];
  for (const k of APP_ENV_KEYS) if (env[k]) e.push(`${k}=${env[k]}`);
  return e;
}

async function createApp(version) {
  const image = `${APP_IMAGE}:${version}`;
  const body = {
    Image: image,
    Env: appEnv(),
    Labels: { 'casadu.managed': 'true', 'casadu.version': version },
    HostConfig: {
      RestartPolicy: { Name: 'unless-stopped' },
      NetworkMode: APP_NETWORK,
      Binds: [`${APP_DATA_VOLUME}:/data`],
      LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
      ...(HOST_MODE ? {} : { PortBindings: { '3000/tcp': [{ HostIp: APP_BIND, HostPort: String(APP_PORT) }] } }),
    },
    ...(HOST_MODE ? {} : { ExposedPorts: { '3000/tcp': {} }, NetworkingConfig: { EndpointsConfig: { [APP_NETWORK]: { Aliases: [APP_CONTAINER] } } } }),
  };
  const c = await docker('POST', `/containers/create?name=${encodeURIComponent(APP_CONTAINER)}`, body);
  await docker('POST', `/containers/${c.Id}/start`);
  return c.Id;
}

async function removeContainer(name) {
  const c = await inspect(name);
  if (!c) return;
  if (c.State.Running) await docker('POST', `/containers/${c.Id}/stop?t=20`).catch(() => {});
  await docker('DELETE', `/containers/${c.Id}?force=true`);
}

async function waitHealthy(expectVersion, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(APP_HEALTH, { signal: AbortSignal.timeout(3000) });
      if (r.ok) {
        const d = await r.json();
        if (!expectVersion || d.version === expectVersion) return d;
      }
    } catch { /* startet noch */ }
    await sleep(2000);
  }
  throw new Error('Die App ist nach dem Start nicht erreichbar');
}

async function appStatus() {
  const c = await inspect(APP_CONTAINER);
  let health = null;
  try { const r = await fetch(APP_HEALTH, { signal: AbortSignal.timeout(2000) }); health = r.ok ? await r.json() : null; } catch { /* aus */ }
  return { container: c ? c.State.Status : 'fehlt', image: c?.Config?.Image || null, version: health?.version || state.appVersion, healthy: !!health };
}

/** Beim Start: App-Container anlegen, falls er fehlt (z. B. Erstinstallation) */
async function ensureApp() {
  const c = await inspect(APP_CONTAINER);
  if (c) {
    if (!c.State.Running) await docker('POST', `/containers/${c.Id}/start`).catch((e) => log('Start fehlgeschlagen:', e.message));
    if (!state.appVersion) { state.appVersion = (c.Config.Labels?.['casadu.version'] || c.Config.Labels?.['zuhause.version']) || null; save(); }
    return;
  }
  let version = state.appVersion;
  const local = await localVersions().catch(() => []);
  if (!version || !local.includes(version)) version = local.sort((a, b) => (newer(a, b) ? -1 : 1))[0];
  if (!version && UPDATE_REPO) { const u = await checkUpdate(); version = u.latest; if (version) await pullImage(APP_IMAGE, version); }
  if (!version) { log(`Kein App-Image gefunden (${APP_IMAGE}:<version>). Bitte bauen oder UPDATE_REPO setzen.`); return; }
  log(`Lege App-Container an: ${APP_IMAGE}:${version}`);
  await createApp(version);
  state.appVersion = version; save();
}

// ---------- Updates ----------
async function checkUpdate() {
  const current = state.appVersion;
  let latest = null; let notes = ''; let source = 'lokal';
  if (UPDATE_REPO) {
    source = `github.com/${UPDATE_REPO}`;
    const r = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'casadu-supervisor' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Update-Server antwortet nicht (${r.status})`);
    const d = await r.json();
    latest = String(d.tag_name || '').replace(/^v/, ''); notes = String(d.body || '').slice(0, 4000);
  } else {
    latest = (await localVersions()).sort((a, b) => (newer(a, b) ? -1 : 1))[0] || current;
  }
  state.update = { current, latest, available: !!latest && newer(latest, current), notes, source, checkedAt: new Date().toISOString() };
  save();
  return state.update;
}

// ---------- Jobs (immer nur einer gleichzeitig) ----------
let job = null;
function runJob(type, fn) {
  if (job && job.state === 'läuft') throw Object.assign(new Error(`Es läuft bereits: ${job.type}`), { status: 409 });
  job = { id: crypto.randomUUID(), type, state: 'läuft', step: 'Start', startedAt: new Date().toISOString() };
  const step = (s) => { job.step = s; log(`[${type}] ${s}`); };
  (async () => {
    try { job.result = await fn(step); job.state = 'fertig'; } catch (e) { job.state = 'fehler'; job.error = e.message; log(`[${type}] Fehler:`, e.message); }
    job.finishedAt = new Date().toISOString();
    state.lastJob = job; save();
  })();
  return job;
}

async function update(version, step) {
  const target = version || (await checkUpdate()).latest;
  const from = state.appVersion;
  if (!target || !newer(target, from)) throw new Error('Kein neueres Update vorhanden');
  if (UPDATE_REPO) { step(`Lade Version ${target} herunter`); await pullImage(APP_IMAGE, target); }
  step('Sicherung vor dem Update');
  const backup = await createBackup('vor-update', step);
  step(`Starte Version ${target}`);
  const old = await inspect(APP_CONTAINER);
  const oldName = `${APP_CONTAINER}-alt`;
  await removeContainer(oldName);
  if (old) {
    await docker('POST', `/containers/${old.Id}/stop?t=20`).catch(() => {});
    await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(oldName)}`);
  }
  try {
    await createApp(target);
    step('Prüfe, ob die neue Version läuft');
    await waitHealthy(target);
  } catch (e) {
    step('Neue Version startet nicht – stelle alten Stand wieder her');
    await removeContainer(APP_CONTAINER).catch(() => {});
    await restoreDatabase(path.join(BACKUP_DIR, backup.id), step);
    if (old) {
      await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(APP_CONTAINER)}`);
      await docker('POST', `/containers/${old.Id}/start`);
    }
    throw new Error(`Update auf ${target} fehlgeschlagen und zurückgerollt: ${e.message}`);
  }
  await removeContainer(oldName).catch(() => {});
  state.appVersion = target;
  state.update = { ...(state.update || {}), current: target, available: false };
  save();
  return { from, to: target, backup: backup.id };
}

// ---------- Backups ----------
// Dateiname: casadu_2026-12-11_0300_v1.1.0_auto.sql.gz  (Inhalt: pg_dump, Daten bleiben verschlüsselt)
const BACKUP_RE = /^(?:casadu|zuhause)_(\d{4}-\d{2}-\d{2})_(\d{4})_v([\d.]+)_([a-z-]+)\.sql\.gz$/;

function listBackups() {
  return fs.readdirSync(BACKUP_DIR).filter((f) => BACKUP_RE.test(f)).map((f) => {
    const [, d, t, v, kind] = f.match(BACKUP_RE);
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { id: f, date: `${d}T${t.slice(0, 2)}:${t.slice(2)}`, version: v, kind, size: st.size };
  }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
}

function run(cmd, args, { input, output } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (c) => { err += c; });
    const tasks = [];
    if (input) tasks.push(pipeline(input, p.stdin));
    if (output) tasks.push(pipeline(p.stdout, output));
    p.on('error', reject);
    p.on('close', async (code) => {
      await Promise.allSettled(tasks);
      code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-3).join(' ') || `${cmd} Code ${code}`));
    });
  });
}

async function createBackup(kind = 'manuell', step = () => {}) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const local = new Date(now.toLocaleString('en-US', { timeZone: env.TZ || 'Europe/Berlin' }));
  let id = `casadu_${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}_${pad(local.getHours())}${pad(local.getMinutes())}_v${state.appVersion || '0.0.0'}_${kind}.sql.gz`;
  if (fs.existsSync(path.join(BACKUP_DIR, id))) id = id.replace(/_(\d{4})_/, (m, t) => `_${String(Number(t) + 1).padStart(4, '0')}_`);
  const file = path.join(BACKUP_DIR, id);
  step('Sichere Datenbank');
  await new Promise((resolve, reject) => {
    const p = spawn('pg_dump', ['--clean', '--if-exists', '--no-owner', '--no-privileges', DB_URL], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (c) => { err += c; });
    const done = pipeline(p.stdout, zlib.createGzip(), fs.createWriteStream(file, { mode: 0o600 }));
    p.on('close', async (code) => {
      try { await done; } catch (e) { return reject(e); }
      if (code !== 0) { fs.rmSync(file, { force: true }); return reject(new Error(`Sicherung fehlgeschlagen: ${err.trim()}`)); }
      resolve();
    });
  });
  prune();
  return listBackups().find((b) => b.id === id);
}

/** Alte automatische Sicherungen aufräumen (manuelle und hochgeladene bleiben) */
function prune() {
  const keep = Math.max(1, Number(state.settings.keep) || 7);
  for (const kind of ['auto', 'vor-update', 'vor-wiederherstellung']) {
    const list = listBackups().filter((b) => b.kind === kind);
    for (const b of list.slice(kind === 'auto' ? keep : 3)) fs.rmSync(path.join(BACKUP_DIR, b.id), { force: true });
  }
}

async function restoreDatabase(file, step) {
  step('Spiele Sicherung ein');
  await run('psql', ['-v', 'ON_ERROR_STOP=1', '--single-transaction', '-q', DB_URL], { input: fs.createReadStream(file).pipe(zlib.createGunzip()) });
}

async function restore(id, step) {
  const file = path.join(BACKUP_DIR, id);
  if (!BACKUP_RE.test(id) || !fs.existsSync(file)) throw new Error('Sicherung nicht gefunden');
  await createBackup('vor-wiederherstellung', step);
  step('Halte die App an');
  const c = await inspect(APP_CONTAINER);
  if (c) await docker('POST', `/containers/${c.Id}/stop?t=20`).catch(() => {});
  try {
    await restoreDatabase(file, step);
  } finally {
    step('Starte die App');
    if (c) await docker('POST', `/containers/${c.Id}/start`).catch(() => {});
  }
  await waitHealthy(null);
  return { restored: id };
}

// ---------- Zeitplan: tägliche Sicherung, optional automatische Updates ----------
async function tick() {
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: env.TZ || 'Europe/Berlin' }));
  const today = now.toISOString().slice(0, 10);
  if (now.getHours() !== Number(state.settings.backupHour) || state.lastAutoBackup === today || job?.state === 'läuft') return;
  state.lastAutoBackup = today; save();
  if (state.settings.autoBackup) runJob('Automatische Sicherung', (step) => createBackup('auto', step));
  if (state.settings.autoUpdate) {
    await sleep(60_000);
    const u = await checkUpdate().catch(() => null);
    if (u?.available && job?.state !== 'läuft') runJob(`Automatisches Update auf ${u.latest}`, (step) => update(u.latest, step));
  }
}

// ---------- HTTP-API (nur für die App) ----------
function send(res, code, data) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}
async function readJson(req) {
  let b = '';
  for await (const c of req) { b += c; if (b.length > 1e6) throw new Error('zu groß'); }
  return b ? JSON.parse(b) : {};
}
const authOk = (req) => {
  const h = String(req.headers.authorization || '');
  const a = Buffer.from(h); const b = Buffer.from(`Bearer ${TOKEN}`);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/health') return send(res, 200, { ok: true, version: VERSION });
    if (!authOk(req)) return send(res, 401, { error: 'Nicht erlaubt' });
    const m = req.method;
    let mt;
    if (m === 'GET' && p === '/status') {
      return send(res, 200, { supervisor: VERSION, app: await appStatus(), update: state.update, job: job || state.lastJob, settings: state.settings, backups: listBackups(), backupDir: BACKUP_DIR, updateSource: UPDATE_REPO ? `github.com/${UPDATE_REPO}` : 'lokal gebaute Images' });
    }
    if (m === 'POST' && p === '/update/check') return send(res, 200, await checkUpdate());
    if (m === 'POST' && p === '/update') { const b = await readJson(req); return send(res, 202, runJob(`Update${b.version ? ` auf ${b.version}` : ''}`, (step) => update(b.version, step))); }
    if (m === 'POST' && p === '/backups') return send(res, 202, runJob('Sicherung', (step) => createBackup('manuell', step)));
    if (m === 'POST' && p === '/backups/upload') {
      const id = `casadu_${new Date().toISOString().slice(0, 10)}_${new Date().toTimeString().slice(0, 5).replace(':', '')}_v0.0.0_hochgeladen.sql.gz`;
      const file = path.join(BACKUP_DIR, id);
      await pipeline(req, fs.createWriteStream(file, { mode: 0o600 }));
      const head = fs.readFileSync(file).subarray(0, 2);
      if (head[0] !== 0x1f || head[1] !== 0x8b) { fs.rmSync(file); return send(res, 400, { error: 'Keine gültige Sicherung (.sql.gz)' }); }
      return send(res, 200, { id });
    }
    if ((mt = p.match(/^\/backups\/([^/]+)\/restore$/)) && m === 'POST') return send(res, 202, runJob('Wiederherstellung', (step) => restore(decodeURIComponent(mt[1]), step)));
    if ((mt = p.match(/^\/backups\/([^/]+)\/download$/)) && m === 'GET') {
      const id = decodeURIComponent(mt[1]);
      if (!BACKUP_RE.test(id) || !fs.existsSync(path.join(BACKUP_DIR, id))) return send(res, 404, { error: 'Nicht gefunden' });
      res.writeHead(200, { 'content-type': 'application/gzip' });
      return pipeline(fs.createReadStream(path.join(BACKUP_DIR, id)), res);
    }
    if ((mt = p.match(/^\/backups\/([^/]+)$/)) && m === 'DELETE') {
      const id = decodeURIComponent(mt[1]);
      if (!BACKUP_RE.test(id)) return send(res, 400, { error: 'Ungültig' });
      fs.rmSync(path.join(BACKUP_DIR, id), { force: true });
      return send(res, 200, { ok: true });
    }
    if (m === 'PUT' && p === '/settings') {
      const b = await readJson(req);
      const s = state.settings;
      if (b.backupHour !== undefined) s.backupHour = Math.min(23, Math.max(0, parseInt(b.backupHour, 10) || 0));
      if (b.keep !== undefined) s.keep = Math.min(60, Math.max(1, parseInt(b.keep, 10) || 7));
      if (b.autoUpdate !== undefined) s.autoUpdate = !!b.autoUpdate;
      if (b.autoBackup !== undefined) s.autoBackup = !!b.autoBackup;
      save();
      return send(res, 200, s);
    }
    send(res, 404, { error: 'Unbekannt' });
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, LISTEN, async () => {
  log(`Casadu-Supervisor ${VERSION} auf ${LISTEN}:${PORT} – App-Image ${APP_IMAGE}, Netz ${APP_NETWORK}, Updates: ${UPDATE_REPO || 'lokal'}`);
  for (let i = 0; i < 30; i++) {
    try { await ensureApp(); break; } catch (e) { log('Warte auf Docker/Datenbank:', e.message); await sleep(5000); }
  }
  checkUpdate().catch(() => {});
  setInterval(() => tick().catch((e) => log('Zeitplan:', e.message)), 60_000);
  setInterval(() => checkUpdate().catch(() => {}), 6 * 3600_000);
});
