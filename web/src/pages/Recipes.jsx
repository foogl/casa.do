import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Camera, ChefHat, Clock, CookingPot, ExternalLink, Heart, Link2, Minus, Pencil, Plus, ShoppingCart, Sparkles, Tag, Trash2, Type, Users } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { Alert, Empty, Field, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { PillMenu, QuickAdd, ViewMenu, groupList, useViewPrefs } from '../components/QuickAdd.jsx';
import AssistantButton, { resizeImage, useAiStatus } from '../components/Assistant.jsx';

const EMPTY = { title: '', description: '', imageUrl: '', servings: 2, prepMinutes: null, cookMinutes: null, ingredients: [{ amount: '', unit: '', name: '' }], steps: [''], tags: [], sourceUrl: '' };

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const NUM = String.raw`\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔])?|[½¼¾⅓⅔⅛]`;

function parseNum(t) {
  const x = t.replace(/\s+/g, '');
  if (x.includes('/')) { const [a, b] = x.split('/').map(Number); return b ? a / b : NaN; }
  const frac = x.match(/[½¼¾⅓⅔⅛]$/);
  const base = frac ? x.slice(0, -1) : x;
  return (base ? parseFloat(base.replace(',', '.')) : 0) + (frac ? FRACTIONS[frac[0]] : 0);
}

function fmtNum(n) {
  if (n >= 20) return String(Math.round(n));
  const r = Math.round(n * 10) / 10;
  if (Math.abs(r - 0.5) < 0.01) return '½';
  if (Math.abs(r - 0.3) < 0.04 && Math.abs(n - 1 / 3) < 0.02) return '⅓';
  if (Math.abs(n - 0.25) < 0.01) return '¼';
  return String(r).replace('.', ',');
}

/** Menge umrechnen: "200", "1/2", "1,5", "1-2" */
function scale(amount, factor) {
  if (factor === 1 || amount == null) return amount;
  const s = String(amount);
  const m = s.match(new RegExp(`^\\s*(${NUM})(?:\\s*-\\s*(${NUM}))?\\s*$`));
  if (!m) return amount;
  const a = parseNum(m[1]);
  if (!Number.isFinite(a)) return amount;
  return m[2] ? `${fmtNum(a * factor)}-${fmtNum(parseNum(m[2]) * factor)}` : fmtNum(a * factor);
}

const UNITS = 'kg|g|mg|ml|cl|dl|l|Liter|Gramm|EL|TL|Esslöffel|Teelöffel|Msp\\.?|Prisen?|Stück|Stk\\.?|Becher|Dosen?|Pck\\.?|Päckchen|Packungen?|Bund|Zehen?|Scheiben?|Tassen?|Gläser|Glas|Handvoll|Würfel|Zweige?|Blätter|Blatt|Knollen?|Stangen?|Köpfe?|Kopf';

/** Mengen im Zubereitungstext umrechnen. Liefert Teile [{ t, scaled }] für die Anzeige */
function scaleText(text, factor, ingredients) {
  if (factor === 1 || !text) return [{ t: text, scaled: false }];
  const words = [...new Set(ingredients.flatMap((i) => i.name.split(/[\s,()-]+/)).filter((w) => w.length >= 3).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))];
  const after = `(?:${UNITS})\\b${words.length ? `|(?:${words.join('|')})` : ''}`;
  const re = new RegExp(`(?<![\\d,./])(${NUM})(?:\\s*-\\s*(${NUM}))?(?=\\s*(?:${after}))`, 'gi');
  const out = []; let last = 0;
  for (const m of text.matchAll(re)) {
    out.push({ t: text.slice(last, m.index), scaled: false });
    out.push({ t: scale(m[0], factor), scaled: true });
    last = m.index + m[0].length;
  }
  out.push({ t: text.slice(last), scaled: false });
  return out;
}

/** Schnell-Wünsche für die KI-Bearbeitung */
const AI_EDIT_IDEAS = ['Vegetarisch machen', 'Weniger Zucker', 'Laktosefrei', 'Schneller zubereiten', 'Für Kinder anpassen'];

