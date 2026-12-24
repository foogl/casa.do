import { brandIcon } from '../lib/brand.js';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Bell, CalendarDays, Check, ChevronDown, ChevronUp, ListChecks, MoreHorizontal, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { MODULES } from '../lib/modules.js';
import { get, iconUrl, post } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { showAlert } from '../components/Dialog.jsx';
import { Spinner } from '../components/ui.jsx';
import { PromptAi, PromptSend, PromptShell, PromptVoice, promptInput } from '../components/PromptBar.jsx';
import AiIcon from '../components/AiIcon.jsx';
import { MealWeek, todayYmd } from '../components/Meals.jsx';
import { ItemIcon } from '../lib/icons.jsx';
import { useUiPrefs } from '../lib/uiPrefs.jsx';
import { useAiStatus, useAssistant } from '../components/Assistant.jsx';
import { enablePush, isIos, isStandalone, pushSupported } from '../lib/push.js';
import { isNativeApp } from '../lib/install.js';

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
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-ai-soft text-ai"><AiIcon className="h-5 w-5" /></span>
        <span className="flex-1 text-sm"><b>KI-Assistent einrichten</b><span className="text-muted"> – dann kannst du hier mit allen Bereichen schreiben.</span></span>
        <ArrowUpRight className="h-4 w-4 text-muted" />
      </Link>
    ) : null;
  }
  return (
    <div className="mb-5">
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { openAssistant(text.trim()); setText(''); } }}>
        <PromptShell right={<><PromptAi title="KI fragen" onClick={() => (text.trim() ? (openAssistant(text.trim()), setText('')) : openAssistant())} /><PromptVoice value={text} onChange={setText} /><PromptSend ready={!!text.trim()} label="Fragen" /></>}>
          <input value={text} onChange={(e) => setText(e.target.value)} className={promptInput} placeholder="Was kann ich für euch tun? z. B. „Milch ist alle“" />
        </PromptShell>
      </form>
      {sugg.length > 0 && (
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
          {sugg.map((s) => <button key={s.text} onClick={() => openAssistant(s.text)} className="ai-chip">{s.text}</button>)}
        </div>
      )}
    </div>
  );
}

/** Nur im Browser: die Android-App fragt selbst nach Benachrichtigungen, und ihre Ansicht kennt kein `Notification` */
function PushBanner() {
  const [show, setShow] = useState(() => !isNativeApp() && pushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'default' && !localStorage.getItem('push-banner-dismissed'));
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
      {l.open > 0 && <span className="absolute right-3 top-3 grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-xs font-semibold" style={{ background: `${color}1f`, color }}>{l.open}</span>}
    </Link>
  );
}

