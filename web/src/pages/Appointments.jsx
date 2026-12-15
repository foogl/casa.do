import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CalendarX2, Clock, MapPin, SlidersHorizontal, Tag } from 'lucide-react';
import { get, post } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { useMembers, todayStr } from '../lib/members.js';
import { Avatar, Chips, Empty, PageHeader, Spinner } from '../components/ui.jsx';
import { showAlert } from '../components/Dialog.jsx';
import { PillMenu, QuickAdd, ViewMenu, groupList, useViewPrefs } from '../components/QuickAdd.jsx';
import EventModal, { EVENT_CATEGORIES, fromEvent, newEventFor } from '../components/EventModal.jsx';
import AssistantButton from '../components/Assistant.jsx';
import { CalendarChips, FilterButton, useCalendarFilter } from '../components/CalendarFilter.jsx';
import { ExternalEventDetail } from './Calendar.jsx';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const nextWeekday = (wd) => { const d = new Date(); d.setDate(d.getDate() + (((wd - d.getDay()) + 7) % 7 || 7)); return ymd(d); };
const QUICK_DATES = () => [['Heute', todayStr()], ['Morgen', addDays(1)], ['Übermorgen', addDays(2)], ['Samstag', nextWeekday(6)], ['Nächsten Montag', nextWeekday(1)]];
const TIMES = ['08:00', '09:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00'];
const dayLabel = (d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });

function relDay(d) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const diff = Math.round((x - t) / 86400000);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  if (diff > 1 && diff < 7) return x.toLocaleDateString('de-DE', { weekday: 'long' });
  return x.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
}

