import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CalendarDays, Check, CircleUserRound, Crown, Flame, Gift, Gauge, Plus, Repeat, SkipForward, SlidersHorizontal, Sparkles, StickyNote, Trophy, Undo2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { enqueue, pending } from '../lib/outbox.js';
import { useOpenLink } from '../lib/openLink.js';
import { useMembers, todayStr } from '../lib/members.js';
import { useAuth } from '../lib/auth.jsx';
import { IconPicker, IconTile, ItemIcon, guessIcon } from '../lib/icons.jsx';
import { Alert, Avatar, Chips, DetailRow, Empty, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui.jsx';
import EntryPage, { DoneButton } from '../components/EntryPage.jsx';
import { askConfirm, askDelete, showAlert } from '../components/Dialog.jsx';
import { PillMenu, QuickAdd, ViewMenu, groupList, useViewPrefs } from '../components/QuickAdd.jsx';
import AssistantButton from '../components/Assistant.jsx';
import TodoList from '../components/TodoList.jsx';

const REPEAT = [
  { label: 'Einmalig', every: null, unit: null },
  { label: 'Täglich', every: 1, unit: 'day' },
  { label: 'Alle 2 Tage', every: 2, unit: 'day' },
  { label: 'Wöchentlich', every: 1, unit: 'week' },
  { label: 'Alle 2 Wochen', every: 2, unit: 'week' },
  { label: 'Monatlich', every: 1, unit: 'month' },
];
const POINTS = [[1, 'schnell'], [2, 'kurz'], [3, 'mittel'], [5, 'aufwendig'], [8, 'groß']];
const REWARD_IDEAS = [['film', 'Filmabend aussuchen', 40], ['pizza', 'Essen bestimmen', 30], ['sleep', 'Ausschlafen am Wochenende', 50], ['icecream', 'Eis ausgeben lassen', 25], ['game', '1 Stunde extra Zocken', 35]];
const DUE_GROUPS = ['Überfällig', 'Heute', 'Morgen', 'Diese Woche', 'Später'];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n, base = new Date()) => { const d = new Date(base); d.setDate(d.getDate() + n); return ymd(d); };
const nextWeekday = (wd) => { const d = new Date(); d.setDate(d.getDate() + (((wd - d.getDay()) + 7) % 7 || 7)); return ymd(d); };
const QUICK_DATES = () => [['Heute', todayStr()], ['Morgen', addDays(1)], ['Samstag', nextWeekday(6)], ['Nächste Woche', nextWeekday(1)], ['In 2 Wochen', addDays(14)]];
const shortDate = (d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });

function repeatLabel(c) {
  const r = REPEAT.find((x) => x.unit === c.repeatUnit && x.every === c.repeatEvery);
  if (r) return r.label;
  if (!c.repeatUnit) return 'Einmalig';
  return `Alle ${c.repeatEvery} ${{ day: 'Tage', week: 'Wochen', month: 'Monate' }[c.repeatUnit]}`;
}

function dueInfo(d) {
  const diff = Math.round((new Date(`${d}T12:00`) - new Date(`${todayStr()}T12:00`)) / 86400000);
  const date = shortDate(d);
  if (diff < 0) return { label: `${diff === -1 ? 'seit gestern' : `seit ${-diff} Tagen`} überfällig`, date, tone: 'font-medium text-danger', group: 'Überfällig', diff };
  if (diff === 0) return { label: 'heute fällig', date, tone: 'font-medium text-warning', group: 'Heute', diff };
  if (diff === 1) return { label: 'morgen', date, tone: 'text-muted', group: 'Morgen', diff };
  if (diff < 7) return { label: `in ${diff} Tagen`, date, tone: 'text-muted', group: 'Diese Woche', diff };
  return { label: `in ${diff} Tagen`, date, tone: 'text-muted', group: 'Später', diff };
}