function RecipeForm({ initial, onSaved, onCancel }) {
  const [r, setR] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const setIng = (i, k, v) => setR({ ...r, ingredients: r.ingredients.map((x, j) => (j === i ? { ...x, [k]: v } : x)) });
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError('');
      try {
        const body = { ...r, ingredients: r.ingredients.filter((i) => i.name.trim()), steps: r.steps.filter((s) => s.trim()), prepMinutes: r.prepMinutes || null, cookMinutes: r.cookMinutes || null };
        const saved = r.id ? await put(`/api/recipes/${r.id}`, body) : await post('/api/recipes', body);
        onSaved(saved);
      } catch (err) { setError(err.message); } finally { setBusy(false); }
    }}>
      <Field label="Titel"><input className="input" required value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} /></Field>
      <Field label="Beschreibung"><textarea className="input" rows={2} value={r.description} onChange={(e) => setR({ ...r, description: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Portionen"><input className="input" type="number" min={1} value={r.servings} onChange={(e) => setR({ ...r, servings: Number(e.target.value) || 1 })} /></Field>
        <Field label="Vorb. (Min)"><input className="input" type="number" min={0} value={r.prepMinutes ?? ''} onChange={(e) => setR({ ...r, prepMinutes: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label="Kochen (Min)"><input className="input" type="number" min={0} value={r.cookMinutes ?? ''} onChange={(e) => setR({ ...r, cookMinutes: e.target.value ? Number(e.target.value) : null })} /></Field>
      </div>
      <Field label="Bild-URL (optional)"><input className="input" value={r.imageUrl} onChange={(e) => setR({ ...r, imageUrl: e.target.value })} /></Field>
      <div>
        <span className="label">Zutaten</span>
        <div className="space-y-2">
          {r.ingredients.map((ing, i) => (
            <div key={i} className="flex gap-2">
              <input className="input !w-20 !px-3" placeholder="200" value={ing.amount} onChange={(e) => setIng(i, 'amount', e.target.value)} />
              <input className="input !w-20 !px-3" placeholder="g" value={ing.unit} onChange={(e) => setIng(i, 'unit', e.target.value)} />
              <input className="input" placeholder="Mehl" value={ing.name} onChange={(e) => setIng(i, 'name', e.target.value)} />
              <button type="button" className="icon-remove mt-1" onClick={() => setR({ ...r, ingredients: r.ingredients.filter((_, j) => j !== i) })}><Minus className="h-4 w-4" /></button>
            </div>
          ))}
          <button type="button" className="btn-add !py-2" onClick={() => setR({ ...r, ingredients: [...r.ingredients, { amount: '', unit: '', name: '' }] })}><Plus className="h-4 w-4" /> Zutat</button>
        </div>
      </div>
      <div>
        <span className="label">Zubereitung</span>
        <div className="space-y-2">
          {r.steps.map((s, i) => (
            <div key={i} className="flex gap-2">
              <span className="mt-3 w-5 shrink-0 text-sm font-semibold text-muted">{i + 1}.</span>
              <textarea className="input" rows={2} value={s} onChange={(e) => setR({ ...r, steps: r.steps.map((x, j) => (j === i ? e.target.value : x)) })} />
              <button type="button" className="icon-remove mt-1" onClick={() => setR({ ...r, steps: r.steps.filter((_, j) => j !== i) })}><Minus className="h-4 w-4" /></button>
            </div>
          ))}
          <button type="button" className="btn-add !py-2" onClick={() => setR({ ...r, steps: [...r.steps, ''] })}><Plus className="h-4 w-4" /> Schritt</button>
        </div>
      </div>
      <Field label="Schlagworte" hint="Mit Komma trennen"><input className="input" value={r.tags.join(', ')} onChange={(e) => setR({ ...r, tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} /></Field>
      <Alert>{error}</Alert>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>Abbrechen</button>
        <button className="btn-primary flex-1" disabled={busy}>{busy && <Spinner />} Speichern</button>
      </div>
    </form>
  );
}

function ImportModal({ open, onClose, onImported, initial }) {
  const ai = useAiStatus();
  const [mode, setMode] = useState('url');
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => { if (open) { setError(''); setUrl(initial?.url || ''); setText(initial?.text || ''); setImage(null); setMode(initial?.mode || 'url'); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run() {
    setBusy(true); setError('');
    try {
      const body = mode === 'url' ? { url } : mode === 'text' ? { text } : { image: { mediaType: image.mediaType, data: image.data } };
      const r = await post('/api/recipes/import', body);
      onImported({ ...EMPTY, ...r.recipe, ingredients: r.recipe.ingredients?.length ? r.recipe.ingredients.map((i) => ({ amount: String(i.amount ?? ''), unit: i.unit || '', name: i.name })) : EMPTY.ingredients, steps: r.recipe.steps?.length ? r.recipe.steps : [''] });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Rezept importieren">
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {[['url', 'Link', Link2], ['photo', 'Foto', Camera], ['text', 'Text', Type]].map(([k, l, I]) => (
            <button key={k} onClick={() => setMode(k)} className={`flex flex-col items-center gap-1 rounded-2xl border p-3 text-sm font-medium ${mode === k ? 'border-accent bg-accent-soft text-accent' : 'border-line'}`}><I className="h-5 w-5" />{l}</button>
          ))}
        </div>
        {mode === 'url' && <Field label="Link zum Rezept" hint="Chefkoch, Lecker, Blogs … – die meisten Seiten klappen auch ohne KI."><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></Field>}
        {mode === 'text' && <Field label="Rezept-Text" hint="Einfach reinkopieren, z. B. aus einer Nachricht."><textarea className="input" rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        {mode === 'photo' && (
          <div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setImage(await resizeImage(f, 2000)); e.target.value = ''; }} />
            {image ? <img src={image.preview} alt="" className="mb-2 max-h-64 w-full rounded-2xl object-contain" /> : null}
            <button className="btn-ghost w-full" onClick={() => fileRef.current?.click()}><Camera className="h-4 w-4" /> {image ? 'Anderes Foto' : 'Foto aufnehmen oder wählen'}</button>
            <p className="mt-2 text-xs text-muted">Kochbuchseite, handgeschriebenes Rezept oder Screenshot.</p>
          </div>
        )}
        {mode !== 'url' && !ai?.enabled && <Alert tone="info">Dafür muss in den Einstellungen eine KI eingerichtet sein.</Alert>}
        <Alert>{error}</Alert>
        <button className="btn-primary w-full" disabled={busy || (mode === 'url' ? !url : mode === 'text' ? !text : !image)} onClick={run}>{busy ? <><Spinner /> Lese Rezept …</> : <><Sparkles className="h-4 w-4" /> Importieren</>}</button>
      </div>
    </Modal>
  );
}

/** Zutaten für X Personen auf die Einkaufsliste – Mengen werden umgerechnet, Vorhandenes abwählen */
function ToShoppingModal({ recipe, open, onClose, onDone }) {
  const [persons, setPersons] = useState(recipe.servings);
  const [skip, setSkip] = useState(new Set());
  const [lists, setLists] = useState([]);
  const [listId, setListId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPersons(Number(localStorage.getItem('recipePersons')) || recipe.servings);
    setSkip(new Set());
    get('/api/shopping').then((d) => { setLists(d.lists); setListId(localStorage.getItem('shoppingList') && d.lists.some((l) => l.id === localStorage.getItem('shoppingList')) ? localStorage.getItem('shoppingList') : d.lists[0]?.id); });
  }, [open, recipe.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const factor = persons / (recipe.servings || 1);
  const chosen = recipe.ingredients.filter((i) => !skip.has(i.name));
  return (
    <Modal open={open} onClose={onClose} title="Auf die Einkaufsliste">
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-2xl bg-accent-soft p-3">
          <div><div className="font-semibold">Für wie viele Personen?</div><div className="text-xs text-muted">Rezept ist für {recipe.servings} – Mengen werden umgerechnet</div></div>
          <div className="flex items-center gap-2">
            <button className="icon-remove" onClick={() => setPersons(Math.max(1, persons - 1))}><Minus className="h-4 w-4" /></button>
            <span className="w-8 text-center text-xl font-bold">{persons}</span>
            <button className="icon-add" onClick={() => setPersons(Math.min(50, persons + 1))}><Plus className="h-4 w-4" /></button>
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs text-muted">Was ihr schon da habt, einfach abwählen:</div>
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {recipe.ingredients.map((i) => {
              const on = !skip.has(i.name);
              return (
                <button key={i.name} type="button" onClick={() => { const n = new Set(skip); on ? n.add(i.name) : n.delete(i.name); setSkip(n); }} className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left text-sm ${on ? '' : 'opacity-40'}`}>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 ${on ? 'border-success bg-success text-white' : 'border-line'}`}>{on && <Check className="h-3 w-3" />}</span>
                  <span className="w-20 shrink-0 font-semibold text-accent">{[scale(i.amount, factor), i.unit].filter(Boolean).join(' ')}</span>
                  <span className={on ? '' : 'line-through'}>{i.name}</span>
                </button>
              );
            })}
          </div>
        </div>
        {lists.length > 1 && <Field label="Liste"><select className="input" value={listId} onChange={(e) => setListId(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        <button className="btn-primary w-full" disabled={busy || !chosen.length} onClick={async () => {
          setBusy(true);
          try {
            localStorage.setItem('recipePersons', String(persons));
            const x = await post(`/api/recipes/${recipe.id}/to-shopping`, { servings: persons, only: chosen.map((i) => i.name), listId });
            onDone(x.added ? `${x.added} Zutaten für ${persons} Personen auf der Liste` : 'Steht schon alles auf der Liste');
          } finally { setBusy(false); }
        }}><ShoppingCart className="h-4 w-4" /> {chosen.length} Zutaten hinzufügen</button>
      </div>
    </Modal>
  );
}

function RecipeDetail({ id }) {
  const nav = useNavigate();
  const [r, setR] = useState(null);
  const [servings, setServings] = useState(2);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState('');
  const [toShop, setToShop] = useState(false);
  const [checked, setChecked] = useState(new Set());
  const ai = useAiStatus();
  const [wish, setWish] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const load = useCallback(() => get(`/api/recipes/${id}`).then((d) => { setR(d); setServings(d.servings); }), [id]);
  useEffect(() => { load(); }, [load]);
  if (!r) return <Spinner className="h-6 w-6" />;
  if (editing) {
    const fromAi = editing !== true;
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={fromAi ? 'KI-Vorschlag prüfen' : 'Rezept bearbeiten'} subtitle={r.title} />
        {fromAi && <div className="mb-3"><Alert tone="info">Die KI hat das Rezept nach deinem Wunsch „{editing.wish}“ angepasst. Prüfe die Änderungen und speichere, oder brich ab, dann bleibt alles wie es war.</Alert></div>}
        <div className="card p-5"><RecipeForm initial={fromAi ? editing.recipe : r} onCancel={() => setEditing(false)} onSaved={(x) => { setR(x); setServings(x.servings); setEditing(false); }} /></div>
      </div>
    );
  }
  const factor = servings / (r.servings || 1);

  async function aiEdit(text) {
    const w = (text ?? wish).trim();
    if (!w) return;
    setAiBusy(true); setAiError('');
    try {
      const x = await post(`/api/recipes/${r.id}/ai-edit`, { instruction: w });
      const rec = x.recipe;
      setEditing({ wish: w, recipe: { ...rec, ingredients: rec.ingredients?.length ? rec.ingredients.map((i) => ({ amount: String(i.amount ?? ''), unit: i.unit || '', name: i.name })) : EMPTY.ingredients, steps: rec.steps?.length ? rec.steps : [''] } });
      setWish('');
    } catch (e) { setAiError(e.message); } finally { setAiBusy(false); }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/rezepte" className="mb-4 inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="h-4 w-4" /> Alle Rezepte</Link>
      {r.imageUrl && <img src={r.imageUrl} alt="" className="mb-5 h-56 w-full rounded-3xl object-cover sm:h-72" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{r.title}</h1>
          {r.description && <p className="mt-1 text-muted">{r.description}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {(r.prepMinutes || r.cookMinutes) && <span className="chip bg-accent-soft text-accent"><Clock className="h-3 w-3" /> {(r.prepMinutes || 0) + (r.cookMinutes || 0)} Min</span>}
            {r.tags.map((t) => <span key={t} className="chip bg-sunken">{t}</span>)}
            {r.sourceUrl && <a href={r.sourceUrl} target="_blank" rel="noopener" className="chip bg-sunken"><ExternalLink className="h-3 w-3" /> Quelle</a>}
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <button className="rounded-xl p-2 hover:bg-sunken" onClick={async () => { const x = await post(`/api/recipes/${r.id}/favorite`); setR({ ...r, favorite: x.favorite }); }}><Heart className={`h-5 w-5 ${r.favorite ? 'fill-danger text-danger' : ''}`} /></button>
          <button className="rounded-xl p-2 hover:bg-sunken" onClick={() => setEditing(true)}><Pencil className="h-5 w-5" /></button>
          <button className="rounded-xl p-2 text-danger hover:bg-danger/10" onClick={async () => { if (confirm('Rezept löschen?')) { await del(`/api/recipes/${r.id}`); nav('/rezepte'); } }}><Trash2 className="h-5 w-5" /></button>
        </div>
      </div>

      {ai?.enabled && (
        <div className="mb-4">
          <form className="card flex items-center gap-1.5 p-1.5" onSubmit={(e) => { e.preventDefault(); aiEdit(); }}>
            <span className="grid h-9 w-9 shrink-0 place-items-center text-accent"><Sparkles className="h-5 w-5" /></span>
            <input className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-muted" value={wish} onChange={(e) => setWish(e.target.value)} disabled={aiBusy}
              placeholder="Mit KI ändern, z. B. „ohne Pilze“ oder „mit Hähnchen statt Rind“" />
            <button className="btn-primary h-9 !px-3" disabled={!wish.trim() || aiBusy}>{aiBusy ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}<span className="hidden sm:inline">{aiBusy ? 'Ändere …' : 'Ändern'}</span></button>
          </form>
          <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
            {AI_EDIT_IDEAS.map((t) => <button key={t} type="button" disabled={aiBusy} onClick={() => aiEdit(t)} className="pill">{t}</button>)}
          </div>
          {aiError && <div className="mt-2"><Alert>{aiError}</Alert></div>}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[300px_1fr]">
        <section className="card h-fit p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Zutaten</h2>
            <div className="flex items-center gap-2 rounded-xl bg-sunken p-1">
              <button className="icon-remove !h-7 !w-7 !rounded-lg" onClick={() => setServings(Math.max(1, servings - 1))}><Minus className="h-4 w-4" /></button>
              <span className="flex items-center gap-1 text-sm font-semibold"><Users className="h-3.5 w-3.5" />{servings}</span>
              <button className="icon-add !h-7 !w-7 !rounded-lg" onClick={() => setServings(servings + 1)}><Plus className="h-4 w-4" /></button>
            </div>
          </div>
          <ul className="space-y-2 text-sm">
            {r.ingredients.map((i, k) => (
              <li key={k}>
                <button className={`flex w-full gap-2 text-left ${checked.has(k) ? 'opacity-40 line-through' : ''}`} onClick={() => { const s = new Set(checked); s.has(k) ? s.delete(k) : s.add(k); setChecked(s); }}>
                  <span className="w-16 shrink-0 font-semibold text-accent">{[scale(i.amount, factor), i.unit].filter(Boolean).join(' ')}</span>
                  <span>{i.name}</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="btn-primary mt-4 w-full" onClick={() => { setMsg(''); setToShop(true); }}><ShoppingCart className="h-4 w-4" /> Auf die Einkaufsliste</button>
          <ToShoppingModal recipe={{ ...r }} open={toShop} onClose={() => setToShop(false)} onDone={(m) => { setToShop(false); setMsg(m); }} />
          {msg && <div className="mt-2"><Alert tone="success">{msg}</Alert></div>}
        </section>
        <section className="card p-5">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="font-semibold">Zubereitung</h2>
            {factor !== 1 && <span className="text-xs text-muted">Mengen für {servings} {servings === 1 ? 'Person' : 'Personen'} umgerechnet</span>}
          </div>
          <ol className="space-y-4">
            {r.steps.map((s, k) => (
              <li key={k} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{k + 1}</span>
                <p className="pt-0.5 leading-relaxed">{scaleText(s, factor, r.ingredients).map((part, n) => (part.scaled ? <b key={n} className="font-semibold text-accent">{part.t}</b> : <span key={n}>{part.t}</span>))}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

// ---- Suche: jedes Wort einzeln, egal in welcher Reihenfolge; Titel, Schlagworte, Zutaten, Beschreibung, Schritte ----
const norm = (t) => String(t || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// ein paar gleichbedeutende Wörter (Suchwörter in normalisierter Form)
const SYNONYMS = { sosse: ['sosse', 'sauce'], sauce: ['sauce', 'sosse'], sossen: ['sosse', 'sauce'], hahnchen: ['hahnchen', 'huhn', 'chicken'], chicken: ['chicken', 'hahnchen'], pasta: ['pasta', 'nudel', 'spaghetti'], nudeln: ['nudel', 'pasta', 'spaghetti'] };
// einfache Wortstämme, damit z. B. "Dressings", "Zwiebeln" oder "Nudel" trotzdem passen
const stem = (w) => (w.length >= 5 ? w.replace(/(en|er|e|n|s)$/, '') : w);

function matchRecipe(r, query) {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return 0;
  const title = norm(r.title);
  const rest = norm([r.tags.join(' '), r.ingredients.map((i) => i.name).join(' '), r.description, r.steps.join(' ')].join(' '));
  const all = `${title} ${rest}`;
  const glued = all.replace(/ /g, ''); // "Joghurtdressing" findet auch "Joghurt Dressing" und umgekehrt
  const hit = (w) => { const st = stem(w); return title.includes(st) ? 3 : all.includes(st) || glued.includes(st) ? 1 : 0; };
  let score = 0;
  for (const w of words) {
    let best = Math.max(...(SYNONYMS[w] || [w]).map(hit));
    // zusammengeschriebene Suche ("joghurtdressing") in zwei Teile zerlegen
    for (let i = 3; !best && i <= w.length - 3; i++) if (hit(w.slice(0, i)) && hit(w.slice(i))) best = 1;
    if (!best) return null;
    score += best;
  }
  if (title.includes(norm(query))) score += 5;
  return score;
}

export default function Recipes() {
  const { id } = useParams();
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const [importOpen, setImportOpen] = useState(null);
  const [draft, setDraft] = useState(null);
  const [fav, setFav] = useState(false);
  const [tag, setTag] = useState(null);
  const [prefs, setPrefs] = useViewPrefs('recipes', { sort: 'title', group: false, groupBy: 'tag' });
  const load = useCallback(() => get('/api/recipes').then(setList), []);
  useEffect(() => { if (!id) load(); }, [id, load]);
  useLive('recipes', () => { if (!id) load(); });
  const tags = useMemo(() => [...new Set((list || []).flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'de')), [list]);

  if (id) return <RecipeDetail id={id} />;

  const isUrl = /^https?:\/\/\S+$/i.test(text.trim());
  const s = isUrl ? '' : text.trim().toLowerCase();
  const total = (r) => (r.prepMinutes || 0) + (r.cookMinutes || 0) || 9999;
  const filtered = (list || [])
    .filter((r) => (!fav || r.favorite) && (!tag || r.tags.includes(tag)))
    .map((r) => [r, s ? matchRecipe(r, s) : 0])
    .filter(([, score]) => score !== null)
    .sort(([a, sa], [b, sb]) => (sb - sa) || (prefs.sort === 'new' ? String(b.createdAt).localeCompare(String(a.createdAt)) : prefs.sort === 'time' ? total(a) - total(b) : a.title.localeCompare(b.title, 'de')))
    .map(([r]) => r);
  const groups = !prefs.group ? [['', filtered]]
    : prefs.groupBy === 'fav' ? groupList(filtered, (r) => (r.favorite ? 'Favoriten' : 'Weitere'), (k) => (k === 'Favoriten' ? 0 : 1))
      : groupList(filtered, (r) => r.tags[0] || 'Ohne Schlagwort', (k) => (k === 'Ohne Schlagwort' ? 1 : 0));

  function submit() {
    if (isUrl) { setImportOpen({ mode: 'url', url: text.trim() }); return; }
    setDraft({ ...EMPTY, title: text.trim() });
  }

  const options = (
    <>
      <button type="button" className={`pill ${fav ? 'pill-on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setFav(!fav)}><Heart className="h-3.5 w-3.5" />Favoriten</button>
      {tags.length > 0 && (
        <PillMenu icon={Tag} label={tag || 'Schlagwort'} active={!!tag} value={tag} onChange={setTag} width="w-56"
          options={[{ value: null, label: 'Alle' }, ...tags.map((t) => ({ value: t, label: t }))]} />
      )}
      <span className="mx-0.5 h-4 w-px bg-line" />
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => setImportOpen({ mode: 'url', url: isUrl ? text.trim() : '' })}><Link2 className="h-3.5 w-3.5" />Link</button>
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => setImportOpen({ mode: 'photo' })}><Camera className="h-3.5 w-3.5" />Foto</button>
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => setImportOpen({ mode: 'text' })}><Type className="h-3.5 w-3.5" />Text</button>
    </>
  );

  return (
    <div>
      <PageHeader title="Rezepte" subtitle="Eure Lieblingsgerichte" action={
        <ViewMenu prefs={prefs} setPrefs={setPrefs} sorts={[['title', 'Name'], ['new', 'Zuletzt hinzugefügt'], ['time', 'Zubereitungszeit']]} groups={[['tag', 'Schlagwort'], ['fav', 'Favoriten']]} />
      } />
      <QuickAdd value={text} onChange={setText} onSubmit={submit} options={options} alwaysShowOptions
        placeholder="Suchen, neues Rezept oder Link einfügen"
        aiHint="Die KI schlägt Rezepte vor, z. B. „Was kann ich mit Zucchini und Feta kochen?“" />
      {isUrl && <p className="-mt-2 mb-4 text-xs text-muted">Enter drücken, um das Rezept von diesem Link zu importieren.</p>}
      {!list ? <Spinner className="h-6 w-6 text-muted" /> : filtered.length === 0 ? (
        <Empty icon={ChefHat} title={list.length ? 'Nichts gefunden' : 'Noch keine Rezepte'} text={list.length ? 'Mit Enter ein neues Rezept unter diesem Namen anlegen.' : 'Einen Link einfügen oder ein Foto aus dem Kochbuch importieren.'} />
      ) : groups.map(([g, rs]) => (
        <section key={g || 'all'} className="mb-5">
          {g && <h2 className="section-title mb-2">{g} <span className="font-normal opacity-70">· {rs.length}</span></h2>}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {rs.map((r) => (
              <Link key={r.id} to={`/rezepte/${r.id}`} className="card group overflow-hidden transition hover:border-accent/40">
                <div className="relative aspect-[4/3] bg-sunken">
                  {r.imageUrl ? <img src={r.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : <div className="grid h-full place-items-center text-muted"><CookingPot className="h-9 w-9" strokeWidth={1.5} /></div>}
                  {r.favorite && <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-surface/90"><Heart className="h-4 w-4 fill-danger text-danger" /></span>}
                </div>
                <div className="p-3">
                  <div className="line-clamp-2 text-sm font-semibold">{r.title}</div>
                  <div className="mt-1 flex items-center gap-1 text-xs text-muted">{(r.prepMinutes || r.cookMinutes) ? <><Clock className="h-3 w-3" />{(r.prepMinutes || 0) + (r.cookMinutes || 0)} Min · </> : ''}{r.ingredients.length} Zutaten</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
      <ImportModal open={!!importOpen} initial={importOpen} onClose={() => setImportOpen(null)} onImported={(r) => { setImportOpen(null); setText(''); setDraft(r); }} />
      <Modal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? 'Rezept bearbeiten' : draft?.sourceUrl || draft?.ingredients?.[0]?.name ? 'Rezept prüfen & speichern' : 'Neues Rezept'}>
        {draft && <RecipeForm initial={draft} onCancel={() => setDraft(null)} onSaved={(r) => { setDraft(null); setText(''); nav(`/rezepte/${r.id}`); }} />}
      </Modal>
      <AssistantButton module="rezepte" onApplied={load} examples={['Schnelles vegetarisches Abendessen', 'Was kann ich mit Zucchini und Feta kochen?', 'Wochenplan mit 5 Gerichten']} placeholder="z. B. Rezept für Kürbissuppe" />
    </div>
  );
}