/** Uhrzeit aus dem Text holen: "10:30", "10.30 Uhr", "15 Uhr" */
function parseTime(text) {
  const m = text.match(/\b([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*(uhr)?\b/i);
  if (!m || (!m[2] && !m[3])) return null;
  return { time: `${pad(m[1])}:${m[2] || '00'}`, rest: text.replace(m[0], ' ').replace(/\s+(um|ab)\s*$/i, '').replace(/\s+/g, ' ').trim() };
}

export default function Appointments() {
  const members = useMembers();
  const [events, setEvents] = useState(null);
  const [edit, setEdit] = useState(null);
  const [cat, setCat] = useState('all');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [quick, setQuick] = useState({ date: addDays(1), time: null, category: 'termin' });
  const [prefs, setPrefs] = useViewPrefs('appointments', { sort: 'date', group: true, groupBy: 'day' });
  // casadu-Termine und Termine aus angezeigten Kalendern (z. B. geteilter Kalender), ohne Aufgaben
  const load = useCallback(() => {
    const from = new Date(Date.now() - 86400000).toISOString();
    const to = new Date(Date.now() + 365 * 86400000).toISOString();
    return get(`/api/calendar?from=${from}&to=${to}`).then((all) => setEvents(all.filter((e) => e.source !== 'chore')));
  }, []);
  const [detail, setDetail] = useState(null);
  const [showFilter, setShowFilter] = useState(false);
  // nur Kalender, aus denen hier Termine stammen
  const filter = useCalendarFilter([{ key: 'casadu', name: 'casadu', color: '#8b5cf6' }]);
  const evCals = new Set((events || []).map((e) => e.calendar?.key));
  const termFilter = { ...filter, calendars: filter.calendars.filter((c) => evCals.has(c.key)) };
  useEffect(() => { load(); }, [load]);
  useLive('calendar', load);

  const parsed = parseTime(text);
  const time = parsed?.time || quick.time;

  function draft() {
    const base = newEventFor(new Date(`${quick.date}T12:00`));
    const t = time || '10:00';
    const [h, m] = t.split(':').map(Number);
    const endH = pad(Math.min(23, h + 1));
    return { ...base, title: (parsed?.rest ?? text).trim(), category: quick.category, allDay: !time, date: quick.date, endDate: quick.date, time: t, endTime: `${endH}:${pad(m)}` };
  }

  async function quickAdd() {
    const d = draft();
    if (!d.title) return;
    setBusy(true);
    try {
      const start = d.allDay ? new Date(`${d.date}T00:00:00`) : new Date(`${d.date}T${d.time}:00`);
      const end = d.allDay ? new Date(+start + 86400000) : new Date(+start + 3600000);
      await post('/api/events', { title: d.title, description: '', location: '', category: d.category, start: start.toISOString(), end: end.toISOString(), allDay: d.allDay, participants: [] });
      setText(''); setQuick((q) => ({ ...q, time: null }));
      load();
    } catch (err) { showAlert(err.message); } finally { setBusy(false); }
  }

  const catInfo = (k) => EVENT_CATEGORIES.find((c) => c[0] === k) || EVENT_CATEGORIES[0];
  const list = (events || []).filter((e) => (cat === 'all' || (e.source !== 'external' && e.category === cat)) && filter.visible(e))
    .sort((a, b) => (prefs.sort === 'title' ? a.title.localeCompare(b.title, 'de') : new Date(a.start) - new Date(b.start)));
  const groups = !prefs.group ? [['', list]]
    : prefs.groupBy === 'category' ? groupList(list, (e) => (e.source === 'external' ? e.sourceName : catInfo(e.category)[1]), (k) => EVENT_CATEGORIES.findIndex((c) => c[1] === k))
      : groupList(list, (e) => relDay(e.start), () => 0);

  const dateLabel = QUICK_DATES().find(([, v]) => v === quick.date)?.[0] || dayLabel(quick.date);
  const qc = catInfo(quick.category);
  const options = (
    <>
      <PillMenu icon={CalendarDays} label={dateLabel} active value={quick.date} onChange={(v) => setQuick({ ...quick, date: v })}
        options={QUICK_DATES().map(([l, v]) => ({ value: v, label: l, hint: dayLabel(v) }))}>
        {({ close }) => <input type="date" className="input mt-1 !py-1.5 text-sm" value={quick.date} onChange={(e) => { if (e.target.value) { setQuick({ ...quick, date: e.target.value }); close(); } }} />}
      </PillMenu>
      <PillMenu icon={Clock} label={time ? `${time} Uhr` : 'Ganztägig'} active={!!time} value={quick.time} onChange={(v) => setQuick({ ...quick, time: v })} width="w-48"
        options={[{ value: null, label: 'Ganztägig' }, ...TIMES.map((t) => ({ value: t, label: `${t} Uhr` }))]}>
        {({ close }) => <input type="time" className="input mt-1 !py-1.5 text-sm" value={quick.time || ''} onChange={(e) => { if (e.target.value) { setQuick({ ...quick, time: e.target.value }); close(); } }} />}
      </PillMenu>
      <PillMenu icon={Tag} label={qc[1]} value={quick.category} onChange={(v) => setQuick({ ...quick, category: v })}
        options={EVENT_CATEGORIES.map(([k, l, c]) => ({ value: k, label: l, icon: () => <span className="mx-[3px] h-2.5 w-2.5 rounded-full" style={{ background: c }} /> }))} />
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => setEdit(draft())}><SlidersHorizontal className="h-3.5 w-3.5" />Ort, Personen …</button>
    </>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Termine" subtitle="Arzt, Schule, Handwerker & Co." action={
        <div className="flex items-center gap-2">
          <FilterButton open={showFilter} onClick={() => setShowFilter(!showFilter)} active={cat !== 'all' || termFilter.calendars.some((c) => filter.hidden.has(c.key))} />
          <ViewMenu prefs={prefs} setPrefs={setPrefs} sorts={[['date', 'Datum'], ['title', 'Name']]} groups={[['day', 'Tag'], ['category', 'Art']]} />
        </div>
      } />

      <QuickAdd value={text} onChange={setText} onSubmit={quickAdd} busy={busy} options={options}
        placeholder="Neuer Termin, z. B. Zahnarzt 10:30"
        aiHint="Die KI trägt den Termin ein, z. B. „Kinderarzt U8 am 3. März 10:30“" />

      {showFilter && (
        <div className="mb-4">
          <CalendarChips filter={termFilter} className="mb-2" />
          <div className="overflow-x-auto pb-1">
            <Chips value={cat} onChange={setCat} options={[['all', 'Alle'], ...EVENT_CATEGORIES.map(([k, l]) => [k, l])]} />
          </div>
        </div>
      )}

      {!events ? <Spinner className="h-6 w-6 text-muted" /> : list.length === 0 ? (
        <Empty icon={CalendarX2} title="Keine anstehenden Termine" text="Oben einen Termin eintippen, die Uhrzeit wird aus dem Text erkannt." />
      ) : groups.map(([label, evs]) => (
        <section key={label || 'all'} className="mb-5">
          {label && <h2 className="section-title mb-2">{label}</h2>}
          <div className="card rows overflow-hidden">
            {evs.map((e) => (
              <button key={e.id} onClick={() => (e.source === 'external' ? setDetail(e) : setEdit(fromEvent(e)))} className="flex w-full items-center gap-4 p-3 text-left hover:bg-sunken">
                <div className="grid w-12 shrink-0 place-items-center rounded-xl py-1.5" style={{ background: `${e.color}22`, color: e.color }}>
                  <div className="text-lg font-semibold leading-none">{new Date(e.start).getDate()}</div>
                  <div className="text-[10px] font-medium uppercase">{new Date(e.start).toLocaleDateString('de-DE', { month: 'short' })}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{e.title}</div>
                  <div className="flex flex-wrap gap-x-3 text-xs text-muted">
                    <span>{e.allDay ? 'ganztägig' : new Date(e.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: e.color }} />{e.calendar?.key === 'casadu' ? catInfo(e.category)[1] : e.sourceName}</span>
                    {e.location && <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{e.location}</span>}
                  </div>
                </div>
                <div className="flex -space-x-2">{(e.participants || []).map((id) => members.find((m) => m.id === id)).filter(Boolean).map((m) => <Avatar key={m.id} name={m.name} color={m.color} photo={m.photo} size="h-7 w-7 text-[10px] ring-2 ring-surface" />)}</div>
              </button>
            ))}
          </div>
        </section>
      ))}
      <ExternalEventDetail detail={detail} onClose={() => setDetail(null)} />
      {edit && <EventModal event={edit} onClose={() => setEdit(null)} onSaved={() => { if (!edit.id) setText(''); load(); }} />}
      <AssistantButton module="termine" onApplied={load} examples={['Kinderarzt U8 am 3. März 10:30', 'Heizungswartung nächste Woche Mittwoch vormittags']} placeholder="Termin beschreiben …" />
    </div>
  );
}
