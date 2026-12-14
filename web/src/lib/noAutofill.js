import { useEffect } from 'react';

// Browser-Autofill und Passwortmanager innerhalb der App abschalten (nicht auf Login/Einrichtung/Einladung).
// Chrome ignoriert autocomplete="off" bei Passwortfeldern, dort hilft nur "new-password".
const SKIP = new Set(['checkbox', 'radio', 'file', 'range', 'color', 'hidden', 'submit', 'button']);

function mark(el) {
  if (el.dataset.noAutofill || SKIP.has(el.type)) return;
  el.dataset.noAutofill = '1';
  el.setAttribute('autocomplete', el.type === 'password' ? 'new-password' : 'off');
  el.setAttribute('data-1p-ignore', '');
  el.setAttribute('data-lpignore', 'true');
  el.setAttribute('data-bwignore', 'true');
  el.setAttribute('data-form-type', 'other');
}

function scan(root) {
  if (root.nodeType !== 1) return;
  if (root.matches('input, textarea')) mark(root);
  root.querySelectorAll?.('input, textarea').forEach(mark);
  if (root.tagName === 'FORM') root.setAttribute('autocomplete', 'off');
  root.querySelectorAll?.('form').forEach((f) => f.setAttribute('autocomplete', 'off'));
}

export function useNoAutofill() {
  useEffect(() => {
    scan(document.body);
    const obs = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') { delete m.target.dataset.noAutofill; mark(m.target); }
        else m.addedNodes.forEach(scan);
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] });
    return () => obs.disconnect();
  }, []);
}