const EMPTY = () => ({ title: '', notes: '', emoji: '', points: 2, repeatEvery: 1, repeatUnit: 'week', rotation: [], assignee: null, dueDate: todayStr() });

function DatePicker({ value, onChange }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {QUICK_DATES().map(([l, v]) => <button type="button" key={l} onClick={() => onChange(v)} className={`pill ${value === v ? 'pill-on' : ''}`}>{l}</button>)}
      </div>
      <input className="input" type="date" required value={value || ''} onChange={(e) => onChange(e.target.value || todayStr())} />
    </div>
  );
}

function LevelBar({ level }) {
  return (
    <div className="mt-1.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(level.progress * 100)}%` }} /></div>
      {level.next && <div className="mt-0.5 text-[11px] text-muted">noch {level.next - Math.round(level.min + level.progress * (level.next - level.min))} P bis {level.nextName}</div>}
    </div>
  );
}

const sel = (on) => (on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2 text-ink');

export default function Tasks() {
  const { user } = useAuth();
  const members = useMembers();
  const [chores, setChores] = useState(null);
  const [stats, setStats] = useState(null);
  const [rewards, setRewards] = useState([]);
  const [period, setPeriod] = useState('month');
  const [tab, setTabState] = useState(() => (window.location.hash === '#todos' || new URLSearchParams(window.location.search).has('todo') ? 'todos' : 'open'));
  const [openTodo, setOpenTodo] = useState(null);
  const [todoOverdue, setTodoOverdue] = useState(0);
  const setTab = (t) => { setTabState(t); window.history.replaceState(null, '', t === 'todos' ? '#todos' : window.location.pathname); };
  const [filter, setFilter] = useState('all');
  const [edit, setEdit] = useState(null);
  const [rewardEdit, setRewardEdit] = useState(null);
  const [postpone, setPostpone] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [justDone, setJustDone] = useState(null);
  const [toast, setToast] = useState(null);
  const [prefs, setPrefs] = useViewPrefs('tasks', { sort: 'due', group: true, groupBy: 'due' });
  // Schnell-Eingabe
  const [text, setText] = useState('');
  const [quick, setQuick] = useState({ dueDate: todayStr(), repeat: 0, who: null, points: 2 });

  const load = useCallback(() => {
    // offen vorgemerkte „Erledigt“-Aufgaben bleiben ausgeblendet, bis der Server sie bestätigt hat
    get('/api/chores').then((d) => setChores(d.filter((c) => !pending(`chore:${c.id}`)))).catch(() => {});
    get(`/api/chores/stats?period=${period}`).then(setStats).catch(() => {});
    get('/api/rewards').then(setRewards).catch(() => {});
    get('/api/todos').then((d) => setTodoOverdue(d.items.filter((t) => !t.done && t.dueDate && t.dueDate < todayStr()).length)).catch(() => {});
  }, [period]);
  useEffect(() => { load(); }, [load]);
  useLive('chores', load);
  // Direktlinks: Leseansicht der Aufgabe bzw. des To-dos öffnen
  useOpenLink('aufgabe', async (id) => {
    setTabState('open');
    const c = (await get('/api/chores').catch(() => [])).find((x) => x.id === id);
    if (c) { setError(''); setEdit({ ...c, view: true }); }
  });
  useOpenLink('todo', (id) => { setTabState('todos'); setOpenTodo(id); });

  const member = (id) => members.find((m) => m.id === id);
  const me = stats?.leaderboard.find((p) => p.id === user.id);

  // Erledigen funktioniert auch offline: wird vorgemerkt und später synchronisiert (Punkte erscheinen dann)
  function complete(c) {
    setJustDone(c.id);
    enqueue({
      key: `chore:${c.id}`, path: `/api/chores/${c.id}/complete`, topic: 'chores', meta: {},
      onResult: (r) => { setToast(r.earned); setTimeout(() => setToast(null), 3500); },
    });
    setTimeout(() => { setJustDone(null); setChores((all) => (all || []).filter((x) => x.id !== c.id)); setEdit((e) => (e?.view && e.id === c.id ? null : e)); }, 600);
  }

  /** Aus der Schnell-Eingabe eine vollständige Aufgabe machen */
  function quickDraft() {
    const r = REPEAT[quick.repeat];
    const others = members.map((m) => m.id).filter((id) => id !== quick.who);
    return {
      ...EMPTY(), title: text.trim(), emoji: guessIcon(text), points: quick.points, dueDate: quick.dueDate,
      repeatEvery: r.every, repeatUnit: r.unit,
      rotation: r.unit ? (quick.who ? [quick.who, ...others] : members.map((m) => m.id)) : [],
      assignee: quick.who,
    };
  }

  async function quickAdd() {
    setBusy(true);
    try {
      const { rotation, assignee, ...rest } = quickDraft();
      await post('/api/chores', { ...rest, rotation, assignee: rest.repeatUnit ? (rotation[0] || null) : assignee });
      setText('');
      load();
    } catch (err) { showAlert(err.message); } finally { setBusy(false); }
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...edit, rotation: edit.repeatUnit ? edit.rotation : [], assignee: edit.repeatUnit ? (edit.rotation[0] || null) : edit.assignee };
      const { id, done, createdAt, view, orig, ...rest } = body;
      if (id) await put(`/api/chores/${id}`, rest); else await post('/api/chores', rest);
      if (id) setEdit({ ...rest, id, view: true }); else { setEdit(null); setText(''); }
      load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function removeChore() {
    if (!(await askDelete('Aufgabe löschen?', `„${edit.title}“ wird endgültig gelöscht.`))) return;
    await del(`/api/chores/${edit.id}`); setEdit(null); load();
  }

  const visible = (chores || []).filter((c) => filter === 'all' || c.assignee === user.id);
  const sorted = [...visible].sort((a, b) => (
    prefs.sort === 'title' ? a.title.localeCompare(b.title, 'de')
      : prefs.sort === 'points' ? b.points - a.points || a.dueDate.localeCompare(b.dueDate)
        : a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title, 'de')));
  const memberOrder = (k) => { const i = members.findIndex((m) => m.name === k); return i < 0 ? 999 : i; };
  const groups = !prefs.group ? [['', sorted]]
    : prefs.groupBy === 'person' ? groupList(sorted, (c) => member(c.assignee)?.name || 'Egal wer', memberOrder)
      : groupList(sorted, (c) => dueInfo(c.dueDate).group, (g) => DUE_GROUPS.indexOf(g));
  const overdue = (chores || []).filter((c) => dueInfo(c.dueDate).diff < 0).length;

  const quickDateLabel = QUICK_DATES().find(([, v]) => v === quick.dueDate)?.[0] || shortDate(quick.dueDate);
  const whoM = member(quick.who);
  const quickOptions = (
    <>
      <PillMenu icon={CalendarDays} label={quickDateLabel} active value={quick.dueDate} onChange={(v) => setQuick({ ...quick, dueDate: v })}
        options={QUICK_DATES().map(([l, v]) => ({ value: v, label: l, hint: shortDate(v) }))}>
        {({ close }) => <input type="date" className="input mt-1 !py-1.5 text-sm" value={quick.dueDate} onChange={(e) => { if (e.target.value) { setQuick({ ...quick, dueDate: e.target.value }); close(); } }} />}
      </PillMenu>
      <PillMenu icon={Repeat} label={REPEAT[quick.repeat].label} active={quick.repeat > 0} value={quick.repeat} onChange={(v) => setQuick({ ...quick, repeat: v })}
        options={REPEAT.map((r, i) => ({ value: i, label: r.label }))} />
      <PillMenu icon={CircleUserRound} label={whoM ? whoM.name : (REPEAT[quick.repeat].unit ? 'Reihum' : 'Egal wer')} active={!!whoM} value={quick.who} onChange={(v) => setQuick({ ...quick, who: v })}
        options={[{ value: null, label: REPEAT[quick.repeat].unit ? 'Reihum, alle' : 'Egal wer' }, ...members.map((m) => ({ value: m.id, label: REPEAT[quick.repeat].unit ? `${m.name} fängt an` : m.name }))]} />
      <PillMenu icon={Gauge} label={`${quick.points} P`} value={quick.points} onChange={(v) => setQuick({ ...quick, points: v })}
        options={POINTS.map(([p, l]) => ({ value: p, label: `${p} Punkte`, hint: l }))} />
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => { setError(''); setEdit(quickDraft()); }}><SlidersHorizontal className="h-3.5 w-3.5" />Mehr</button>
    </>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Aufgaben" action={tab === 'open' && (
        <ViewMenu prefs={prefs} setPrefs={setPrefs} sorts={[['due', 'Fälligkeit'], ['title', 'Name'], ['points', 'Punkte']]} groups={[['due', 'Fälligkeit'], ['person', 'Person']]} />
      )} />

      <Tabs value={tab} onChange={setTab} className="mb-4" tabs={[['open', 'Haushalt', overdue || null], ['todos', 'To-dos', todoOverdue || null], ['board', 'Punkte'], ['rewards', 'Belohnungen']]} />

      {tab === 'open' && (
        <>
          <QuickAdd value={text} onChange={setText} onSubmit={quickAdd} busy={busy} placeholder="Neue Aufgabe, z. B. Bad putzen" options={quickOptions}
            aiHint="Die KI legt die Aufgabe an, z. B. „Müll rausbringen jeden Dienstag, reihum“" />
          <div className="mb-3"><Chips value={filter} onChange={setFilter} options={[['all', 'Alle'], ['mine', 'Meine']]} /></div>
          {!chores ? <Spinner className="h-6 w-6 text-muted" /> : sorted.length === 0 ? (
            <Empty icon={Sparkles} title="Alles erledigt!" text="Oben eine neue Aufgabe eintippen oder den KI-Knopf nutzen, z. B. für einen ganzen Putzplan." />
          ) : groups.map(([g, list]) => (
            <section key={g || 'all'} className="mb-5">
              {g && <h2 className={`section-title mb-2 ${g === 'Überfällig' ? '!text-danger' : ''}`}>{g} <span className="font-normal opacity-70">· {list.length}</span></h2>}
              <div className="card rows overflow-hidden">
                {list.map((c) => {
                  const due = dueInfo(c.dueDate);
                  const who = member(c.assignee);
                  return (
                    <div key={c.id} className={`flex items-center gap-3 p-3 transition ${justDone === c.id ? 'opacity-40' : ''}`}>
                      <button onClick={() => complete(c)} className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition hover:border-success hover:bg-success hover:text-white ${justDone === c.id ? 'border-success bg-success text-white' : 'border-line text-transparent'}`} aria-label="Erledigt">
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      </button>
                      <IconTile value={c.emoji} fallback="clean" className="bg-sunken text-muted" />
                      <button className="min-w-0 flex-1 text-left" onClick={() => { setError(''); setEdit({ ...c, view: true }); }}>
                        <div className="truncate font-medium">{c.title}</div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs">
                          <span className={due.tone}>{due.date} · {due.label}</span>
                          {c.repeatUnit && <span className="flex items-center gap-1 text-muted"><Repeat className="h-3 w-3" />{repeatLabel(c)}</span>}
                          <span className="text-muted">· {c.points} P{due.diff >= 0 && c.points > 0 ? ' +1' : ''}</span>
                        </div>
                      </button>
                      {who && <Avatar name={who.name} color={who.color} photo={who.photo} size="h-7 w-7 text-[10px]" />}
                      <button onClick={() => setPostpone(c)} className="rounded-lg p-2 text-muted hover:bg-sunken hover:text-ink" title="Verschieben"><CalendarClock className="h-4 w-4" /></button>
                      {c.repeatUnit && c.rotation.length > 1 && <button onClick={async () => { await post(`/api/chores/${c.id}/skip`); load(); }} className="hidden rounded-lg p-2 text-muted hover:bg-sunken hover:text-ink sm:block" title="An nächste Person weitergeben"><SkipForward className="h-4 w-4" /></button>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}

      {tab === 'todos' && <TodoList onCount={setTodoOverdue} openId={openTodo} onOpened={() => setOpenTodo(null)} />}

      {tab === 'board' && stats && (
        <div className="space-y-5">
          {me && (
            <div className="card flex items-center gap-4 p-4">
              <Avatar name={me.name} color={me.color} photo={me.photo} size="h-12 w-12" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className="flex items-center gap-1.5 font-semibold"><ItemIcon value={me.level.icon} fallback="star" className="h-4 w-4 text-accent" />Level {me.level.level} · {me.level.name}</span>
                  {me.streak > 1 && <span className="flex items-center gap-0.5 text-warning"><Flame className="h-4 w-4" />{me.streak} Tage</span>}
                </div>
                <LevelBar level={me.level} />
              </div>
              <div className="text-right"><div className="text-2xl font-semibold">{me.available}</div><div className="text-[11px] text-muted">Punkte frei</div></div>
            </div>
          )}
          <p className="text-center text-xs text-muted">Punkte = Aufwand · +1 wenn pünktlich · +1 wenn du für jemanden einspringst · +5 für jede 7-Tage-Serie</p>
          <Chips value={period} onChange={setPeriod} options={[['week', 'Woche'], ['month', 'Monat'], ['year', 'Jahr'], ['all', 'Gesamt']]} />
          <div className="card rows overflow-hidden">
            {stats.leaderboard.map((p, i) => (
              <div key={p.id} className="p-4">
                <div className="flex items-center gap-3">
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-sm font-semibold ${i === 0 && p.points > 0 ? 'bg-warning/15 text-warning' : 'bg-sunken text-muted'}`}>{i + 1}</span>
                  <Avatar name={p.name} color={p.color} photo={p.photo} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 font-semibold">{p.name}{p.champion && <span className="chip bg-warning/15 text-warning"><Crown className="h-3 w-3" /> Sieger Vormonat</span>}</div>
                    <div className="flex flex-wrap items-center gap-x-1 text-xs text-muted">
                      <ItemIcon value={p.level.icon} fallback="star" className="h-3.5 w-3.5" />{p.level.name} · {p.count} erledigt{p.onTimeRate !== null ? ` · ${p.onTimeRate}% pünktlich` : ''}
                      {p.streak > 1 && <span className="flex items-center gap-0.5"> · <Flame className="h-3 w-3 text-warning" />{p.streak} Tage</span>}
                    </div>
                  </div>
                  <div className="text-right"><div className="text-2xl font-semibold">{p.points}</div><div className="text-[11px] text-muted">{p.bonus ? `davon ${p.bonus} Bonus` : 'Punkte'}</div></div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full" style={{ width: `${p.share}%`, background: p.color }} /></div>
                  <span className="w-10 text-right text-xs text-muted">{p.share}%</span>
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted">Der Balken zeigt den Anteil an der Hausarbeit im gewählten Zeitraum, so sieht man auf einen Blick, ob es fair verteilt ist.</p>
          <section>
            <h2 className="section-title mb-2 flex items-center gap-2"><Trophy className="h-4 w-4" /> Zuletzt erledigt</h2>
            <div className="card rows overflow-hidden">
              {stats.recent.length === 0 && <div className="p-4 text-sm text-muted">Noch nichts erledigt.</div>}
              {stats.recent.map((r) => {
                const who = member(r.userId);
                const undo = r.userId === user.id && Date.now() - new Date(r.doneAt) < 86400000;
                return (
                  <div key={r.id} className="flex items-center gap-3 p-3 text-sm">
                    <Avatar name={who?.name} color={who?.color} photo={who?.photo} size="h-7 w-7 text-[10px]" />
                    <div className="min-w-0 flex-1"><div className="truncate">{r.title}</div>{r.reasons?.length > 0 && <div className="text-[11px] text-success">Bonus: {r.reasons.join(', ')}</div>}</div>
                    <span className="text-xs text-muted">{new Date(r.doneAt).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}</span>
                    <span className="chip bg-success/15 text-success">+{r.points}</span>
                    {undo && <button title="Rückgängig (Punkte abziehen)" className="rounded-full p-1 text-muted hover:text-danger" onClick={async () => { if (await askConfirm({ title: 'Rückgängig machen?', text: 'Die Punkte für diesen Eintrag werden wieder abgezogen.', ok: 'Abziehen', icon: Undo2 })) { await del(`/api/chores/completions/${r.id}`); load(); } }}><Undo2 className="h-4 w-4" /></button>}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {tab === 'rewards' && (
        <div className="space-y-5">
          <div className="card flex items-center gap-3 p-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Gift className="h-5 w-5" /></span>
            <div className="flex-1 text-sm text-muted">Mit gesammelten Punkten Belohnungen einlösen. Ihr legt gemeinsam fest, was es gibt und was es kostet.</div>
            <div className="text-right"><div className="text-2xl font-semibold">{me?.available ?? 0}</div><div className="text-[11px] text-muted">deine Punkte</div></div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {rewards.map((r) => {
              const can = (me?.available ?? 0) >= r.cost;
              return (
                <div key={r.id} className="card flex items-center gap-3 p-3">
                  <button onClick={() => setRewardEdit({ ...r })} title="Bearbeiten"><IconTile value={r.emoji} fallback="gift" className="bg-accent-soft text-accent" /></button>
                  <div className="min-w-0 flex-1"><div className="truncate font-medium">{r.title}</div><div className="text-xs text-muted">{r.cost} Punkte</div></div>
                  <button className={can ? 'btn-primary !px-3 !py-2' : 'btn-ghost !px-3 !py-2 opacity-60'} disabled={!can} onClick={async () => { if (await askConfirm({ title: `„${r.title}“ einlösen?`, text: `Das kostet ${r.cost} Punkte.`, ok: 'Einlösen' })) { try { await post(`/api/rewards/${r.id}/redeem`); load(); } catch (e) { showAlert(e.message); } } }}>{can ? 'Einlösen' : `noch ${r.cost - (me?.available ?? 0)}`}</button>
                </div>
              );
            })}
            <button className="flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-success/35 bg-success/5 p-4 text-sm font-medium text-success hover:bg-success/10" onClick={() => setRewardEdit({ emoji: 'gift', title: '', cost: 30 })}><Plus className="h-4 w-4" /> Belohnung anlegen</button>
          </div>
          {rewards.length === 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">Ideen:</span>
              {REWARD_IDEAS.map(([e, t, c]) => <button key={t} className="pill" onClick={async () => { await post('/api/rewards', { emoji: e, title: t, cost: c }); load(); }}><ItemIcon value={e} className="h-3.5 w-3.5" />{t} · {c} P</button>)}
            </div>
          )}
          {stats?.redemptions?.length > 0 && (
            <section>
              <h2 className="section-title mb-2">Zuletzt eingelöst</h2>
              <div className="card rows overflow-hidden">
                {stats.redemptions.map((r) => { const who = member(r.userId); return <div key={r.id} className="flex items-center gap-3 p-3 text-sm"><Avatar name={who?.name} color={who?.color} photo={who?.photo} size="h-7 w-7 text-[10px]" /><span className="flex-1">{r.title}</span><span className="text-xs text-muted">{new Date(r.at).toLocaleDateString('de-DE')}</span><span className="chip bg-accent-soft text-accent">−{r.cost}</span></div>; })}
              </div>
            </section>
          )}
        </div>
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-28 z-50 flex justify-center px-4 lg:bottom-10">
          <div className="flex items-center gap-2 rounded-xl bg-success px-5 py-3 text-sm font-semibold text-white shadow-xl"><Trophy className="h-4 w-4" />+{toast.points} Punkte{toast.reasons?.length ? ` · Bonus: ${toast.reasons.join(', ')}` : ''}</div>
        </div>
      )}

      <Modal open={!!postpone} onClose={() => setPostpone(null)} title="Verschieben auf …">
        {postpone && <DatePicker value={postpone.dueDate} onChange={async (v) => { await post(`/api/chores/${postpone.id}/postpone`, { dueDate: v }); setPostpone(null); load(); }} />}
      </Modal>

      {rewardEdit && (
        <EntryPage editing title={rewardEdit.id ? 'Belohnung bearbeiten' : 'Neue Belohnung'} onClose={() => setRewardEdit(null)}
          onDelete={rewardEdit.id && (async () => { if (await askDelete('Belohnung löschen?', `„${rewardEdit.title}“ wird endgültig gelöscht.`)) { await del(`/api/rewards/${rewardEdit.id}`); setRewardEdit(null); load(); } })}>
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (rewardEdit.id) await put(`/api/rewards/${rewardEdit.id}`, rewardEdit); else await post('/api/rewards', rewardEdit); setRewardEdit(null); load(); }}>
            <IconPicker set="rewards" value={rewardEdit.emoji} onChange={(v) => setRewardEdit({ ...rewardEdit, emoji: v })} />
            <Field label="Belohnung"><input className="input" required placeholder="z. B. Filmabend aussuchen" value={rewardEdit.title} onChange={(e) => setRewardEdit({ ...rewardEdit, title: e.target.value })} /></Field>
            <Field label="Kostet Punkte"><input className="input" type="number" min={1} required value={rewardEdit.cost} onChange={(e) => setRewardEdit({ ...rewardEdit, cost: Number(e.target.value) })} /></Field>
            <button className="btn-primary w-full">Speichern</button>
          </form>
        </EntryPage>
      )}

      {edit && (
        <EntryPage back="Alle Aufgaben" editing={!edit.view} title={edit.view ? edit.title : edit.id ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}
          icon={<ItemIcon value={edit.emoji} fallback="clean" className="h-4 w-4" />}
          onClose={() => setEdit(edit.view || !edit.id ? null : edit.orig)} onEdit={() => { setError(''); setEdit({ ...edit, view: false, orig: edit }); }} onDelete={edit.id && removeChore}
          action={<DoneButton done={justDone === edit.id} onClick={() => complete(edit)} />}>
        {edit.view && (() => {
          const due = dueInfo(edit.dueDate);
          const who = member(edit.assignee);
          const rot = (edit.rotation || []).map(member).filter(Boolean);
          return (
              <div className="rows">
                <DetailRow icon={CalendarDays}><span className={due.tone}>{due.date} · {due.label}</span></DetailRow>
                <DetailRow icon={Repeat}>{repeatLabel(edit)}</DetailRow>
                <DetailRow icon={CircleUserRound}>
                  {edit.repeatUnit && rot.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">Reihum: {rot.map((m, i) => <span key={m.id} className="flex items-center gap-1.5"><Avatar name={m.name} color={m.color} photo={m.photo} size="h-6 w-6 text-[10px]" />{m.name}{i < rot.length - 1 && <span className="text-muted">→</span>}</span>)}</div>
                  ) : who ? <span className="flex items-center gap-1.5"><Avatar name={who.name} color={who.color} photo={who.photo} size="h-6 w-6 text-[10px]" />{who.name}</span> : 'Egal, wer'}
                </DetailRow>
                <DetailRow icon={Gauge}>{edit.points} Punkte</DetailRow>
                <DetailRow icon={StickyNote}>{edit.notes && <p className="whitespace-pre-wrap">{edit.notes}</p>}</DetailRow>
              </div>
          );
        })()}
        {!edit.view && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Was ist zu tun?"><input className="input" required autoFocus value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value, emoji: edit.emoji || guessIcon(e.target.value) })} placeholder="z. B. Bad putzen" /></Field>
            <Field label="Symbol"><IconPicker set="chores" value={edit.emoji} onChange={(v) => setEdit({ ...edit, emoji: v })} /></Field>
            <Field label={edit.repeatUnit ? 'Nächstes Mal fällig am' : 'Fällig am'}><DatePicker value={edit.dueDate} onChange={(v) => setEdit({ ...edit, dueDate: v })} /></Field>
            <Field label="Wiederholung">
              <div className="grid grid-cols-3 gap-2">
                {REPEAT.map((r) => (
                  <button type="button" key={r.label} onClick={() => setEdit({ ...edit, repeatEvery: r.every, repeatUnit: r.unit })} className={`rounded-full border p-2 text-xs font-medium ${sel(edit.repeatUnit === r.unit && edit.repeatEvery === r.every)}`}>{r.label}</button>
                ))}
              </div>
            </Field>
            {edit.repeatUnit ? (
              <Field label="Reihum, in dieser Reihenfolge" hint="Antippen zum Hinzufügen oder Entfernen. Wer zuerst dran ist, steht vorne.">
                <div className="flex flex-wrap gap-2">
                  {members.map((m) => {
                    const idx = edit.rotation.indexOf(m.id);
                    return (
                      <button type="button" key={m.id} onClick={() => setEdit({ ...edit, rotation: idx >= 0 ? edit.rotation.filter((x) => x !== m.id) : [...edit.rotation, m.id] })} className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm ${idx >= 0 ? sel(true) : 'border-line opacity-60'}`}>
                        <Avatar name={m.name} color={m.color} photo={m.photo} size="h-7 w-7 text-[10px]" /> {m.name} {idx >= 0 && <span className="chip bg-accent text-white">{idx + 1}</span>}
                      </button>
                    );
                  })}
                </div>
              </Field>
            ) : (
              <Field label="Wer macht's?">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setEdit({ ...edit, assignee: null })} className={`rounded-full border px-3 py-1.5 text-sm ${sel(!edit.assignee)}`}>Egal</button>
                  {members.map((m) => (
                    <button type="button" key={m.id} onClick={() => setEdit({ ...edit, assignee: m.id })} className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm ${sel(edit.assignee === m.id)}`}><Avatar name={m.name} color={m.color} photo={m.photo} size="h-7 w-7 text-[10px]" /> {m.name}</button>
                  ))}
                </div>
              </Field>
            )}
            <Field label="Punkte (Aufwand)">
              <div className="flex gap-1">{POINTS.map(([p, l]) => <button type="button" key={p} onClick={() => setEdit({ ...edit, points: p })} className={`flex flex-1 flex-col items-center rounded-xl border py-2 text-sm font-semibold ${sel(edit.points === p)}`}>{p}<span className="text-[10px] font-normal opacity-75">{l}</span></button>)}</div>
            </Field>
            <Field label="Notiz"><textarea className="input" rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <Alert>{error}</Alert>
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Speichern</button>
          </form>
        )}
        </EntryPage>
      )}

      <AssistantButton module="aufgaben" onApplied={load} examples={['Erstelle einen fairen Putzplan für uns', 'Müll rausbringen jeden Dienstag', 'Was ist diese Woche zu tun?']} placeholder="z. B. Fenster putzen nächsten Samstag" />
    </div>
  );
}
