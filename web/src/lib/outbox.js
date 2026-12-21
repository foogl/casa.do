import { api, ApiError } from './api.js';
import { notifyLocal } from './live.js';

// Offline-Warteschlange für „Abhaken“-Aktionen (Einkauf, To-dos, Aufgaben).
// Eine Aktion wird sofort lokal gespeichert (localStorage), dann gesendet und bei schlechter oder fehlender
// Verbindung wiederholt, bis der Server sie bestätigt hat. Bis dahin legen die Listen den vorgemerkten Zustand
// über die Serverdaten (overlay), damit nichts „zurückspringt“.

const STORE = 'casadu.outbox.v1';
const TIMEOUT_MS = 15000;
const RETRY_MS = 20000;

let queue = read();
let flushing = false;
let inflight = null;
let timer = null;
const callbacks = new Map(); // opId -> Ergebnis-Funktion (nur im Speicher)

function read() {
  try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; }
}
function persist() {
  try { localStorage.setItem(STORE, JSON.stringify(queue)); } catch { /* Speicher voll/gesperrt: Queue bleibt im Speicher */ }
}

/** Zustand der zuletzt vorgemerkten, noch nicht bestätigten Aktion für diesen Schlüssel (oder null) */
export function pending(key) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].key === key) return queue[i];
  return null;
}

/** Liste aus dem Server mit vorgemerkten Zuständen überlagern: apply(eintrag, meta) -> neuer Eintrag */
export function overlay(list, prefix, apply) {
  if (!queue.length) return list;
  return list.map((x) => {
    const p = pending(`${prefix}:${x.id}`);
    return p ? apply(x, p.meta || {}) : x;
  });
}

/**
 * Aktion vormerken und senden. Mehrere noch nicht gesendete Aktionen mit gleichem key werden zusammengefasst
 * (der letzte Stand gilt). onResult bekommt die Antwort des Servers, sobald sie da ist.
 */
export function enqueue({ key, method = 'POST', path, body, topic, meta, onResult }) {
  const id = (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  queue = queue.filter((e) => e.key !== key || e.id === inflight);
  queue.push({ id, key, method, path, body: { ...(body || {}), opId: id }, topic, meta });
  if (onResult) callbacks.set(id, onResult);
  persist();
  flush();
}

const permanent = (e) => e instanceof ApiError && [400, 404, 409, 410, 422].includes(e.status);

/** Wartende Aktionen der Reihe nach senden; bei Netzproblemen später erneut versuchen */
export async function flush() {
  if (flushing || !queue.length) return;
  flushing = true;
  const topics = new Set();
  try {
    while (queue.length) {
      const e = queue[0];
      inflight = e.id;
      let result = null;
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
        try { result = await api(e.path, { method: e.method, body: e.body, signal: ctl.signal }); } finally { clearTimeout(t); }
      } catch (err) {
        // 400/404/…: Server lehnt endgültig ab (z. B. Eintrag gelöscht) → verwerfen. Sonst bleibt sie in der Queue.
        if (!permanent(err)) break;
      }
      queue = queue.filter((x) => x.id !== e.id);
      persist();
      topics.add(e.topic);
      const cb = callbacks.get(e.id);
      callbacks.delete(e.id);
      if (cb && result) { try { cb(result); } catch { /* egal */ } }
    }
  } finally {
    flushing = false;
    inflight = null;
    clearTimeout(timer);
    timer = queue.length ? setTimeout(flush, RETRY_MS) : null;
  }
  // Listen neu laden, sobald der Server den aktuellen Stand hat (auch bei verworfenen Aktionen)
  if (topics.size && !queue.length) notifyLocal(...[...topics].filter(Boolean));
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });
  setTimeout(flush, 500); // Reste von einer früheren Sitzung beim Start nachsenden
}
