import { useEffect, useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import { get } from '../lib/api.js';

const KEY = 'calendar-hidden';
const load = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return new Set(); } };

/**
 * Welche Kalender angezeigt werden (pro Gerät gemerkt, gilt für Kalender und Termine).
 * extra: feste Einträge wie casadu oder Aufgaben, dazu kommen alle verbundenen Kalender.
 */
export function useCalendarFilter(extra = []) {
  const [hidden, setHidden] = useState(load);
  const [sources, setSources] = useState([]);
  useEffect(() => { get('/api/calendar/sources').then((s) => setSources(s.map((x) => ({ key: x.id, name: x.name, color: x.color })))).catch(() => {}); }, []);
  const store = (set) => { localStorage.setItem(KEY, JSON.stringify([...set])); setHidden(new Set(set)); };
  const calendars = [...extra, ...sources];
  const visible = (it) => {
    const keys = it.calendars || (it.calendar ? [it.calendar.key] : []);
    return !keys.length || keys.some((k) => !hidden.has(k));
  };
  return { calendars, hidden, visible, store };
}

/** Eine Zeile mit Kalendern zum An-/Abwählen (seitlich wischbar). Farbe = Herkunft der Termine. */
export function CalendarChips({ filter, className = 'mb-4' }) {
  const { calendars, hidden, store } = filter;
  if (calendars.length < 2) return null;
  const allOn = calendars.every((c) => !hidden.has(c.key));
  const toggle = (k) => { const n = new Set(hidden); if (n.has(k)) n.delete(k); else n.add(k); if (calendars.every((c) => n.has(c.key))) return; store(n); };
  return (
    <div className={`no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0 ${className}`}>
      <button type="button" onClick={() => store(new Set())} className={`pill ${allOn ? 'pill-on' : ''}`}>Alle</button>
      {calendars.map((c) => {
        const on = !hidden.has(c.key);
        return (
          <button key={c.key} type="button" onClick={() => toggle(c.key)} onDoubleClick={() => store(new Set(calendars.filter((x) => x.key !== c.key).map((x) => x.key)))}
            title="Tippen: ein/aus · Doppeltippen: nur diesen" className={`pill ${on ? '' : 'opacity-45'}`}>
            <span className="grid h-3.5 w-3.5 place-items-center rounded-full" style={{ background: c.color }}>{on && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} />}</span>
            <span className="max-w-[12rem] truncate">{c.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Filter-Symbol (neben dem Sortieren); Punkt = es ist gerade etwas ausgefiltert */
export function FilterButton({ open, onClick, active }) {
  return (
    <button type="button" onClick={onClick} title="Filter" aria-expanded={open}
      className={`icon-btn relative ${open ? '!text-accent' : ''}`}>
      <ListFilter className="h-4 w-4" />
      {active && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" />}
    </button>
  );
}
