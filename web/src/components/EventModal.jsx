import { useEffect, useState } from 'react';
import { CalendarCheck, CalendarDays, Clock, Info, MapPin, StickyNote, Tag, Users } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useMembers } from '../lib/members.js';
import { Alert, Avatar, DetailRow, Field, Spinner, Toggle } from './ui.jsx';
import EntryPage from './EntryPage.jsx';
import { askDelete } from './Dialog.jsx';

export const EVENT_CATEGORIES = [
  ['termin', 'Termin', '#0ea5e9'], ['arzt', 'Arzt', '#ef4444'], ['schule', 'Schule/Kita', '#f59e0b'], ['arbeit', 'Arbeit', '#6366f1'],
  ['geburtstag', 'Geburtstag', '#ec4899'], ['handwerker', 'Handwerker', '#14b8a6'], ['freizeit', 'Freizeit', '#22c55e'],
];

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toIso = (date, time) => new Date(`${date}T${time || '00:00'}:00`).toISOString();

/** Abgeglichene Google-Kalender (Zwei-Wege), in die casadu-Termine eingetragen werden */
let googleCache = null;
export function useGoogleSyncCalendars() {
  const [cals, setCals] = useState(googleCache || []);
  useEffect(() => {
    get('/api/calendar/sources')
      .then((s) => { googleCache = s.filter((x) => x.kind === 'google' && x.mode === 'sync'); setCals(googleCache); })
      .catch(() => {});
  }, []);
  return cals;
}

export function newEventFor(day) {
  const d = day ? new Date(day) : new Date();
  const now = new Date();
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), day ? 10 : now.getHours() + 1, 0);
  return fromEvent({ title: '', start, end: new Date(+start + 3600000), allDay: false, category: 'termin', location: '', description: '', participants: [], syncGoogle: true });
}

export function fromEvent(e) {
  const s = new Date(e.start);
  let en = new Date(e.end);
  if (e.allDay && en - s >= 86400000) en = new Date(+en - 86400000); // Ende exklusiv -> inklusiv anzeigen
  return { ...e, date: localDate(s), time: localTime(s), endDate: localDate(en), endTime: localTime(en) };
}

