import { useEffect, useRef } from 'react';

// Eine gemeinsame Verbindung für Live-Updates (Server-Sent Events)
let source = null;
const listeners = new Set();

function ensure() {
  if (source) return;
  source = new EventSource('/api/live', { withCredentials: true });
  source.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      listeners.forEach((fn) => fn(msg));
    } catch { /* ignorieren */ }
  };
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
