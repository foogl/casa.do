import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Camera, Check, ChefHat, ListChecks, ShoppingCart, Wallet, X } from 'lucide-react';
import { get, post } from '../lib/api.js';
import { Spinner } from './ui.jsx';
import { PromptButton, PromptSend, PromptShell, PromptVoice, promptInput } from './PromptBar.jsx';
import AiIcon from './AiIcon.jsx';

// KI-Status: einmal geladen für alle Seiten. Schlägt die Abfrage fehl (z. B. kurz offline
// oder App aus dem Hintergrund), wird erneut versucht statt die KI dauerhaft auszublenden.
let statusCache = null;
let statusPromise = null;
const statusListeners = new Set();
function loadAiStatus() {
  if (statusCache?.enabled || statusPromise) return;
  statusPromise = get('/api/assistant/status')
    .then((d) => { statusCache = d; statusListeners.forEach((f) => f(d)); })
    .catch(() => { setTimeout(loadAiStatus, 15_000); })
    .finally(() => { statusPromise = null; });
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', loadAiStatus);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loadAiStatus(); });
}
export function useAiStatus() {
  const [s, setS] = useState(statusCache);
  useEffect(() => {
    statusListeners.add(setS);
    if (statusCache) setS(statusCache);
    loadAiStatus();
    return () => statusListeners.delete(setS);
  }, []);
  return s;
}

const fmtDate = (s) => {
  try { return new Date(s).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return s; }
};

function Block({ icon: Icon, title, children }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 font-semibold"><Icon className="h-4 w-4 text-accent" />{title}</div>
      <div className="mt-0.5 pl-[22px] text-muted">{children}</div>
    </div>
  );
}

function ActionPreview({ actions }) {
  const a = actions;
  return (
    <div className="space-y-2 text-sm">
      {a.shopping_items?.length > 0 && <Block icon={ShoppingCart} title="Einkauf">{a.shopping_items.map((i) => `${i.quantity ? `${i.quantity} ` : ''}${i.name}`).join(', ')}</Block>}
      {a.tasks?.length > 0 && <Block icon={Check} title="Aufgaben">{a.tasks.map((t, i) => <div key={i}>{t.title}{t.assignee ? ` · ${t.assignee}` : ''}{t.due_date ? ` · fällig ${new Date(`${t.due_date}T12:00`).toLocaleDateString('de-DE')}` : ''}{t.repeat_unit ? ` · alle ${t.repeat_every || 1} ${{ day: 'Tag(e)', week: 'Woche(n)', month: 'Monat(e)' }[t.repeat_unit]}` : ''}</div>)}</Block>}
      {a.events?.length > 0 && <Block icon={CalendarDays} title="Termine">{a.events.map((e, i) => <div key={i}>{e.title} · {e.all_day ? new Date(e.start).toLocaleDateString('de-DE') : fmtDate(e.start)}</div>)}</Block>}
      {a.transactions?.length > 0 && <Block icon={Wallet} title="Budget">{a.transactions.map((t, i) => <div key={i}>{t.description}: {Number(t.amount).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}</div>)}</Block>}
      {a.complete_tasks?.length > 0 && <Block icon={ListChecks} title="Als erledigt abhaken">{a.complete_tasks.join(', ')}</Block>}
      {a.check_items?.length > 0 && <Block icon={Check} title="Als gekauft abhaken">{a.check_items.join(', ')}</Block>}
      {a.recipe && <Block icon={ChefHat} title="Rezept">{a.recipe.title} ({a.recipe.ingredients?.length || 0} Zutaten)</Block>}
    </div>
  );
}

const hasActions = (a) => a && (a.shopping_items?.length || a.tasks?.length || a.events?.length || a.transactions?.length || a.recipe || a.complete_tasks?.length || a.check_items?.length);

// Verlauf bleibt erhalten, wenn man zwischen Bereichen wechselt (nur im Arbeitsspeicher, nicht gespeichert)
const chatStore = {};

