import { useEffect, useState } from 'react';
import { get } from './api.js';

// Update-Hinweis in der Android-App: vergleicht die installierte Version mit der, die dieses casadu bereitstellt.
// Ab App 1.1.0 lädt und installiert die App selbst (Capacitor-Plugin AppUpdate), ältere brauchen einmal den Browser.
const LATER = 'app-update-later';
const CHECK_EVERY = 30 * 60000;
const RUNNING = ['downloading', 'permission'];

export const appVersion = typeof navigator === 'undefined' ? null : (navigator.userAgent.match(/casadu-android\/([\d.]+)/) || [])[1] || null;
const plugin = () => window.Capacitor?.Plugins?.AppUpdate;

/** Ist Version a neuer als b? */
export function isNewer(a, b) {
  const [x, y] = [a, b].map((v) => String(v || '0').split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

let state = { info: null, native: null };
let checkedAt = 0;
let timer = null;
const listeners = new Set();
const set = (p) => { state = { ...state, ...p }; listeners.forEach((f) => f()); };

async function check() {
  if (!appVersion || document.visibilityState !== 'visible') return;
  if (plugin()) poll();
  if (Date.now() - checkedAt < CHECK_EVERY) return;
  checkedAt = Date.now();
  try { set({ info: await get('/api/app/android') }); } catch { checkedAt = 0; }
}

/** Stand der App holen, während des Ladens laufend */
async function poll() {
  clearTimeout(timer);
  try {
    const native = await plugin().getState();
    set({ native });
    if (RUNNING.includes(native.phase)) { clearTimeout(timer); timer = setTimeout(poll, 400); }
  } catch { /* nächster Versuch beim nächsten Öffnen */ }
}

function postponed(version) {
  try { const l = JSON.parse(localStorage.getItem(LATER)); return l?.version === version && l.until > Date.now(); } catch { return false; }
}

export function useAppUpdate() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    check();
    document.addEventListener('visibilitychange', check);
    return () => { listeners.delete(f); document.removeEventListener('visibilitychange', check); };
  }, []);
  const { info, native } = state;
  const available = !!(appVersion && info?.available && isNewer(info.version, appVersion));
  return {
    available,
    version: info?.version,
    size: info?.size,
    canUpdate: !!plugin(),
    source: native?.source || 'direct',
    phase: native?.phase || 'idle',
    percent: native?.percent || 0,
    error: native?.error || '',
    postponed: available && postponed(info.version),
    async start() {
      try { set({ native: await plugin().start() }); poll(); } catch (e) { set({ native: { ...state.native, phase: 'error', error: e?.message || 'Das Update lässt sich nicht starten.' } }); }
    },
    /** Drei Tage Ruhe, eine noch neuere Version meldet sich trotzdem */
    later() { localStorage.setItem(LATER, JSON.stringify({ version: info.version, until: Date.now() + 3 * 86400000 })); set({}); },
  };
}
