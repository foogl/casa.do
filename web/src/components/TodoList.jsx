import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, Check, ListChecks, ListPlus, RefreshCw, StickyNote, Undo2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { enqueue, overlay } from '../lib/outbox.js';
import { todayStr } from '../lib/members.js';
import { Alert, DetailRow, Empty, Field, Spinner } from './ui.jsx';
import EntryPage, { DoneButton } from './EntryPage.jsx';
import { askDelete, askText, showAlert } from './Dialog.jsx';
import { PillMenu, QuickAdd } from './QuickAdd.jsx';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const shortDate = (d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const QUICK = () => [['Ohne Datum', null], ['Heute', todayStr()], ['Morgen', addDays(1)], ['In 1 Woche', addDays(7)]];
const GROUPS = ['Überfällig', 'Heute', 'Morgen', 'Diese Woche', 'Später', 'Ohne Datum'];

function due(d) {
  if (!d) return { group: 'Ohne Datum', label: '', tone: 'text-muted' };
  const diff = Math.round((new Date(`${d}T12:00`) - new Date(`${todayStr()}T12:00`)) / 86400000);
  if (diff < 0) return { group: 'Überfällig', label: `${shortDate(d)} · ${diff === -1 ? 'seit gestern' : `seit ${-diff} Tagen`} überfällig`, tone: 'font-medium text-danger' };
  if (diff === 0) return { group: 'Heute', label: 'heute', tone: 'font-medium text-warning' };
  if (diff === 1) return { group: 'Morgen', label: 'morgen', tone: 'text-muted' };
  return { group: diff < 7 ? 'Diese Woche' : 'Später', label: shortDate(d), tone: 'text-muted' };
}

function GoogleDot() {
  return <span title="Google Tasks" className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#1a73e8]" />;
}

/** Persönliche To-dos (nur für dich sichtbar), optional mit Google Tasks abgeglichen */
export default function TodoList({ onCount, openId, onOpened }) {
  const [data, setData] = useState(null);
  const [listFilter, setListFilter] = useState('all');
  const [text, setText] = useState('');
  const [quick, setQuick] = useState({ dueDate: null, listId: null });
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState('');
  const [showDone, setShowDone] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(() => get('/api/todos')
    .then((d) => setData({ ...d, items: overlay(d.items, 'todo', (x, m) => ({ ...x, ...m })) })) // vorgemerktes Abhaken nicht überschreiben
    .catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  useLive('todos', load);

  // Direktlink (Widget): sobald die Daten da sind, die Leseansicht öffnen
  useEffect(() => {
    if (!openId || !data) return;
    const t = data.items.find((x) => x.id === openId);
    if (t) { setError(''); setEdit({ ...t, view: true }); }
    onOpened?.();
  }, [openId, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (data?.items || []).filter((t) => !t.done);
  useEffect(() => { onCount?.(open.filter((t) => due(t.dueDate).group === 'Überfällig').length); });

  if (!data) return <Spinner className="h-6 w-6 text-muted" />;
  const lists = data.lists;
  const listById = new Map(lists.map((l) => [l.id, l]));
  const targetList = quick.listId || (listFilter !== 'all' ? listFilter : lists[0]?.id);

  async function add() {
    setBusy(true);
    try {
      await post('/api/todos', { title: text.trim(), dueDate: quick.dueDate, listId: targetList });
      setText('');
      load();
    } catch (e) { showAlert(e.message); } finally { setBusy(false); }
  }

  // Abhaken funktioniert auch offline: wird vorgemerkt und später synchronisiert
  function toggle(t) {
    const done = !t.done;
    const meta = { done, doneAt: done ? new Date().toISOString() : null };
    setData((d) => ({ ...d, items: d.items.map((x) => (x.id === t.id ? { ...x, ...meta } : x)) }));
    enqueue({ key: `todo:${t.id}`, path: `/api/todos/${t.id}/done`, body: { done }, topic: 'todos', meta });
  }

  // Aus der Leseansicht: nach dem Erledigen kurz zeigen, dann zurück zur Liste; beim Wieder-Öffnen bleibt sie offen
  function toggleOpen(t) {
    toggle(t);
    const done = !t.done;
    setEdit({ ...t, done, doneAt: done ? new Date().toISOString() : null });
    if (done) setTimeout(() => setEdit((e) => (e?.view && e.done && e.id === t.id ? null : e)), 600);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await put(`/api/todos/${edit.id}`, { title: edit.title, notes: edit.notes, dueDate: edit.dueDate || null });
      const { orig, ...rest } = edit;
      setEdit({ ...rest, view: true }); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function newList() {
    const name = await askText({ title: 'Neue Liste', label: 'Name der Liste', ok: 'Anlegen' });
    if (!name) return;
    const r = await post('/api/todos/lists', { name });
    setListFilter(r.id);
    load();
  }

  async function syncNow() {
    setSyncing(true);
    try { for (const l of lists.filter((x) => x.google)) await post(`/api/todos/lists/${l.id}/sync`); await load(); } finally { setSyncing(false); }
  }

  const visible = (data.items || []).filter((t) => listFilter === 'all' || t.listId === listFilter);
  const openVisible = visible.filter((t) => !t.done);
  // Zuletzt erledigte oben
  const doneVisible = visible.filter((t) => t.done).sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const groups = GROUPS.map((g) => [g, openVisible.filter((t) => due(t.dueDate).group === g).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''))]).filter(([, l]) => l.length);
  const errors = lists.filter((l) => l.lastError);
  const quickLabel = QUICK().find(([, v]) => v === quick.dueDate)?.[0] || shortDate(quick.dueDate);

  const row = (t) => {
    const d = due(t.dueDate);
    const l = listById.get(t.listId);
    return (
      <div key={t.id} className="flex items-center gap-3 p-3">
        <button onClick={() => toggle(t)} aria-label={t.done ? 'Wieder offen' : 'Erledigt'}
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition hover:border-success hover:bg-success hover:text-white ${t.done ? 'border-success bg-success text-white' : 'border-line text-transparent'}`}>
          {t.done ? <Undo2 className="h-3 w-3" /> : <Check className="h-3.5 w-3.5" strokeWidth={3} />}
        </button>
        <button className="min-w-0 flex-1 text-left" onClick={() => { setError(''); setEdit({ ...t, view: true }); }}>
          <div className={`truncate font-medium ${t.done ? 'text-muted line-through' : ''}`}>{t.title}</div>
          <div className="flex flex-wrap items-center gap-x-2 text-xs">
            {d.label && !t.done && <span className={d.tone}>{d.label}</span>}
            {lists.length > 1 && l && <span className="flex items-center gap-1 text-muted">{l.google && <GoogleDot />}{l.name}</span>}
            {t.notes && <span className="truncate text-muted">{t.notes.split('\n')[0]}</span>}
          </div>
        </button>
      </div>
    );
  };

  return (
    <>
      <QuickAdd value={text} onChange={setText} onSubmit={add} busy={busy} placeholder="Neues To-do, z. B. Paket abholen" options={(
        <>
          <PillMenu icon={CalendarDays} label={quickLabel} active={!!quick.dueDate} value={quick.dueDate} onChange={(v) => setQuick({ ...quick, dueDate: v })}
            options={QUICK().map(([l, v]) => ({ value: v, label: l, hint: v ? shortDate(v) : '' }))}>
            {({ close }) => <input type="date" className="input mt-1 !py-1.5 text-sm" value={quick.dueDate || ''} onChange={(e) => { setQuick({ ...quick, dueDate: e.target.value || null }); close(); }} />}
          </PillMenu>
          {lists.length > 1 && (
            <PillMenu icon={ListChecks} label={listById.get(targetList)?.name || 'Liste'} value={targetList} onChange={(v) => setQuick({ ...quick, listId: v })}
              options={lists.map((l) => ({ value: l.id, label: l.name, hint: l.google ? 'Google Tasks' : '' }))} />
          )}
        </>
      )} />

      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {lists.length > 1 && [['all', 'Alle'], ...lists.map((l) => [l.id, l.name])].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setListFilter(k)} className={`pill ${listFilter === k ? 'pill-on' : ''}`}>{l}</button>
        ))}
        <button type="button" className="pill" onClick={newList}><ListPlus className="h-3.5 w-3.5" />Liste</button>
        {lists.some((l) => l.google) && <button type="button" className="pill" onClick={syncNow} title="Mit Google Tasks abgleichen"><RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />Google</button>}
      </div>

      {errors.map((l) => <div key={l.id} className="mb-3 flex items-center gap-1.5 text-xs text-danger"><AlertTriangle className="h-3.5 w-3.5" />{l.name}: {l.lastError}</div>)}

      {openVisible.length === 0 ? (
        <Empty icon={ListChecks} title="Keine offenen To-dos" text="Deine persönlichen To-dos siehst nur du. Unter Einstellungen → Integrationen kannst du Google Tasks verbinden." />
      ) : groups.map(([g, l]) => (
        <section key={g} className="mb-5">
          <h2 className={`section-title mb-2 ${g === 'Überfällig' ? '!text-danger' : ''}`}>{g} <span className="font-normal opacity-70">· {l.length}</span></h2>
          <div className="card rows overflow-hidden">{l.map(row)}</div>
        </section>
      ))}

      {doneVisible.length > 0 && (
        <section className="mb-5">
          <button className="section-title mb-2" onClick={() => setShowDone(!showDone)}>Erledigt <span className="font-normal opacity-70">· {doneVisible.length} {showDone ? '▴' : '▾'}</span></button>
          {showDone && <div className="card rows overflow-hidden">{doneVisible.map(row)}</div>}
        </section>
      )}

      {edit && (
        <EntryPage back="Alle To-dos" icon={<Check className="h-4 w-4" />} editing={!edit.view} title={edit.view ? edit.title : 'To-do bearbeiten'} strike={edit.view && edit.done}
          onClose={() => setEdit(edit.view ? null : edit.orig)} onEdit={() => { setError(''); setEdit({ ...edit, view: false, orig: edit }); }}
          onDelete={async () => { if (await askDelete('To-do löschen?', `„${edit.title}“ wird endgültig gelöscht.`)) { await del(`/api/todos/${edit.id}`); setEdit(null); load(); } }}
          action={<DoneButton done={edit.done} canUndo onClick={() => toggleOpen(edit)} />}>
        {edit.view ? (
            <div className="rows">
              <DetailRow icon={CalendarDays}>{edit.dueDate ? new Date(`${edit.dueDate}T12:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Ohne Fälligkeit'}</DetailRow>
              {edit.done && <DetailRow icon={Check}>Erledigt{edit.doneAt ? ` am ${new Date(edit.doneAt).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}` : ''}</DetailRow>}
              <DetailRow icon={ListChecks}>{listById.get(edit.listId)?.name}{listById.get(edit.listId)?.google && <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted"><GoogleDot /> Google Tasks</span>}</DetailRow>
              <DetailRow icon={StickyNote}>{edit.notes && <p className="whitespace-pre-wrap">{edit.notes}</p>}</DetailRow>
            </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <Field label="Titel"><input className="input" required maxLength={300} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Fällig">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">{QUICK().map(([l, v]) => <button type="button" key={l} onClick={() => setEdit({ ...edit, dueDate: v })} className={`pill ${edit.dueDate === v ? 'pill-on' : ''}`}>{l}</button>)}</div>
                <input className="input" type="date" value={edit.dueDate || ''} onChange={(e) => setEdit({ ...edit, dueDate: e.target.value || null })} />
              </div>
            </Field>
            <Field label="Notiz"><textarea className="input" maxLength={4000} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            {listById.get(edit.listId)?.google && <p className="flex items-center gap-1.5 text-xs text-muted"><GoogleDot /> Wird mit Google Tasks abgeglichen.</p>}
            <Alert>{error}</Alert>
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Speichern</button>
          </form>
        )}
        </EntryPage>
      )}
    </>
  );
}
