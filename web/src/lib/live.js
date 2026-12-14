import { useEffect, useRef } from 'react';

// Eine gemeinsame Verbindung für Live-Updates (Server-Sent Events)
let source = null;
const listeners = new Set();

function ensure() {
  // nach dem Zurückkehren in die App (Handy) kann die Verbindung tot sein → neu aufbauen
  if (source && source.readyState === 2) { source.close(); source = null; }
  if (source) return;
  source = new EventSource('/api/live', { withCredentials: true });
  source.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      listeners.forEach((fn) => fn(msg));
    } catch { /* ignorieren */ }
  };
}

/** Bereiche auf diesem Gerät neu laden lassen (z. B. nach einem Abgleich), unabhängig von der Live-Verbindung */
export function notifyLocal(...topics) {
  ensure();
  for (const topic of topics) listeners.forEach((fn) => fn({ topic, at: Date.now() }));
}

/** Ruft reload() auf, wenn sich topic (z. B. 'shopping') auf einem anderen Gerät ändert. */
export function useLive(topic, reload) {
  const ref = useRef(reload);
  ref.current = reload;
  useEffect(() => {
    ensure();
    let t = null;
    const fn = (msg) => {
      if (msg.topic !== topic) return;
      clearTimeout(t);
      t = setTimeout(() => ref.current?.(), 150);
    };
    listeners.add(fn);
    const onFocus = () => ref.current?.();
    window.addEventListener('focus', onFocus);
    return () => { listeners.delete(fn); window.removeEventListener('focus', onFocus); clearTimeout(t); };
  }, [topic]);
}
