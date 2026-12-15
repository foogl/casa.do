import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, CalendarClock, CheckSquare, MoreHorizontal, Send, ShoppingCart, Sparkles, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { MODULES } from '../lib/modules.js';
import { get, iconUrl, post } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import EventModal, { fromEvent } from '../components/EventModal.jsx';
import { ExternalEventDetail } from './Calendar.jsx';
import { Spinner } from '../components/ui.jsx';
import { MealWeek, todayYmd } from '../components/Meals.jsx';
import { ItemIcon } from '../lib/icons.jsx';
import { useUiPrefs } from '../lib/uiPrefs.jsx';
import { useAiStatus, useAssistant } from '../components/Assistant.jsx';
import { enablePush, isIos, isStandalone, pushSupported } from '../lib/push.js';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Gute Nacht';
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Hallo';
  if (h < 22) return 'Guten Abend';
  return 'Gute Nacht';
}

/** Eingabe für die KI – gleiches Muster wie auf allen Seiten */
function AskBar() {
  const ai = useAiStatus();
  const { user } = useAuth();
  const { openAssistant } = useAssistant();
  const [text, setText] = useState('');
  const [sugg, setSugg] = useState([]);
  useEffect(() => { if (ai?.enabled) get('/api/assistant/suggestions').then(setSugg).catch(() => {}); }, [ai?.enabled]);
  if (!ai) return null;
  if (!ai.enabled) {
    return user.role === 'admin' ? (
      <Link to="/einstellungen" className="card mb-5 flex items-center gap-3 p-3.5 transition hover:border-accent/40">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent"><Sparkles className="h-[18px] w-[18px]" /></span>
        <span className="flex-1 text-sm"><b>KI-Assistent einrichten</b><span className="text-muted"> – dann kannst du hier mit allen Bereichen schreiben.</span></span>
        <ArrowUpRight className="h-4 w-4 text-muted" />
      </Link>
    ) : null;
  }
  return (
    <div className="mb-5">
      <form className="card flex items-center gap-1.5 p-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { openAssistant(text.trim()); setText(''); } }}>
        <span className="grid h-9 w-9 shrink-0 place-items-center text-accent"><Sparkles className="h-5 w-5" /></span>
        <input value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-muted" placeholder="Was kann ich für euch tun? z. B. „Milch ist alle“" />
        <button className="btn-primary h-9 !px-3" disabled={!text.trim()}><Send className="h-4 w-4" /><span className="hidden sm:inline">Fragen</span></button>
      </form>
      {sugg.length > 0 && (
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {sugg.map((s) => <button key={s.text} onClick={() => openAssistant(s.text)} className="pill">{s.text}</button>)}
        </div>
      )}
    </div>
  );
}

function PushBanner() {
  const [show, setShow] = useState(() => pushSupported() && Notification.permission === 'default' && !localStorage.getItem('push-banner-dismissed'));
  const [error, setError] = useState('');
  if (!show) return null;
  const dismiss = () => { localStorage.setItem('push-banner-dismissed', '1'); setShow(false); };
  const needsInstall = isIos() && !isStandalone();
  return (
    <div className="card mb-5 flex items-start gap-3 p-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning"><Bell className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">Benachrichtigungen aktivieren?</div>
        <div className="text-sm text-muted">{needsInstall ? 'Auf dem iPhone: erst „Teilen → Zum Home-Bildschirm“, dann die App von dort öffnen.' : 'Erinnerungen an Termine, „du bist dran“ beim Putzplan und neue Einkäufe.'}</div>
        {error && <div className="mt-1 text-xs text-danger">{error}</div>}
        {!needsInstall && <button className="btn-primary mt-3 !py-2" onClick={async () => { try { await enablePush(); setShow(false); } catch (e) { setError(e.message); } }}>Aktivieren</button>}
      </div>
      <button onClick={dismiss} className="icon-btn" aria-label="Später"><X className="h-4 w-4" /></button>
    </div>
  );
}

/** Kachel eines Bereichs (Aufgaben, Einkauf …) mit zartem Farbton und Zähler */
function ModuleTile({ m, badge }) {
  return (
    <Link to={`/${m.id}`} className="card group relative flex flex-col p-4 transition hover:-translate-y-0.5 hover:border-[var(--tile)] sm:p-5" style={{ '--tile': `${m.color}66` }}>
      <span className="mb-4 grid h-11 w-11 place-items-center rounded-xl transition group-hover:scale-105" style={{ background: `${m.color}1f`, color: m.color }}>
        <m.icon className="h-[22px] w-[22px]" strokeWidth={1.8} />
      </span>
      <span className="font-semibold">{m.title}</span>
      <span className="text-xs text-muted">{m.subtitle}</span>
      {badge > 0 && <span className="absolute right-3 top-3 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold" style={{ background: `${m.color}1f`, color: m.color }}>{badge}</span>}
    </Link>
  );
}

