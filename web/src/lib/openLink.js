import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Direktlinks auf einzelne Einträge (Widget, Benachrichtigungen, Suche, Dashboard):
//   /aufgaben?aufgabe=<id> · /aufgaben?todo=<id> · /kalender?termin=<id>&tag=JJJJ-MM-TT · /essensplan?gericht=<id>&tag=…

/** Ruft open(id, tag) auf, sobald ?<key>=<id> in der Adresse steht, und nimmt die Angabe danach wieder heraus. */
export function useOpenLink(key, open) {
  const loc = useLocation();
  const nav = useNavigate();
  const id = new URLSearchParams(loc.search).get(key);
  const ref = useRef(open);
  ref.current = open;
  useEffect(() => {
    if (!id) return;
    const p = new URLSearchParams(loc.search);
    const tag = p.get('tag');
    p.delete(key); p.delete('tag');
    nav({ pathname: loc.pathname, search: p.toString(), hash: loc.hash }, { replace: true });
    ref.current(id, /^\d{4}-\d{2}-\d{2}$/.test(tag || '') ? tag : null);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
}
