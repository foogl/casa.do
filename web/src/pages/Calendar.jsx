import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Link2, MapPin, Plus } from 'lucide-react';
import { get } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { useOpenLink } from '../lib/openLink.js';
import { PageHeader } from '../components/ui.jsx';
import EventModal, { fromEvent, newEventFor } from '../components/EventModal.jsx';
import CalendarConnect from '../components/CalendarConnect.jsx';
import AssistantButton from '../components/Assistant.jsx';
import { CalendarChips, FilterButton, useCalendarFilter } from '../components/CalendarFilter.jsx';

const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Liegt ein Eintrag (auch mehrtägig) an diesem Tag? */
function onDay(item, day) {
  const s = new Date(item.start);
  const e = new Date(item.end);
  const ds = dayStart(day);
  const de = new Date(+ds + 86400000);
  return s < de && e > ds && !(item.allDay && +e === +ds);
}

const timeLabel = (it) => (it.allDay ? 'ganztägig' : `${new Date(it.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} – ${new Date(it.end).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`);

export function AgendaItem({ it, onOpen }) {
  return (
    <button onClick={() => onOpen(it)} className="flex w-full items-stretch gap-3 rounded-2xl p-3 text-left transition hover:bg-sunken">
      <span className="w-1.5 shrink-0 rounded-full" style={{ background: it.color }} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{it.title}</div>
        <div className="flex flex-wrap gap-x-3 text-xs text-muted">
          <span>{timeLabel(it)}</span>
          {it.location && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{it.location}</span>}
          {it.sourceName && <span>{it.sourceName}</span>}
        </div>
      </div>
    </button>
  );
}

