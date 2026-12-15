import { useEffect, useRef, useState } from 'react';
import { CircleHelp, PencilLine, Trash2, TriangleAlert } from 'lucide-react';

// Eigene Rückfragen und Hinweise im App-Design statt confirm/alert/prompt des Browsers.
// Aufruf von überall: await askConfirm({ … }) → true/false, await askText({ … }) → Text oder null, showAlert(text)
let queue = [];
let notify = () => {};
let lastId = 0;

const open = (d) => new Promise((resolve) => { queue = [...queue, { ...d, id: ++lastId, resolve }]; notify(queue); });

/** Rückfrage. danger = rot, für Löschen und Entfernen */
export const askConfirm = ({ title, text, ok = 'OK', danger = false, icon }) => open({ kind: 'confirm', title, text, ok, danger, icon: icon || (danger ? Trash2 : CircleHelp) });
export const askDelete = (title, text, ok = 'Löschen') => askConfirm({ title, text, ok, danger: true });
/** Eingabe eines kurzen Textes */
export const askText = ({ title, label, ok = 'Speichern', maxLength = 100 }) => open({ kind: 'text', title, label, ok, maxLength, icon: PencilLine });
/** Fehlermeldung mit einem Knopf */
export const showAlert = (text) => open({ kind: 'alert', title: 'Das hat nicht geklappt', text, ok: 'OK', icon: TriangleAlert });

/** Nach dem Schließen kurz keine Klicks annehmen, sonst trifft ein Doppeltipp den Knopf unter dem Dialog */
function swallowClicks() {
  const stop = (e) => { if (e.isTrusted) { e.preventDefault(); e.stopPropagation(); } };
  window.addEventListener('click', stop, true);
  setTimeout(() => window.removeEventListener('click', stop, true), 300);
}

/** Einmal ganz außen in der App eingebunden, zeigt immer den ältesten offenen Dialog */
export function DialogHost() {
  const [list, setList] = useState(queue);
  useEffect(() => { notify = setList; setList(queue); return () => { notify = () => {}; }; }, []);
  const d = list[0];
  if (!d) return null;
  const close = (result) => {
    if (queue[0] !== d) return; // Doppeltipp
    queue = queue.slice(1);
    notify(queue);
    swallowClicks();
    d.resolve(result);
  };
  return <Dialog key={d.id} d={d} close={close} />;
}

function Dialog({ d, close }) {
  const [text, setText] = useState('');
  const box = useRef(null);
  const shownAt = useRef(Date.now());
  const closeRef = useRef(close);
  closeRef.current = close;
  const cancel = () => closeRef.current(d.kind === 'text' ? null : false);

  useEffect(() => {
    const before = document.activeElement;
    box.current?.querySelector('[data-focus]')?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        // nur diesen Dialog schließen, nicht auch das Fenster darunter
        e.preventDefault(); e.stopImmediatePropagation(); cancel();
      } else if (e.key === 'Tab') {
        const els = [...box.current.querySelectorAll('button:not(:disabled), input')];
        const i = els.indexOf(document.activeElement);
        e.preventDefault();
        els[(i + (e.shiftKey ? -1 : 1) + els.length) % els.length]?.focus();
      }
    };
    const onBack = () => cancel();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('popstate', onBack);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('popstate', onBack);
      if (before?.isConnected) before.focus?.({ preventScroll: true });
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e) => {
    e.preventDefault();
    if (d.kind !== 'text') close(true);
    else if (text.trim()) close(text.trim());
  };
  const red = d.danger || d.kind === 'alert';
  const Icon = d.icon;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onClick={(e) => { if (e.target === e.currentTarget && Date.now() - shownAt.current > 350) cancel(); }}>
      <form ref={box} onSubmit={submit} role={d.kind === 'text' ? 'dialog' : 'alertdialog'} aria-modal="true" aria-labelledby="dialog-title" aria-describedby={d.text ? 'dialog-text' : undefined}
        className="card max-h-[90dvh] w-full max-w-sm overflow-y-auto p-5 shadow-2xl">
        <div className="flex items-start gap-3.5">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${red ? 'bg-danger/10 text-danger' : 'bg-accent-soft text-accent'}`}><Icon className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1 self-center">
            <h2 id="dialog-title" className="font-semibold [overflow-wrap:anywhere]">{d.title}</h2>
            {d.text && <p id="dialog-text" className="mt-1 whitespace-pre-line text-sm text-muted [overflow-wrap:anywhere]">{d.text}</p>}
          </div>
        </div>
        {d.kind === 'text' && <input data-focus className="input mt-4" aria-label={d.label} placeholder={d.label} maxLength={d.maxLength} value={text} onChange={(e) => setText(e.target.value)} />}
        <div className="mt-5 flex gap-2">
          {d.kind !== 'alert' && <button type="button" className="btn-ghost flex-1" data-focus={d.danger || undefined} onClick={cancel}>Abbrechen</button>}
          <button type="submit" className={`flex-1 ${d.danger ? 'btn bg-danger text-white hover:brightness-110' : 'btn-primary'}`} data-focus={(!d.danger && d.kind !== 'text') || undefined} disabled={d.kind === 'text' && !text.trim()}>{d.ok}</button>
        </div>
      </form>
    </div>
  );
}
