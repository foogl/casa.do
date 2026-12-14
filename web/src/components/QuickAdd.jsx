import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownUp, Check, ChevronDown, Plus, Sparkles } from 'lucide-react';
import { useAssistant, useAiStatus } from './Assistant.jsx';
import { Spinner, Switch } from './ui.jsx';

/** Aufklappmenü, schließt bei Klick daneben */
export function Popover({ trigger, children, align = 'left', width = 'w-56', open: controlled, onOpenChange }) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (v) => { setOwn(v); onOpenChange?.(v); };
  const ref = useRef(null);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target) && !menuRef.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Menü fest am Bildschirm positionieren (per Portal), damit es auch aus einer waagerecht scrollenden Zeile heraus nicht abgeschnitten wird
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!open) { setPos(null); return undefined; }
    const place = () => {
      const t = ref.current?.getBoundingClientRect();
      const m = menuRef.current;
      if (!t || !m) return;
      const w = m.offsetWidth, h = m.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
      let left = align === 'right' ? t.right - w : t.left;
      left = Math.max(8, Math.min(left, vw - w - 8));
      let top = t.bottom + 6;
      if (top + h > vh - 8 && t.top - h - 6 > 8) top = t.top - h - 6;
      setPos({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, align]);
  return (
    <div ref={ref} className="relative shrink-0">
      {trigger({ open, toggle: () => setOpen(!open) })}
      {open && createPortal(
        <div ref={menuRef} data-popover tabIndex={-1} style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}
          className={`fixed z-50 max-h-[70vh] outline-none overflow-y-auto ${width} max-w-[calc(100vw-1rem)] rounded-xl border border-line bg-surface p-1.5 shadow-xl`}>
          {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
        </div>,
        document.body,
      )}
    </div>
  );
}

export function MenuItem({ active, icon: Icon, children, onClick, hint }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition hover:bg-sunken ${active ? 'text-accent' : ''}`}>
      {Icon && <Icon className="h-4 w-4 shrink-0 text-muted" />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="text-xs text-muted">{hint}</span>}
      {active && <Check className="h-4 w-4" />}
    </button>
  );
}

export const MenuLabel = ({ children }) => <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">{children}</div>;

/** Kleiner Auswahl-Knopf im Kontextmenü unter dem Eingabefeld */
export function PillMenu({ icon: Icon, label, active, options, value, onChange, children, width }) {
  return (
    <Popover width={width} trigger={({ toggle, open }) => (
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={toggle} className={`pill ${active || open ? 'pill-on' : ''}`}>
        {Icon && <Icon className="h-3.5 w-3.5" />}{label}<ChevronDown className="h-3 w-3 opacity-60" />
      </button>
    )}>
      {({ close }) => (
        <>
          {options?.map((o) => (
            <MenuItem key={String(o.value)} icon={o.icon} hint={o.hint} active={o.value === value} onClick={() => { onChange(o.value); close(); }}>{o.label}</MenuItem>
          ))}
          {children?.({ close })}
        </>
      )}
    </Popover>
  );
}

/**
 * Eingabe oben auf jeder Seite: Text + KI-Knopf + Hinzufügen.
 * Darunter erscheint beim Tippen ein Kontextmenü (options), z. B. Datum, Person, Kategorie.
 */
export function QuickAdd({ value, onChange, onSubmit, placeholder, options, dropdown, busy, inputRef, onKeyDown, aiHint, alwaysShowOptions = false }) {
  const ai = useAiStatus();
  const { openAssistant } = useAssistant();
  const [focus, setFocus] = useState(false);
  const localRef = useRef(null);
  const ref = inputRef || localRef;
  const showOptions = options && (alwaysShowOptions || focus || value.trim());
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) onSubmit(); }} className="card mb-4 p-1.5" onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && !e.relatedTarget?.closest?.('[data-popover]')) setTimeout(() => setFocus(false), 120); }}>
      <div className="flex items-center gap-1.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center text-success"><Plus className="h-5 w-5" /></span>
        <input ref={ref} className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-muted" placeholder={placeholder} value={value} autoComplete="off"
          onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} enterKeyHint="done" />
        {ai?.enabled && (
          <button type="button" title={aiHint || 'Mit KI ausfüllen'} onMouseDown={(e) => e.preventDefault()} onClick={() => { openAssistant(value.trim()); onChange(''); }}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-accent transition hover:bg-accent-soft">
            <Sparkles className="h-4 w-4" /><span className="hidden sm:inline">KI</span>
          </button>
        )}
        <button className="btn-add h-8 w-8 shrink-0 !rounded-lg !p-0 sm:h-9 sm:w-auto sm:!px-3" disabled={!value.trim() || busy} aria-label="Hinzufügen">{busy ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />}<span className="hidden sm:inline">Hinzufügen</span></button>
      </div>
      {dropdown || (showOptions && <div className="no-scrollbar mt-1.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-line px-1.5 pb-1 pt-2">{options}</div>)}
    </form>
  );
}

/** Ansicht: sortieren und gruppieren (pro Bereich gespeichert) */
export function useViewPrefs(key, defaults) {
  const [v, setV] = useState(() => { try { return { ...defaults, ...JSON.parse(localStorage.getItem(`view:${key}`) || '{}') }; } catch { return defaults; } });
  const set = (patch) => setV((cur) => { const n = { ...cur, ...patch }; localStorage.setItem(`view:${key}`, JSON.stringify(n)); return n; });
  return [v, set];
}

export function ViewMenu({ prefs, setPrefs, sorts, groups }) {
  return (
    <Popover align="right" width="w-60" trigger={({ toggle, open }) => (
      <button type="button" onClick={toggle} className={`icon-btn ${open ? '!text-accent' : ''}`} title="Sortieren & gruppieren"><ArrowDownUp className="h-4 w-4" /></button>
    )}>
      <MenuLabel>Sortieren nach</MenuLabel>
      {sorts.map(([k, l]) => <MenuItem key={k} active={prefs.sort === k} onClick={() => setPrefs({ sort: k })}>{l}</MenuItem>)}
      {groups?.length > 0 && (
        <>
          <div className="my-1.5 border-t border-line" />
          <button type="button" onClick={() => setPrefs({ group: !prefs.group })} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-sm hover:bg-sunken">
            Gruppieren <Switch checked={prefs.group} />
          </button>
          {prefs.group && groups.length > 1 && groups.map(([k, l]) => <MenuItem key={k} active={prefs.groupBy === k} onClick={() => setPrefs({ groupBy: k })}>nach {l}</MenuItem>)}
        </>
      )}
    </Popover>
  );
}

/** Liste nach Feld gruppieren, Reihenfolge der Gruppen über order() */
export function groupList(items, keyOf, order = () => 0) {
  const m = new Map();
  for (const it of items) { const k = keyOf(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
  return [...m.entries()].sort((a, b) => order(a[0]) - order(b[0]));
}