/** Einkaufsliste als eigene Kachel (im Profil bzw. beim Bearbeiten der Liste einschaltbar) */
function ListTile({ l }) {
  const color = '#10b981';
  return (
    <Link to={`/einkauf?liste=${l.id}`} className="card group relative flex flex-col p-4 transition hover:-translate-y-0.5 hover:border-[var(--tile)] sm:p-5" style={{ '--tile': `${color}66` }}>
      <span className="mb-4 grid h-11 w-11 place-items-center rounded-xl transition group-hover:scale-105" style={{ background: `${color}1f`, color }}>
        <ItemIcon value={l.emoji} fallback="cart" className="h-[22px] w-[22px]" />
      </span>
      <span className="truncate font-semibold">{l.name}</span>
      <span className="text-xs text-muted">{l.open ? `${l.open} offen` : 'Alles besorgt'}</span>
      {l.open > 0 && <span className="absolute right-3 top-3 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold" style={{ background: `${color}1f`, color }}>{l.open}</span>}
    </Link>
  );
}

export function SystemTile({ s, status }) {
  const st = status?.[s.id];
  return (
    <a href={s.url} target="_blank" rel="noopener" className="card group flex items-center gap-3.5 p-3.5 transition hover:border-accent/40">
      <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 ring-1 ring-line">
        {s.icon ? <img src={iconUrl(s.icon)} alt="" className="h-7 w-7" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <span className="font-semibold">{s.name[0]}</span>}
        <span className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full ring-2 ring-surface ${st ? (st.up ? 'bg-success' : 'bg-danger') : 'bg-muted'}`} title={st ? (st.up ? 'Online' : 'Nicht erreichbar') : 'Prüfe …'} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{s.name}</div>
        <div className="truncate text-xs text-muted">{s.description || s.subdomain}</div>
      </div>
      <ArrowUpRight className="h-4 w-4 text-muted transition group-hover:text-accent" />
    </a>
  );
}

const TABS = [['tasks', 'Aufgaben', CheckSquare], ['events', 'Termine', CalendarClock], ['shopping', 'Einkauf', ShoppingCart]];

function WeekPanel({ d, onDone }) {
  const nav = useNavigate();
  const [tab, setTab] = useState('tasks');
  const [items, setItems] = useState(null);
  const [shopList, setShopList] = useState('');
  const [event, setEvent] = useState(null); // geöffneter Termin
  useEffect(() => {
    if (tab === 'shopping') {
      const id = d.shopping.lists.find((l) => l.open > 0)?.id || d.shopping.lists[0]?.id;
      setShopList(id || '');
      if (id) get(`/api/shopping/lists/${id}/items`).then((x) => setItems(x.filter((i) => !i.checked).slice(0, 6))); else setItems([]);
    }
  }, [tab, d]);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="panel">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">Diese Woche</h2>
        <button className="icon-btn" onClick={() => nav(tab === 'tasks' ? '/aufgaben' : tab === 'events' ? '/termine' : '/einkauf')} title="Alle anzeigen"><MoreHorizontal className="h-4 w-4" /></button>
      </div>
      <div className="mb-3 grid grid-cols-3 gap-2">
        {TABS.map(([k, l, I]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex flex-col items-center gap-1 rounded-xl border py-2.5 text-xs font-medium transition ${tab === k ? 'border-accent text-accent' : 'border-line text-muted hover:text-ink'}`}>
            <I className="h-5 w-5" strokeWidth={1.7} />{l}
          </button>
        ))}
      </div>
      <div className="rows">
        {tab === 'tasks' && (d.tasks.mine.length === 0 ? <p className="py-6 text-center text-sm text-muted">Für dich ist heute nichts fällig.</p> : d.tasks.mine.map((c) => (
          <div key={c.id} className="flex items-center gap-3 py-2.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-muted"><ItemIcon value={c.icon} fallback="clean" /></span>
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => nav(`/aufgaben?aufgabe=${c.id}`)}><div className="truncate text-sm font-medium">{c.title}</div><div className={`text-xs ${c.dueDate < today ? 'text-danger' : 'text-muted'}`}>fällig {new Date(`${c.dueDate}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })}</div></button>
            <span className="text-sm text-muted">{c.points} P</span>
            <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={async () => { await post(`/api/chores/${c.id}/complete`); onDone(); }}>Erledigt</button>
          </div>
        )))}
        {tab === 'events' && (d.events.length === 0 ? <p className="py-6 text-center text-sm text-muted">Keine Termine in den nächsten zwei Wochen.</p> : d.events.map((e) => (
          <button type="button" key={e.id} onClick={() => setEvent(e)} className="flex w-full items-center gap-3 py-2.5 text-left">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: e.color }}>
              <span className="text-center leading-none"><span className="block text-sm font-semibold">{new Date(e.start).getDate()}</span><span className="block text-[9px] uppercase">{new Date(e.start).toLocaleDateString('de-DE', { month: 'short' })}</span></span>
            </span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{e.title}</div><div className="text-xs text-muted">{new Date(e.start).toLocaleDateString('de-DE', { weekday: 'long' })}{e.allDay ? ' · ganztägig' : ` · ${new Date(e.start).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`}</div></div>
            {e.location && <span className="hidden max-w-[30%] truncate text-xs text-muted sm:block">{e.location}</span>}
          </button>
        )))}
        {tab === 'shopping' && (!items ? <div className="py-6"><Spinner className="mx-auto h-5 w-5 text-muted" /></div> : items.length === 0 ? <p className="py-6 text-center text-sm text-muted">Die Einkaufsliste ist leer.</p> : items.map((i) => (
          <button type="button" key={i.id} onClick={() => nav(`/einkauf?liste=${shopList}`)} className="flex w-full items-center gap-3 py-2.5 text-left">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-muted"><ShoppingCart className="h-[18px] w-[18px]" strokeWidth={1.8} /></span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{i.name}</div><div className="text-xs text-muted">{i.category}</div></div>
            <span className="text-sm text-muted">{i.quantity}</span>
          </button>
        )))}
      </div>
      {event && event.source !== 'external' && <EventModal event={fromEvent(event)} onClose={() => setEvent(null)} onSaved={onDone} />}
      <ExternalEventDetail detail={event?.source === 'external' ? event : null} onClose={() => setEvent(null)} />
    </section>
  );
}

export default function Home() {
  const { user, household } = useAuth();
  const ui = useUiPrefs();
  const [d, setD] = useState(null);
  const [systems, setSystems] = useState([]);
  const [status, setStatus] = useState(null);

  const load = useCallback(() => get('/api/dashboard').then(setD).catch(() => {}), []);
  useEffect(() => {
    load();
    get('/api/systems').then(setSystems).catch(() => {});
    const st = () => get('/api/systems/status').then(setStatus).catch(() => {});
    st();
    const t = setInterval(st, 60_000);
    return () => clearInterval(t);
  }, [load]);
  useLive('chores', load);
  useLive('shopping', load);

  const tiles = systems.filter((s) => s.showTile);
  const badges = d ? { aufgaben: d.tasks.mine.length, einkauf: d.shopping.open, termine: d.events.length } : {};

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{greeting()}, {user.name.split(' ')[0]}</h1>
        <p className="mt-0.5 text-sm text-muted">{household?.name || 'Start'} <span className="mx-1">·</span> {new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>

      <AskBar />
      <PushBanner />

      <section className="mb-5">
        <h2 className="section-title mb-3">Haushalt</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {MODULES.filter((m) => m.ready).map((m) => <ModuleTile key={m.id} m={m} badge={badges[m.id]} />)}
          {(ui.prefs.tiles || []).map((k) => ui.lists.find((l) => `list:${l.id}` === k)).filter(Boolean).map((l) => <ListTile key={l.id} l={l} />)}
        </div>
      </section>

      <section className="mb-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="section-title">Essensplan</h2>
          <Link to="/essensplan" className="text-sm font-medium text-accent hover:underline">Öffnen</Link>
        </div>
        <MealWeek start={todayYmd()} compact />
      </section>

      {!d ? <Spinner className="h-6 w-6 text-muted" /> : <WeekPanel d={d} onDone={load} />}
      {tiles.length > 0 && (
        <section className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">Systeme</h2>
            {user.role === 'admin' && <Link to="/systeme" className="text-sm font-medium text-accent hover:underline">Verwalten</Link>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tiles.map((s) => <SystemTile key={s.id} s={s} status={status} />)}
          </div>
        </section>
      )}
    </div>
  );
}