export default function Calendar() {
  const nav = useNavigate();
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState(dayStart(new Date()));
  const [items, setItems] = useState([]);
  const [edit, setEdit] = useState(null);
  const [detail, setDetail] = useState(null);
  const [connect, setConnect] = useState(false);
  const filter = useCalendarFilter([{ key: 'casadu', name: 'casadu', color: '#8b5cf6' }, { key: 'chores', name: 'Aufgaben', color: '#6366f1' }]);
  const shown = items.filter(filter.visible);
  const [showFilter, setShowFilter] = useState(false);

  const grid = useMemo(() => {
    const first = new Date(month);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }, [month]);

  const load = useCallback(() => {
    get(`/api/calendar?from=${grid[0].toISOString()}&to=${new Date(+grid[41] + 86400000).toISOString()}`).then(setItems).catch(() => {});
  }, [grid]);
  useEffect(() => { load(); }, [load]);
  useLive('calendar', load);
  useLive('chores', load);

  const open = (it) => {
    if (it.source === 'app') setEdit(fromEvent(it));
    else if (it.source === 'chore') nav(`/aufgaben?aufgabe=${it.choreId}`);
    else setDetail(it);
  };
  // Direktlink auf einen Termin: Tag auswählen und Leseansicht öffnen
  useOpenLink('termin', async (id, tag) => {
    const d = dayStart(tag ? new Date(`${tag}T12:00`) : new Date());
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelected(d);
    const all = await get(`/api/calendar?from=${new Date(+d - 86400000).toISOString()}&to=${new Date(+d + 2 * 86400000).toISOString()}`).catch(() => []);
    const it = all.find((x) => x.id === id);
    if (it) open(it);
  });
  const dayItems = shown.filter((it) => onDay(it, selected)).sort((a, b) => (b.allDay - a.allDay) || new Date(a.start) - new Date(b.start));
  const today = new Date();

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Kalender"
        subtitle="Termine, Handy-Kalender & Aufgaben"
        action={(
          <div className="flex items-center gap-2">
            <FilterButton open={showFilter} onClick={() => setShowFilter(!showFilter)} active={filter.hidden.size > 0} />
            <button className="btn-ghost" onClick={() => setConnect(true)}><Link2 className="h-4 w-4" /> <span className="hidden sm:inline">Handy-Kalender</span></button>
            <button className="btn-add" onClick={() => setEdit(newEventFor(selected))}><Plus className="h-4 w-4" /> <span className="hidden sm:inline">Termin</span></button>
          </div>
        )}
      />

      {showFilter && <CalendarChips filter={filter} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="card p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between">
            <button className="rounded-xl p-2 hover:bg-sunken" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft className="h-5 w-5" /></button>
            <button className="text-lg font-semibold" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(dayStart(d)); }}>
              {month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}
            </button>
            <button className="rounded-xl p-2 hover:bg-sunken" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight className="h-5 w-5" /></button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs font-medium text-muted">{WEEKDAYS.map((w) => <div key={w} className="py-1">{w}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {grid.map((d) => {
              const its = shown.filter((it) => onDay(it, d));
              const inMonth = d.getMonth() === month.getMonth();
              const isSel = sameDay(d, selected);
              const isToday = sameDay(d, today);
              return (
                <button key={+d} onClick={() => setSelected(d)} onDoubleClick={() => setEdit(newEventFor(d))} className={`flex min-h-[54px] flex-col items-center rounded-xl p-1 transition sm:min-h-[76px] ${isSel ? 'bg-accent-soft ring-1 ring-accent' : 'hover:bg-sunken'} ${inMonth ? '' : 'opacity-35'}`}>
                  <span className={`grid h-7 w-7 place-items-center rounded-full text-sm ${isToday ? 'bg-accent font-bold text-white' : ''}`}>{d.getDate()}</span>
                  <div className="mt-0.5 hidden w-full space-y-0.5 sm:block">
                    {its.slice(0, 2).map((it) => <div key={it.id} className="truncate rounded px-1 text-left text-[10px] leading-4 text-white" style={{ background: it.color }}>{it.title}</div>)}
                    {its.length > 2 && <div className="text-[10px] text-muted">+{its.length - 2}</div>}
                  </div>
                  <div className="mt-1 flex gap-0.5 sm:hidden">{its.slice(0, 4).map((it) => <span key={it.id} className="h-1.5 w-1.5 rounded-full" style={{ background: it.color }} />)}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="card p-3 sm:p-4">
          <div className="mb-2 flex items-center justify-between px-2">
            <h2 className="font-semibold">{selected.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
            <button className="icon-add" onClick={() => setEdit(newEventFor(selected))}><Plus className="h-4 w-4" /></button>
          </div>
          {dayItems.length === 0 ? <p className="px-2 py-6 text-center text-sm text-muted">Keine Termine</p> : dayItems.map((it) => <AgendaItem key={it.id} it={it} onOpen={open} />)}
        </div>
      </div>

      {edit && <EventModal event={edit} onClose={() => setEdit(null)} onSaved={load} />}
      <ExternalEventDetail detail={detail} onClose={() => setDetail(null)} />
      <CalendarConnect open={connect} onClose={() => setConnect(false)} onChanged={load} />
      <AssistantButton module="kalender" onApplied={load} examples={['Zahnarzt nächsten Dienstag um 9 Uhr', 'Was steht diese Woche an?', 'Elternabend am 15. um 19:30']} placeholder="z. B. Friseur Freitag 14 Uhr" />
    </div>
  );
}

/** Termin aus einem verbundenen Kalender (nur ansehen) */
export function ExternalEventDetail({ detail, onClose }) {
  if (!detail) return null;
  return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
          <div className="card w-full max-w-md rounded-b-none p-6 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center gap-2 text-xs text-muted"><span className="h-3 w-3 rounded-full" style={{ background: detail.color }} />{detail.sourceName}</div>
            <h2 className="text-lg font-semibold">{detail.title}</h2>
            <p className="mt-1 text-sm text-muted">{new Date(detail.start).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })} · {timeLabel(detail)}</p>
            {detail.location && <p className="mt-2 flex items-center gap-1 text-sm"><MapPin className="h-4 w-4" />{detail.location}</p>}
            {detail.description && <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{detail.description}</p>}
            <p className="mt-4 text-xs text-muted">Aus einem verbundenen Kalender – ändern im Kalender des Handys.</p>
          </div>
        </div>
  );
}
