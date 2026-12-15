import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2, X } from 'lucide-react';

// Ein Eintrag (Aufgabe, Termin, Artikel, Buchung …) als volle Seite, überall gleich aufgebaut wie ein Rezept:
//   Ansehen:    oben rechts Bearbeiten und Löschen, oben links zurück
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
export const CloseButton = (p) => <button type="button" className="icon-btn" title="Schließen" aria-label="Schließen" {...p}><X className="h-[18px] w-[18px]" /></button>;

/** Kopf eines Eintrags: Titel links, Kreisknöpfe rechts */
export function EntryHead({ title, icon, below, strike, children }) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon}
        <div className="min-w-0">
          <h1 className={`text-2xl font-bold [overflow-wrap:anywhere] sm:text-3xl ${strike ? 'text-muted line-through' : ''}`}>{title}</h1>
          {below}
        </div>
      </div>
      <div className="btn-row">{children}</div>
    </div>
  );
}

export default function EntryPage({ title, icon, below, strike, back = 'Zurück', editing = false, onClose, onEdit, onDelete, children }) {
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

  const slot = document.getElementById('entry-slot');
  if (!slot) return null;
  return createPortal(
    <div ref={box} data-entry className="fixed inset-x-0 bottom-0 top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-20 overflow-y-auto overscroll-contain bg-canvas px-4 pb-28 pt-5 sm:px-6 lg:absolute lg:inset-0 lg:z-10 lg:px-8 lg:pb-10 lg:pt-7">
      <div className="mx-auto max-w-2xl">
        {!editing && <button type="button" onClick={onClose} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" /> {back}</button>}
        <EntryHead title={title} icon={icon} below={below} strike={strike}>
          {!editing && onEdit && <EditButton onClick={onEdit} />}
          {onDelete && <DeleteButton onClick={onDelete} />}
          {editing && <CloseButton onClick={onClose} />}
        </EntryHead>
        <div className={`card ${editing ? 'p-5' : 'px-5 py-2.5'}`}>{children}</div>
      </div>
    </div>,
    slot,
  );
}
