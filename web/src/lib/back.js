import { useLocation, useNavigate } from 'react-router-dom';

/** Ein Schritt zurück im Verlauf. Wurde die Seite direkt geöffnet (Widget, Benachrichtigung, Link), geht es zu fallback. */
export function useBack(fallback = '/') {
  const nav = useNavigate();
  const { key } = useLocation();
  return () => (key === 'default' ? nav(fallback, { replace: true }) : nav(-1));
}
