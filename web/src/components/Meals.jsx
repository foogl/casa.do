// Essensplan: eine Kachel je Tag (Dashboard und Seite „Essensplan“), Dialoge zum Planen und Einkaufen
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, ChefHat, Clock, CookingPot, Minus, Plus, ShoppingCart, StickyNote, Users, X } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { matchRecipe, scale } from '../lib/recipes.js';
import EntryPage from './EntryPage.jsx';
import { askDelete } from './Dialog.jsx';
import { Alert, Chips, DetailRow, Field, Modal, Spinner } from './ui.jsx';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayYmd = () => ymd(new Date());
export const addDays = (day, n) => { const d = new Date(`${day}T12:00`); d.setDate(d.getDate() + n); return ymd(d); };
const fmt = (day, opts) => new Date(`${day}T12:00`).toLocaleDateString('de-DE', opts);
const KINDS = [['breakfast', 'Frühstück'], ['lunch', 'Mittag'], ['dinner', 'Abend']];
const kindLabel = (k) => KINDS.find(([x]) => x === k)?.[1];

function dayName(day) {
  const today = todayYmd();
  if (day === today) return 'Heute';
  if (day === addDays(today, 1)) return 'Morgen';
  return fmt(day, { weekday: 'long' });
}

/** Gericht eintragen oder ändern: Rezept auswählen oder freien Text eingeben */
export function MealForm({ initial, recipes, onSaved }) {
  const [m, setM] = useState({ kind: 'dinner', recipeId: null, title: '', servings: null, note: '', ...initial });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const recipe = recipes?.find((r) => r.id === m.recipeId);
  const hits = m.recipeId ? [] : (recipes || [])
    .map((r) => [r, matchRecipe(r, m.title)]).filter(([, s]) => s !== null)
    .sort(([a, x], [b, y]) => (y - x) || (b.favorite - a.favorite) || a.title.localeCompare(b.title, 'de')).map(([r]) => r);
  const persons = m.servings || recipe?.servings || 2;
  const pick = (r) => setM({ ...m, recipeId: r.id, title: r.title, servings: Number(localStorage.getItem('recipePersons')) || r.servings });

  async function save(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const body = { day: m.day, kind: m.kind, recipeId: m.recipeId, title: m.title, servings: m.recipeId ? persons : null, note: m.note };
      onSaved(m.id ? await put(`/api/meals/${m.id}`, body) : await post('/api/meals', body));
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <form className="space-y-4" onSubmit={save}>
      {m.recipeId ? (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 p-2.5">
          <Thumb src={recipe?.imageUrl} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">{m.title}</span>
          <button type="button" className="icon-btn" onClick={() => setM({ ...m, recipeId: null, title: '' })} aria-label="Anderes Gericht"><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <div>
          <Field label="Was gibt es?"><input className="input" autoFocus required maxLength={200} value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} placeholder="Rezept suchen oder frei eintragen, z. B. Reste" /></Field>
          {!recipes ? <Spinner className="mt-3 h-5 w-5 text-muted" /> : (
            <div className="mt-2 h-52 overflow-y-auto rounded-xl border border-line p-1">
              {hits.length === 0 && <p className="p-3 text-sm text-muted">Kein passendes Rezept. Mit „Speichern“ wird der Text so eingetragen.</p>}
              {hits.map((r) => (
                <button key={r.id} type="button" onClick={() => pick(r)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-sunken">
                  <Thumb src={r.imageUrl} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.title}</span>
                  {(r.prepMinutes || r.cookMinutes) ? <span className="shrink-0 text-xs text-muted">{(r.prepMinutes || 0) + (r.cookMinutes || 0)} Min</span> : null}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tag"><input type="date" required className="input" value={m.day} onChange={(e) => setM({ ...m, day: e.target.value })} /></Field>
        {m.recipeId && (
          <div>
            <span className="label">Personen</span>
            <div className="flex items-center gap-2 pt-1">
              <button type="button" className="icon-remove" onClick={() => setM({ ...m, servings: Math.max(1, persons - 1) })} aria-label="Weniger"><Minus className="h-4 w-4" /></button>
              <span className="w-8 text-center text-lg font-bold">{persons}</span>
              <button type="button" className="icon-add" onClick={() => setM({ ...m, servings: Math.min(50, persons + 1) })} aria-label="Mehr"><Plus className="h-4 w-4" /></button>
            </div>
          </div>
        )}
      </div>
      <Chips value={m.kind} onChange={(kind) => setM({ ...m, kind })} options={KINDS} />
      <Field label="Notiz (optional)"><input className="input" maxLength={500} value={m.note} onChange={(e) => setM({ ...m, note: e.target.value })} /></Field>
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy || !m.title.trim()}>{busy && <Spinner />} Speichern</button>
    </form>
  );
}

function Thumb({ src, className = 'h-9 w-9 rounded-lg' }) {
  const [bad, setBad] = useState(false);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden bg-sunken text-muted ${className}`}>
      {src && !bad ? <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBad(true)} /> : <CookingPot className="h-4 w-4" strokeWidth={1.7} />}
    </span>
  );
}

/** Zutaten der übergebenen Mahlzeiten auf die Einkaufsliste – Vorhandenes abwählen */
export function MealShoppingModal({ meals, recipes, onClose, onDone }) {
  const [skip, setSkip] = useState(new Set());
  const [lists, setLists] = useState([]);
  const [listId, setListId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    get('/api/shopping').then((d) => { setLists(d.lists); const last = localStorage.getItem('shoppingList'); setListId(d.lists.some((l) => l.id === last) ? last : d.lists[0]?.id || ''); }).catch((e) => setError(e.message));
  }, []);
  const rows = meals.map((m) => ({ m, r: recipes?.find((r) => r.id === m.recipeId) })).filter((x) => x.r);
  const key = (m, i) => `${m.id}|${i.name}`;
  const count = rows.reduce((n, { m, r }) => n + r.ingredients.filter((i) => !skip.has(key(m, i))).length, 0);
  const toggle = (k) => setSkip((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; });
  async function run() {
    setBusy(true); setError('');
    try {
      const x = await post('/api/meals/to-shopping', { listId: listId || null, meals: rows.map(({ m, r }) => ({ id: m.id, only: r.ingredients.filter((i) => !skip.has(key(m, i))).map((i) => i.name) })) });
      onDone(x.added === 1 ? '1 Artikel steht auf der Einkaufsliste' : `${x.added} Artikel stehen auf der Einkaufsliste`);
    } catch (e) { setError(e.message); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Auf die Einkaufsliste">
      <div className="space-y-4">
        <p className="text-sm text-muted">Was ihr schon da habt, einfach abwählen. Gleiche Zutaten werden zusammengezählt.</p>
        {!recipes ? <Spinner className="h-5 w-5 text-muted" /> : (
          <div className="max-h-[45vh] space-y-4 overflow-y-auto">
            {rows.map(({ m, r }) => (
              <div key={m.id}>
                <div className="mb-1 text-sm font-semibold">{m.title} <span className="font-normal text-muted">· {dayName(m.day)}, {m.servings || r.servings} Pers.</span></div>
                {r.ingredients.map((i, n) => {
                  const on = !skip.has(key(m, i));
                  return (
                    <button key={n} type="button" onClick={() => toggle(key(m, i))} className={`flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm ${on ? '' : 'opacity-40'}`}>
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 ${on ? 'border-success bg-success text-white' : 'border-line'}`}>{on && <Check className="h-3 w-3" />}</span>
                      <span className="w-20 shrink-0 font-semibold text-accent">{[scale(i.amount, (m.servings || r.servings) / (r.servings || 1)), i.unit].filter(Boolean).join(' ')}</span>
                      <span className={on ? '' : 'line-through'}>{i.name}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {lists.length > 1 && <Field label="Liste"><select className="input" value={listId} onChange={(e) => setListId(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        <Alert>{error}</Alert>
        <button type="button" className="btn-primary w-full" disabled={busy || !count || !listId} onClick={run}><ShoppingCart className="h-4 w-4" /> {count} Zutaten hinzufügen</button>
      </div>
    </Modal>
  );
}

function MealDetail({ m, onShop }) {
  return (
    <div>
      <div className="rows">
        <DetailRow icon={CalendarDays}>{fmt(m.day, { weekday: 'long', day: 'numeric', month: 'long' })} · {kindLabel(m.kind)}</DetailRow>
        {m.recipeId && m.servings && <DetailRow icon={Users}>{m.servings} {m.servings === 1 ? 'Person' : 'Personen'}</DetailRow>}
        {m.minutes && <DetailRow icon={Clock}>{m.minutes} Minuten</DetailRow>}
        {m.note && <DetailRow icon={StickyNote}><span className="whitespace-pre-wrap">{m.note}</span></DetailRow>}
        {m.shopped && <DetailRow icon={ShoppingCart}>Zutaten wurden auf die Einkaufsliste gesetzt</DetailRow>}
      </div>
      <div className={m.recipeId ? 'flex flex-col gap-2 pb-2.5 pt-3' : 'hidden'}>
        {m.recipeId && <Link to={`/rezepte/${m.recipeId}`} className="btn-primary w-full"><ChefHat className="h-4 w-4" /> Rezept öffnen</Link>}
        {m.recipeId && <button type="button" className="btn-ghost w-full" onClick={onShop}><ShoppingCart className="h-4 w-4" /> {m.shopped ? 'Nochmal auf die Einkaufsliste' : 'Zutaten auf die Einkaufsliste'}</button>}
      </div>
    </div>
  );
}

/** Kachel eines Tages */
function DayTile({ day, meals, compact, onAdd, onOpen }) {
  const today = day === todayYmd();
  return (
    <div className={`card flex flex-col p-3 ${compact ? 'min-h-32 w-40 shrink-0 snap-start xl:w-auto' : 'min-h-28 sm:min-h-36 sm:p-4'} ${today ? '!border-accent/50' : ''}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className={`truncate text-sm font-semibold ${today ? 'text-accent' : ''}`}>{dayName(day)}</div>
          <div className="text-xs text-muted">{fmt(day, { day: 'numeric', month: 'short' })}</div>
        </div>
        {meals.length > 0 && <button type="button" className="icon-add !h-7 !w-7" onClick={onAdd} aria-label={`Gericht für ${dayName(day)} hinzufügen`}><Plus className="h-4 w-4" /></button>}
      </div>
      {meals.length === 0 ? (
        <button type="button" onClick={onAdd} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line text-xs text-muted transition hover:border-accent/50 hover:text-accent" aria-label={`Gericht für ${dayName(day)} planen`}><Plus className="h-4 w-4" /> Planen</button>
      ) : (
        <div className="space-y-1.5">
          {meals.map((m) => (
            <button key={m.id} type="button" onClick={() => onOpen(m)} className={`flex w-full items-center gap-2.5 rounded-xl bg-surface-2 text-left transition hover:bg-sunken ${compact ? 'px-2 py-1.5' : 'p-2'}`}>
              {!compact && <Thumb src={m.imageUrl} className="h-11 w-11 rounded-lg" />}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-medium leading-snug">{m.title}</span>
                <span className="flex items-center gap-1 text-xs text-muted">{kindLabel(m.kind)}{!compact && m.minutes ? ` · ${m.minutes} Min` : ''}{m.shopped && <ShoppingCart className="h-3 w-3 text-success" aria-label="Zutaten auf der Einkaufsliste" />}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sieben Tageskacheln ab start; compact = Dashboard (am Handy seitlich wischen) */
export function MealWeek({ start, compact = false, openId, onOpened }) {
  const end = addDays(start, 6);
  const [data, setData] = useState(null);
  const [recipes, setRecipes] = useState(null);
  const [dialog, setDialog] = useState(null); // { type: 'view' | 'form' | 'shop', … }
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => get(`/api/meals?from=${start}&to=${end}`).then((meals) => { setData({ start, meals }); setError(''); }).catch((e) => setError(e.message)), [start, end]);
  useEffect(() => { load(); }, [load]);
  useLive('meals', load);
  useLive('recipes', load);
  // Rezepte erst laden, wenn ein Dialog sie braucht
  const needRecipes = dialog?.type === 'form' || dialog?.type === 'shop';
  useEffect(() => { if (needRecipes) get('/api/recipes').then(setRecipes).catch((e) => setError(e.message)); }, [needRecipes]);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(''), 5000); return () => clearTimeout(t); }, [msg]);

  useEffect(() => {
    if (!openId || data?.start !== start) return;
    const meal = data.meals.find((m) => m.id === openId);
    if (meal) setDialog({ type: 'view', meal });
    onOpened?.();
  }, [openId, data, start]); // eslint-disable-line react-hooks/exhaustive-deps

  const meals = data?.start === start ? data.meals : [];
  const toShop = meals.filter((m) => m.recipeId && !m.shopped && m.day >= todayYmd());
  const close = () => setDialog(null);
  const saved = () => { close(); load(); };
  const remove = async (m) => {
    if (!(await askDelete('Aus dem Essensplan nehmen?', `„${m.title}“ am ${fmt(m.day, { weekday: 'long', day: 'numeric', month: 'long' })}.`, 'Entfernen'))) return;
    try { await del(`/api/meals/${m.id}`); saved(); } catch (e) { setError(e.message); close(); }
  };
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));

  return (
    <div>
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      <div className={compact ? 'no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0 xl:grid xl:grid-cols-7' : 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4'}>
        {days.map((d) => <DayTile key={d} day={d} compact={compact} meals={meals.filter((m) => m.day === d)} onAdd={() => setDialog({ type: 'form', meal: { day: d } })} onOpen={(meal) => setDialog({ type: 'view', meal })} />)}
      </div>
      {!compact && (
        <div className="mt-4 space-y-3">
          {toShop.length > 0 && <button type="button" className="btn-primary w-full sm:w-auto" onClick={() => setDialog({ type: 'shop', meals: toShop })}><ShoppingCart className="h-4 w-4" /> Zutaten der Woche auf die Einkaufsliste</button>}
        </div>
      )}
      {msg && <div className="mt-3"><Alert tone="success">{msg}</Alert></div>}

      {dialog?.type === 'view' && (
        <EntryPage title={dialog.meal.title} back="Zum Essensplan" icon={<CookingPot className="h-4 w-4" />} onClose={close} onEdit={() => setDialog({ type: 'form', meal: dialog.meal })} onDelete={() => remove(dialog.meal)}>
          <MealDetail m={dialog.meal} onShop={() => setDialog({ type: 'shop', meals: [dialog.meal] })} />
        </EntryPage>
      )}
      {dialog?.type === 'form' && (
        <EntryPage editing title={dialog.meal.id ? 'Gericht ändern' : `${dayName(dialog.meal.day)} planen`} onClose={() => (dialog.meal.id ? setDialog({ type: 'view', meal: dialog.meal }) : close())} onDelete={dialog.meal.id && (() => remove(dialog.meal))}>
          <MealForm initial={dialog.meal} recipes={recipes} onSaved={(m) => { if (dialog.meal.id) { setDialog({ type: 'view', meal: m }); load(); } else saved(); }} />
        </EntryPage>
      )}
      {dialog?.type === 'shop' && <MealShoppingModal meals={dialog.meals} recipes={recipes} onClose={close} onDone={(t) => { saved(); setMsg(t); }} />}
    </div>
  );
}
