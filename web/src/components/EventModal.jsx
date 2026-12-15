import { useState } from 'react';
import { CalendarDays, Clock, MapPin, StickyNote, Trash2, Users } from 'lucide-react';
import { del, post, put } from '../lib/api.js';
import { useMembers } from '../lib/members.js';
import { Alert, Avatar, DetailRow, EditButton, Field, Modal, Spinner, Toggle } from './ui.jsx';
import { askDelete } from './Dialog.jsx';

export const EVENT_CATEGORIES = [
  ['termin', 'Termin', '#0ea5e9'], ['arzt', 'Arzt', '#ef4444'], ['schule', 'Schule/Kita', '#f59e0b'], ['arbeit', 'Arbeit', '#6366f1'],
  ['geburtstag', 'Geburtstag', '#ec4899'], ['handwerker', 'Handwerker', '#14b8a6'], ['freizeit', 'Freizeit', '#22c55e'],
];

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toIso = (date, time) => new Date(`${date}T${time || '00:00'}:00`).toISOString();

export function newEventFor(day) {
  const d = day ? new Date(day) : new Date();
  const now = new Date();
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), day ? 10 : now.getHours() + 1, 0);
  return fromEvent({ title: '', start, end: new Date(+start + 3600000), allDay: false, category: 'termin', location: '', description: '', participants: [] });
}

export function fromEvent(e) {
  const s = new Date(e.start);
  let en = new Date(e.end);
  if (e.allDay && en - s >= 86400000) en = new Date(+en - 86400000); // Ende exklusiv -> inklusiv anzeigen
  return { ...e, date: localDate(s), time: localTime(s), endDate: localDate(en), endTime: localTime(en) };
}

export default function EventModal({ event, onClose, onSaved }) {
  const members = useMembers();
  const [ev, setEv] = useState(event);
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
      const body = { title: ev.title, description: ev.description || '', location: ev.location || '', category: ev.category, start, end: end.toISOString(), allDay: ev.allDay, participants: ev.participants || [] };
      if (ev.id) await put(`/api/events/${ev.id}`, body); else await post('/api/events', body);
      onSaved?.();
      onClose();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (!editing) return <EventView ev={ev} members={members} onClose={onClose} onEdit={() => setEditing(true)} />;

  return (
    <Modal open onClose={onClose} title={ev.id ? 'Termin bearbeiten' : 'Neuer Termin'}>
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
        <Alert>{error}</Alert>
        <div className="flex gap-2">
          {ev.id && <button type="button" className="btn-danger" onClick={async () => { if (await askDelete('Termin löschen?', `„${ev.title}“ wird endgültig gelöscht.`)) { await del(`/api/events/${ev.id}`); onSaved?.(); onClose(); } }}><Trash2 className="h-4 w-4" /></button>}
          <button className="btn-primary flex-1" disabled={busy}>{busy && <Spinner />} Speichern</button>
        </div>
      </form>
    </Modal>
  );
}

const fmtDay = (d) => new Date(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Leseansicht eines Termins */
function EventView({ ev, members, onClose, onEdit }) {
  const cat = EVENT_CATEGORIES.find((c) => c[0] === ev.category) || EVENT_CATEGORIES[0];
  const color = ev.color || cat[2];
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const lastDay = ev.allDay ? new Date(+end - 86400000) : end;
  const multi = lastDay.toDateString() !== start.toDateString();
  const people = (ev.participants || []).map((id) => members.find((m) => m.id === id)).filter(Boolean);
  return (
    <Modal open onClose={onClose} title="Termin" actions={<EditButton onClick={onEdit} />}>
      <div className="mb-3 flex items-start gap-3">
        <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: color }} />
        <div className="min-w-0">
          <h3 className="break-words text-xl font-semibold leading-snug">{ev.title}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
            <span className="chip" style={{ background: `${cat[2]}22`, color: cat[2] }}>{cat[1]}</span>
            {ev.sourceName && <span className="chip bg-sunken text-muted">{ev.sourceName}</span>}
          </div>
        </div>
      </div>
      <div className="rows border-t border-line">
        <DetailRow icon={CalendarDays}>{multi ? `${fmtDay(start)} – ${fmtDay(lastDay)}` : fmtDay(start)}</DetailRow>
        <DetailRow icon={Clock}>{ev.allDay ? 'ganztägig' : `${fmtTime(start)} – ${fmtTime(end)} Uhr`}</DetailRow>
        <DetailRow icon={MapPin}>{ev.location}</DetailRow>
        <DetailRow icon={Users}>{people.length > 0 && (
          <div className="flex flex-wrap gap-2">{people.map((m) => <span key={m.id} className="flex items-center gap-1.5"><Avatar name={m.name} color={m.color} photo={m.photo} size="h-6 w-6 text-[10px]" />{m.name}</span>)}</div>
        )}</DetailRow>
        <DetailRow icon={StickyNote}>{ev.description && <p className="whitespace-pre-wrap text-muted">{ev.description}</p>}</DetailRow>
      </div>
    </Modal>
  );
}