export function SystemTile({ s, status }) {
  const st = status?.[s.id];
  return (
    <a href={s.url} target="_blank" rel="noopener" className="card group flex items-center gap-3.5 p-3.5 transition hover:border-accent/40">
      <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 ring-1 ring-line">
        {iconUrl(s.icon) || brandIcon(s.name) ? <img src={iconUrl(s.icon) || brandIcon(s.name)} alt="" className="h-7 w-7" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <span className="font-semibold">{s.name[0]}</span>}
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

const WEEK_STEP = 5; // so viele Einträge zeigt „Diese Woche“ zuerst und je Tipp auf „weitere“

/** Termine, Haushaltsaufgaben und To-dos (inkl. Google Tasks) der nächsten 7 Tage in einer Liste – gleiche Daten wie das Widget */
function WeekPanel({ days, onDone }) {
  const nav = useNavigate();
  const [checked, setChecked] = useState(() => new Set()); // gerade abgehakt, bis die Liste neu geladen ist
  const [limit, setLimit] = useState(WEEK_STEP);
  const key = (i) => `${i.type}:${i.id}`;

  async function complete(i) {
    const k = key(i);
    if (checked.has(k)) return;
    setChecked((s) => new Set(s).add(k));
    try {
      await post(i.type === 'todo' ? `/api/todos/${i.id}/done` : `/api/chores/${i.id}/complete`, i.type === 'todo' ? { done: true } : undefined);
      await new Promise((r) => { setTimeout(r, 500); });
      await onDone();
    } catch (e) { showAlert(e.message); }
    setChecked((s) => { const n = new Set(s); n.delete(k); return n; });
  }

  // Mehrtägige Termine nur einmal zeigen, dafür mit „bis …“
  const lastDay = new Map();
  for (const d of days) for (const i of d.items) if (i.type === 'event') lastDay.set(key(i), d);
  const seen = new Set();
  const all = days.map((d) => ({ ...d, items: d.items.filter((i) => i.type !== 'event' || (!seen.has(key(i)) && seen.add(key(i)))) })).filter((d) => d.items.length);
  const total = all.reduce((n, d) => n + d.items.length, 0);
  let left = limit;
  const groups = all.map((d) => { const items = d.items.slice(0, left); left -= items.length; return { ...d, items }; }).filter((d) => d.items.length);
  const more = Math.min(WEEK_STEP, total - limit);

  const subtitle = (i, d) => {
    if (i.type !== 'event') return i.subtitle;
    const last = lastDay.get(key(i));
    return [
      i.time ? (i.endTime && last.date === d.date && i.endTime !== i.time ? `${i.time} – ${i.endTime}` : i.time) : (i.allDay ? 'ganztägig' : null),
      last.date !== d.date ? `bis ${last.label}` : null,
      i.subtitle,
    ].filter(Boolean).join(' · ');
  };

  return (
    <section className="panel">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">Diese Woche</h2>
        <button className="icon-btn" onClick={() => nav('/kalender')} title="Kalender öffnen"><MoreHorizontal className="h-4 w-4" /></button>
      </div>
      {groups.length === 0 ? <p className="py-6 text-center text-sm text-muted">Diese Woche steht nichts an.</p> : groups.map((d) => (
        <div key={d.date} className="mb-4 last:mb-0">
          <h3 className="section-title mb-1">{d.label}</h3>
          <div className="rows">
            {d.items.map((i) => {
              const done = checked.has(key(i));
              const sub = subtitle(i, d);
              return (
                <div key={key(i)} className="flex items-center gap-3 py-2.5">
                  <button type="button" onClick={() => nav(i.open)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: `${i.color}22`, color: i.color }}>
                      {i.type === 'chore' ? <ItemIcon value={i.icon} fallback="clean" /> : i.type === 'todo' ? <ListChecks className="h-[18px] w-[18px]" strokeWidth={1.8} /> : <CalendarDays className="h-[18px] w-[18px]" strokeWidth={1.8} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm font-medium ${done ? 'text-muted line-through' : ''}`}>{i.title}</span>
                      {sub && <span className={`block truncate text-xs ${i.overdue ? 'text-danger' : 'text-muted'}`}>{sub}</span>}
                    </span>
                  </button>
                  {i.type !== 'event' && (
                    <button type="button" onClick={() => complete(i)} disabled={done} aria-label={`${i.title} erledigt`} className="group -m-2 shrink-0 p-2">
                      <span className={`grid h-6 w-6 place-items-center rounded-full border-2 transition group-hover:border-success group-hover:bg-success group-hover:text-white ${done ? 'border-success bg-success text-white' : 'border-line text-transparent'}`}><Check className="h-3.5 w-3.5" strokeWidth={3} /></span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {total > WEEK_STEP && (
        <div className="btn-row mt-3 justify-center">
          {more > 0 && <button type="button" className="pill" onClick={() => setLimit(limit + WEEK_STEP)}><ChevronDown className="h-3.5 w-3.5" />{more} weitere</button>}
          {limit > WEEK_STEP && <button type="button" className="pill" onClick={() => setLimit(WEEK_STEP)}><ChevronUp className="h-3.5 w-3.5" />Weniger</button>}
        </div>
      )}
    </section>
  );
}

export default function Home() {
  const { user, household } = useAuth();
  const ui = useUiPrefs();
  const [d, setD] = useState(null);
  const [week, setWeek] = useState(null);
  const [systems, setSystems] = useState([]);
  const [status, setStatus] = useState(null);

  const load = useCallback(() => Promise.all([
    get('/api/dashboard').then(setD).catch(() => {}),
    get('/api/app/timeline?days=7').then((t) => setWeek(t.days)).catch(() => {}),
  ]), []);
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
  useLive('todos', load);
  useLive('calendar', load);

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

      {!week ? <Spinner className="h-6 w-6 text-muted" /> : <WeekPanel days={week} onDone={load} />}
      {tiles.length > 0 && (
        <section className="mt-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="section-title">Systeme</h2>
            {user.role === 'admin' && <Link to="/systeme" className="text-sm font-medium text-accent hover:underline">Verwalten</Link>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tiles.map((s) => <SystemTile key={s.id} s={s} status={status} />)}
          </div>
        </section>
      )}
    </div>
  );
}
