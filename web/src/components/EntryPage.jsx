import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, Check, FileText, Pencil, Trash2, Undo2, X } from 'lucide-react';

// Ein Eintrag (Aufgabe, Termin, Artikel, Buchung …) als volle Seite, überall gleich aufgebaut wie ein Rezept:
//   Ansehen:    oben eine Zeile runder Knöpfe (links Zurück, rechts Bearbeiten und Löschen), darunter die Karte:
//               erste Zeile ist der Name des Eintrags, danach die Details (DetailRow)
//   Bearbeiten: oben rechts Löschen und X, unten Speichern (im Formular)

/* Zurück-Taste: ein offener Eintrag verhält sich wie eine eigene Seite. Dafür liegt genau ein Schritt im Verlauf. */
const stack = [];
const sync = (ms = 0) => setTimeout(() => {
  const has = window.history.state?.entry;
  if (stack.length && !has) window.history.pushState({ ...window.history.state, entry: true }, '');
  else if (!stack.length && has) window.history.back();
}, ms);
window.addEventListener('popstate', (e) => {
  if (!stack.length) { if (e.state?.entry) window.history.back(); return; } // leerer Schritt von vorhin
  // Rückfrage offen: die schließt sich selbst, der Eintrag bleibt
  if (!document.querySelector('[role="alertdialog"],[role="dialog"]')) stack.at(-1).current();
  sync(60);
});

export const EditButton = (p) => <button type="button" className="icon-btn" title="Bearbeiten" aria-label="Bearbeiten" {...p}><Pencil className="h-[18px] w-[18px]" /></button>;
export const DeleteButton = (p) => <button type="button" className="icon-btn !text-danger" title="Löschen" aria-label="Löschen" {...p}><Trash2 className="h-[18px] w-[18px]" /></button>;
/** Erledigen direkt in der Leseansicht. done: ist erledigt; canUndo: lässt sich wieder öffnen */
export const DoneButton = ({ done, canUndo = false, onClick }) => (
  <button type="button" className={`${done && canUndo ? 'btn-ghost' : done ? 'btn bg-success text-white' : 'btn-add'} w-full`} disabled={done && !canUndo} onClick={onClick}>
    {done && canUndo ? <><Undo2 className="h-4 w-4" />Wieder öffnen</> : <><Check className="h-4 w-4" strokeWidth={2.5} />{done ? 'Erledigt' : 'Erledigen'}</>}
  </button>
);
export const CloseButton = (p) => <button type="button" className="icon-btn" title="Schließen" aria-label="Schließen" {...p}><X className="h-[18px] w-[18px]" /></button>;

export const BackButton = ({ label = 'Zurück', ...p }) => <button type="button" className="icon-btn" title={label} aria-label={label} {...p}><ArrowLeft className="h-[18px] w-[18px]" /></button>;

/** Kopfzeile: links Zurück und/oder Überschrift, rechts Kreisknöpfe, alles auf einer Linie */
export function EntryHead({ title, onBack, back, children }) {
  return (
    <div className="mb-4 flex min-h-10 items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {onBack && <BackButton onClick={onBack} label={back} />}
        {title && <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl">{title}</h1>}
      </div>
      <div className="btn-row">{children}</div>
    </div>
  );
}

/** action: Hauptaktion der Leseansicht unter der Karte (z. B. DoneButton)
 *  heading: der Titel ist eine Überschrift (z. B. „Kategorien & Limits“) und kein Name eines Eintrags */
export default function EntryPage({ title, icon, strike, heading = false, back = 'Zurück', editing = false, onClose, onEdit, onDelete, action, children }) {
  const loc = useLocation();
  const box = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    stack.push(close);
    sync();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest?.('header') && !document.querySelector('[data-popover]')) close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stack.splice(stack.indexOf(close), 1);
      sync();
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  useEffect(() => { box.current?.scrollTo(0, 0); }, [editing]);

  // Tippt jemand in der Navigation auf denselben Bereich, soll der Eintrag zugehen
  const key = useRef({ first: true, key: window.history.state?.key });
  const leave = useRef(null);
  leave.current = onClose;
  useEffect(() => {
    if (key.current.first) { key.current.first = false; return; }
    if (loc.key !== key.current.key) leave.current();
  }, [loc.key]);

  const inCard = !editing && !heading;
  const slot = document.getElementById('entry-slot');
  if (!slot) return null;
  return createPortal(
    <div ref={box} data-entry className="fixed inset-x-0 bottom-0 top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-20 overflow-y-auto overscroll-contain bg-canvas px-4 pb-28 pt-5 sm:px-6 lg:absolute lg:inset-0 lg:z-10 lg:px-8 lg:pb-10 lg:pt-7">
      <div className="mx-auto max-w-2xl">
        <EntryHead title={inCard ? null : title} onBack={!editing && onClose} back={back}>
          {!editing && onEdit && <EditButton onClick={onEdit} />}
          {onDelete && <DeleteButton onClick={onDelete} />}
          {editing && <CloseButton onClick={onClose} />}
        </EntryHead>
        <div className={`card ${editing ? 'p-5' : 'px-5 py-2.5'}`}>
          {inCard ? (
            <div className="rows">
              <div className="flex items-start gap-3 py-2.5">
                <span className="mt-1 grid h-4 w-4 shrink-0 place-items-center text-muted">{icon || <FileText className="h-4 w-4" />}</span>
                <h1 className={`min-w-0 flex-1 text-base font-semibold [overflow-wrap:anywhere] ${strike ? 'text-muted line-through' : ''}`}>{title}</h1>
              </div>
              <div>{children}</div>
            </div>
          ) : children}
        </div>
        {!editing && action && <div className="mt-4">{action}</div>}
      </div>
    </div>,
    slot,
  );
}