export function resizeImage(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85);
      resolve({ mediaType: 'image/jpeg', data: url.split(',')[1], preview: url });
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

export function AssistantChat({ module = 'start', placeholder = 'Frag mich etwas …', examples = [], onApplied, full = false, inline = false, initial = '' }) {
  const [messages, setMessagesRaw] = useState(() => chatStore[module] || []);
  const setMessages = (fn) => setMessagesRaw((m) => { const n = typeof fn === 'function' ? fn(m) : fn; chatStore[module] = n; return n; });
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const endRef = useRef(null);
  const scrollRef = useRef(null);
  useEffect(() => { const el = scrollRef.current; if (el && messages.length) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }, [messages, busy]);
  const sentInitial = useRef(false);
  useEffect(() => { if (initial && !sentInitial.current) { sentInitial.current = true; send(initial); } }, [initial]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(msg = text) {
    if (!msg.trim() || busy) return;
    const history = messages.filter((m) => m.text).slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((m) => [...m, { role: 'user', text: msg, image: image?.preview }]);
    setText('');
    const img = image; setImage(null);
    setBusy(true);
    try {
      const r = await post('/api/assistant', { module, message: msg, history, ...(img ? { image: { mediaType: img.mediaType, data: img.data } } : {}) });
      setMessages((m) => [...m, { role: 'assistant', text: r.reply, actions: hasActions(r.actions) ? r.actions : null, suggestions: r.suggestions || [] }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', error: e.message }]);
    } finally { setBusy(false); }
  }

  async function apply(i) {
    const msg = messages[i];
    setMessages((m) => m.map((x, j) => (j === i ? { ...x, applying: true } : x)));
    try {
      const r = await post('/api/assistant/apply', { actions: msg.actions });
      setMessages((m) => m.map((x, j) => (j === i ? { ...x, applying: false, applied: r } : x)));
      onApplied?.(r);
    } catch (e) {
      setMessages((m) => m.map((x, j) => (j === i ? { ...x, applying: false, applyError: e.message } : x)));
    }
  }

  return (
    <div className={`flex flex-col ${inline ? '' : full ? 'min-h-0 flex-1' : 'h-[70vh] max-h-[620px]'}`}>
      <div ref={scrollRef} className={`min-h-0 space-y-3 overflow-y-auto overscroll-contain ${inline ? `max-h-[55vh] ${messages.length ? 'pb-3' : ''}` : 'flex-1 pb-3'}`}>
        {messages.length === 0 && inline && examples.length > 0 && (
          <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-3">
            {examples.map((ex) => { const t = typeof ex === 'string' ? ex : ex.text; return <button key={t} onClick={() => send(t)} className="ai-chip">{t}</button>; })}
          </div>
        )}
        {messages.length === 0 && !inline && (
          <div className="space-y-3 py-4 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-ai-soft text-ai"><AiIcon className="h-7 w-7" /></div>
            <p className="text-sm text-muted">Sag mir, was ich erledigen soll. Ich bereite alles vor, du bestätigst.</p>
            <div className="flex flex-wrap justify-center gap-2">
              {examples.map((ex) => <button key={ex} onClick={() => send(ex)} className="ai-chip !shrink !whitespace-normal">{ex}</button>)}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${m.role === 'user' ? 'rounded-br-md bg-accent text-white' : 'rounded-bl-md bg-sunken'}`}>
              {m.image && <img src={m.image} alt="" className="mb-2 max-h-40 rounded-xl" />}
              {m.error ? <span className="text-danger">{m.error}</span> : <span className="whitespace-pre-wrap">{m.text}</span>}
              {m.actions && (
                <div className="mt-3 rounded-xl border border-line bg-surface p-3 text-ink">
                  <ActionPreview actions={m.actions} />
                  {m.applied ? (
                    <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-success"><Check className="h-4 w-4" /> Übernommen{m.applied.completed ? ` · ${m.applied.completed} erledigt` : ''}{m.applied.checked ? ` · ${m.applied.checked} abgehakt` : ''}{m.applied.recipe && <Link to={`/rezepte/${m.applied.recipe}`} className="ml-2 underline">Rezept öffnen</Link>}</div>
                  ) : (
                    <button className="btn-primary mt-3 w-full !py-2" disabled={m.applying} onClick={() => apply(i)}>{m.applying ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />} Übernehmen</button>
                  )}
                  {m.applyError && <div className="mt-2 text-xs text-danger">{m.applyError}</div>}
                </div>
              )}
              {m.suggestions?.length > 0 && i === messages.length - 1 && !busy && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {m.suggestions.map((x) => <button key={x} onClick={() => send(x)} className="ai-chip !shrink !whitespace-normal text-left !text-accent">{x}</button>)}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="flex justify-start"><div className="rounded-2xl rounded-bl-md bg-sunken px-4 py-3"><Spinner className="h-4 w-4 text-accent" /></div></div>}
        <div ref={endRef} />
      </div>
      {image && (
        <div className="mb-2 flex items-center gap-2"><img src={image.preview} alt="" className="h-14 rounded-xl" /><button onClick={() => setImage(null)} className="rounded-full p-1 hover:bg-sunken"><X className="h-4 w-4" /></button></div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImage(await resizeImage(f)); e.target.value = ''; }} />
        <PromptShell left={<PromptButton title="Foto anhängen" onClick={() => fileRef.current?.click()}><Camera className="h-5 w-5" /></PromptButton>}
          right={<><PromptVoice value={text} onChange={setText} /><PromptSend ready={!!text.trim()} busy={busy} label="Senden" /></>}>
        <textarea rows={1} className="max-h-32 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] leading-6 outline-none [field-sizing:content] placeholder:text-muted" placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        </PromptShell>
      </form>
      {inline && messages.length > 0 && <button onClick={() => setMessages([])} className="mt-2 self-end text-xs text-muted hover:text-ink">Neues Gespräch</button>}
    </div>
  );
}

/* ---------- Assistent als Fenster, aus jeder Seite heraus zu öffnen ---------- */
const Ctx = createContext(null);

export function AssistantProvider({ children }) {
  const [page, setPage] = useState({});
  const [open, setOpen] = useState(null);
  const openAssistant = useCallback((text = '', extra = {}) => setOpen({ text, key: Date.now(), ...extra }), []);
  const cfg = { ...page, ...(open || {}) };
  return (
    <Ctx.Provider value={{ openAssistant, setPage }}>
      {children}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center" onClick={() => setOpen(null)}>
          <div className="card w-full max-w-lg rounded-b-none p-4 shadow-2xl sm:rounded-2xl sm:p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-semibold"><span className="grid h-8 w-8 place-items-center rounded-lg bg-ai-soft text-ai"><AiIcon className="h-5 w-5" /></span> KI-Assistent</h2>
              <button className="icon-btn" onClick={() => setOpen(null)} aria-label="Schließen"><X className="h-4 w-4" /></button>
            </div>
            <AssistantChat key={open.key} module={cfg.module || 'start'} examples={cfg.examples || []} placeholder={cfg.placeholder} onApplied={cfg.onApplied} initial={open.text} />
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

export const useAssistant = () => useContext(Ctx) || { openAssistant: () => {}, setPage: () => {} };

/** Meldet Bereich, Beispiele und Aktualisierung der aktuellen Seite an den Assistenten (kein eigener Knopf mehr) */
export default function AssistantButton({ module, examples, placeholder, onApplied }) {
  const { setPage } = useAssistant();
  const ref = useRef(onApplied);
  ref.current = onApplied;
  useEffect(() => {
    setPage({ module, examples, placeholder, onApplied: (r) => ref.current?.(r) });
    return () => setPage({});
  }, [module]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