export default function EventModal({ event, onClose, onSaved }) {
  const members = useMembers();
  const googleCals = useGoogleSyncCalendars();
  const [ev, setEv] = useState(event);
  const [saved, setSaved] = useState(event); // Stand ohne ungespeicherte Änderungen
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // bestehender Termin: erst ansehen, Bearbeiten über den Stift
  const [editing, setEditing] = useState(!event?.id);
  if (!ev) return null;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const start = ev.allDay ? toIso(ev.date, '00:00') : toIso(ev.date, ev.time);
      let end = ev.allDay ? new Date(`${ev.endDate || ev.date}T00:00:00`) : new Date(`${ev.endDate || ev.date}T${ev.endTime}:00`);
      if (ev.allDay) end = new Date(+end + 86400000);
      if (end <= new Date(start)) end = new Date(+new Date(start) + (ev.allDay ? 86400000 : 3600000));
      const body = { title: ev.title, description: ev.description || '', location: ev.location || '', category: ev.category, start, end: end.toISOString(), allDay: ev.allDay, participants: ev.participants || [], syncGoogle: ev.syncGoogle !== false };
      if (ev.id) await put(`/api/events/${ev.id}`, body); else await post('/api/events', body);
      onSaved?.();
      if (!ev.id) { onClose(); return; }
      const next = fromEvent({ ...ev, ...body, color: ev.category === saved.category ? ev.color : undefined });
      setEv(next); setSaved(next); setEditing(false);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const remove = async () => { if (await askDelete('Termin löschen?', `„${saved.title}“ wird endgültig gelöscht.`)) { await del(`/api/events/${ev.id}`); onSaved?.(); onClose(); } };
  if (!editing) return <EventView ev={ev} members={members} googleCals={googleCals} onClose={onClose} onEdit={() => { setError(''); setEditing(true); }} onDelete={remove} />;

  return (
    <EntryPage editing title={ev.id ? 'Termin bearbeiten' : 'Neuer Termin'} onDelete={ev.id && remove}
      onClose={() => { if (ev.id) { setEv(saved); setEditing(false); } else onClose(); }}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Titel"><input className="input" required autoFocus value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} placeholder="z. B. Zahnarzt Lena" /></Field>
        <div className="flex flex-wrap gap-1.5">
          {EVENT_CATEGORIES.map(([k, l, c]) => <button type="button" key={k} onClick={() => setEv({ ...ev, category: k })} className={`chip !px-3 !py-1.5 border ${ev.category === k ? 'text-white' : 'border-line'}`} style={ev.category === k ? { background: c, borderColor: c } : {}}>{l}</button>)}
        </div>
        <Toggle checked={ev.allDay} onChange={(v) => setEv({ ...ev, allDay: v })} label="Ganztägig" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Beginn"><input className="input" type="date" required value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value, endDate: ev.endDate < e.target.value ? e.target.value : ev.endDate })} /></Field>
          {!ev.allDay && <Field label="Uhrzeit"><input className="input" type="time" required value={ev.time} onChange={(e) => {
            const [h, m] = e.target.value.split(':').map(Number);
            const endT = `${pad(Math.min(h + 1, 23))}:${pad(m)}`;
            setEv({ ...ev, time: e.target.value, endTime: ev.endDate === ev.date && ev.endTime <= e.target.value ? endT : ev.endTime });
          }} /></Field>}
          <Field label="Ende"><input className="input" type="date" value={ev.endDate} min={ev.date} onChange={(e) => setEv({ ...ev, endDate: e.target.value })} /></Field>
          {!ev.allDay && <Field label="Uhrzeit"><input className="input" type="time" value={ev.endTime} onChange={(e) => setEv({ ...ev, endTime: e.target.value })} /></Field>}
        </div>
        <Field label="Ort"><input className="input" value={ev.location || ''} onChange={(e) => setEv({ ...ev, location: e.target.value })} /></Field>
        <Field label="Wer ist dabei?">
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const on = (ev.participants || []).includes(m.id);
              return <button type="button" key={m.id} onClick={() => setEv({ ...ev, participants: on ? ev.participants.filter((x) => x !== m.id) : [...(ev.participants || []), m.id] })} className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm ${on ? 'border-accent bg-accent-soft' : 'border-line opacity-60'}`}><Avatar name={m.name} color={m.color} photo={m.photo} size="h-7 w-7 text-[10px]" />{m.name}</button>;
            })}
          </div>
        </Field>
        <Field label="Notiz"><textarea className="input" rows={2} value={ev.description || ''} onChange={(e) => setEv({ ...ev, description: e.target.value })} /></Field>
        {googleCals.length > 0 && (
          <Toggle checked={ev.syncGoogle !== false} onChange={(v) => setEv({ ...ev, syncGoogle: v })} label="Auch in Google Kalender eintragen"
            hint={ev.syncGoogle !== false ? `Kalender: ${googleCals.map((c) => c.name).join(', ')}` : 'Nur in casa.do'} />
        )}
        <Alert>{error}</Alert>
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Speichern</button>
      </form>
    </EntryPage>
  );
}

const fmtDay = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Leseansicht eines Termins; ohne onEdit/onDelete nur ansehen (verbundene Kalender) */
export function EventView({ ev, members = [], googleCals = [], onClose, onEdit, onDelete, external = false }) {
  const cat = EVENT_CATEGORIES.find((c) => c[0] === ev.category) || EVENT_CATEGORIES[0];
  const color = ev.color || cat[2];
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const lastDay = ev.allDay ? new Date(+end - 86400000) : end;
  const multi = lastDay.toDateString() !== start.toDateString();
  const people = (ev.participants || []).map((id) => members.find((m) => m.id === id)).filter(Boolean);
  return (
    <EntryPage back="Zurück" title={ev.title} onClose={onClose} onEdit={onEdit} onDelete={onDelete}
      icon={<span className="h-3 w-3 rounded-full" style={{ background: color }} />}>
      <div className="rows">
        <DetailRow icon={CalendarDays}>{multi ? `${fmtDay(start)} – ${fmtDay(lastDay)}` : fmtDay(start)}</DetailRow>
        <DetailRow icon={Clock}>{ev.allDay ? 'ganztägig' : `${fmtTime(start)} – ${fmtTime(end)} Uhr`}</DetailRow>
        <DetailRow icon={MapPin}>{ev.location}</DetailRow>
        <DetailRow icon={Users}>{people.length > 0 && (
          <div className="flex flex-wrap gap-2">{people.map((m) => <span key={m.id} className="flex items-center gap-1.5"><Avatar name={m.name} color={m.color} photo={m.photo} size="h-6 w-6 text-[10px]" />{m.name}</span>)}</div>
        )}</DetailRow>
        <DetailRow icon={Tag}>{!external && cat[1]}</DetailRow>
        <DetailRow icon={CalendarCheck}>{[ev.sourceName, !external && ev.syncGoogle !== false && googleCals.length > 0 && !googleCals.some((c) => c.name === ev.sourceName) && `auch in Google (${googleCals.map((c) => c.name).join(', ')})`].filter(Boolean).join(' · ')}</DetailRow>
        <DetailRow icon={StickyNote}>{ev.description && <p className="whitespace-pre-wrap">{ev.description}</p>}</DetailRow>
        <DetailRow icon={Info}>{external && <span className="text-muted">Aus einem verbundenen Kalender. Ändern kannst du ihn im Kalender des Handys.</span>}</DetailRow>
      </div>
    </EntryPage>
  );
}
