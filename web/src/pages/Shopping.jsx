import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, History, Pencil, Plus, ShoppingCart, Tag, Trash2, X } from 'lucide-react';
import { del, get, patch, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { useMembers } from '../lib/members.js';
import { CATEGORY_ICONS, IconPicker, ItemIcon, guessIcon } from '../lib/icons.jsx';
import { Alert, Empty, Field, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { PillMenu, QuickAdd, ViewMenu, groupList, useViewPrefs } from '../components/QuickAdd.jsx';
import AssistantButton from '../components/Assistant.jsx';

/** "2 Milch, 500 g Mehl, Brot" -> [{quantity:'2', name:'Milch'}, …] */
function parseInput(text) {
  return text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(\d+[.,]?\d*\s*(?:g|kg|ml|l|x|stk|stück|pck|packung(?:en)?|flaschen?|dosen?|becher)?)\s+(.+)$/i);
    return m ? { quantity: m[1].trim(), name: m[2].trim() } : { name: s, quantity: '' };
  });
}

let catalogCache = null;
const norm = (x) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Treffer: zuerst eigene häufige Artikel, dann Lebensmittel-Datenbank (Wortanfang vor „enthält“) */
function autocomplete(fragment, catalog, history) {
  const f = norm(fragment.trim());
  if (f.length < 2) return [];
  const score = (name) => { const n = norm(name); if (n.startsWith(f)) return 0; if (n.split(/[\s-]+/).some((w) => w.startsWith(f))) return 1; if (n.includes(f)) return 2; return 9; };
  const seen = new Set();
  const out = [];
  for (const name of history) {
    if (score(name) < 9 && !seen.has(norm(name))) { seen.add(norm(name)); out.push({ name, mine: true, s: score(name) - 0.5 }); }
  }
  for (const g of catalog) {
    const sc = score(g.name);
    if (sc < 9 && !seen.has(norm(g.name))) { seen.add(norm(g.name)); out.push({ ...g, s: sc }); }
  }
  return out.sort((a, b) => a.s - b.s || a.name.length - b.name.length).slice(0, 8);
}

const CatIcon = ({ cat, className }) => <ItemIcon value={CATEGORY_ICONS[cat]} fallback="package" className={className} />;

export default function Shopping() {
  const members = useMembers();
  const [data, setData] = useState(null);
  const [listId, setListId] = useState(localStorage.getItem('shoppingList') || '');
  const [items, setItems] = useState([]);
  const [text, setText] = useState('');
  const [cat, setCat] = useState(null); // feste Kategorie für neue Artikel, sonst automatisch
  const [suggestions, setSuggestions] = useState([]);
  const [showDone, setShowDone] = useState(false);
  const [listEdit, setListEdit] = useState(null);
  const [itemEdit, setItemEdit] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const [catalog, setCatalog] = useState(catalogCache || []);
  const [hi, setHi] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [prefs, setPrefs] = useViewPrefs('shopping', { sort: 'store', group: true, groupBy: 'category' });
  useEffect(() => { if (!catalogCache) get('/api/shopping/catalog').then((c) => { catalogCache = c; setCatalog(c); }).catch(() => {}); }, []);

  const loadLists = useCallback(async () => {
    const d = await get('/api/shopping');
    setData(d);
    setListId((cur) => (d.lists.some((l) => l.id === cur) ? cur : d.lists[0]?.id || ''));
  }, []);
  const loadItems = useCallback(async () => {
    if (!listId) return;
    setItems(await get(`/api/shopping/lists/${listId}/items`));
  }, [listId]);

  useEffect(() => { document.querySelector('[data-hi]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [hi]);
  useEffect(() => { loadLists(); get('/api/shopping/suggestions').then(setSuggestions).catch(() => {}); }, [loadLists]);
  useEffect(() => { if (listId) { localStorage.setItem('shoppingList', listId); loadItems(); } }, [listId, loadItems]);
  useLive('shopping', () => { loadItems(); loadLists(); });

  const catOf = (name) => catalog.find((g) => norm(g.name) === norm(name))?.category;

  async function add(list) {
    if (!list.length) return;
    setError(''); setBusy(true);
    try {
      await post(`/api/shopping/lists/${listId}/items`, { items: list.map((i) => ({ ...i, category: cat || i.category || catOf(i.name) })) });
      setText('');
      loadItems(); loadLists();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function toggle(it) {
    setItems((all) => all.map((x) => (x.id === it.id ? { ...x, checked: !x.checked } : x)));
    await patch(`/api/shopping/items/${it.id}`, { checked: !it.checked });
    loadLists();
  }

  const order = data?.categories || [];
  const member = (id) => members.find((m) => m.id === id);
  const open = items.filter((i) => !i.checked);
  const done = items.filter((i) => i.checked);
  const sorted = useMemo(() => [...open].sort((a, b) => (
    prefs.sort === 'name' ? a.name.localeCompare(b.name, 'de')
      : prefs.sort === 'new' ? String(b.createdAt).localeCompare(String(a.createdAt))
        : order.indexOf(a.category) - order.indexOf(b.category) || a.name.localeCompare(b.name, 'de'))), [open, prefs.sort, order]);
  const groups = !prefs.group ? [['', sorted]]
    : prefs.groupBy === 'person' ? groupList(sorted, (i) => member(i.addedBy)?.name || 'Unbekannt', (k) => { const n = members.findIndex((m) => m.name === k); return n < 0 ? 999 : n; })
      : groupList(sorted, (i) => i.category, (k) => order.indexOf(k));

  const openNames = new Set(open.map((i) => i.name.toLowerCase()));
  const sugg = suggestions.filter((s) => !openNames.has(s.toLowerCase())).slice(0, 12);
  const segments = text.split(/[,;]/);
  const fragment = parseInput(segments[segments.length - 1] || '')[0] || { name: '', quantity: '' };
  const matches = dismissed ? [] : autocomplete(fragment.name || '', catalog, suggestions);

  function pick(m) {
    if (segments.length === 1) {
      add([{ name: m.name, quantity: fragment.quantity || '', category: m.category || catOf(m.name) }]);
    } else {
      setText(`${segments.slice(0, -1).join(',')}, ${fragment.quantity ? `${fragment.quantity} ` : ''}${m.name}, `);
    }
    setHi(0);
    inputRef.current?.focus();
  }

  function submit() {
    if (matches.length && hi > 0) { pick(matches[hi - 1]); return; }
    add(parseInput(text));
  }

  if (!data) return <Spinner className="h-6 w-6 text-muted" />;
  const current = data.lists.find((l) => l.id === listId);

  // Vorschläge beim Tippen: eine einzige Zeile (waagerecht wischbar), ersetzt solange die Optionszeile – nichts verschiebt sich
  const dropdown = matches.length > 0 && (
    <div className="no-scrollbar mt-1.5 flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-line px-1.5 pb-1 pt-2">
      {matches.map((m, i) => {
        const onList = openNames.has(m.name.toLowerCase());
        const c = m.category || catOf(m.name);
        return (
          <button type="button" key={m.name} data-hi={hi === i + 1 || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)}
            className={`pill ${hi === i + 1 ? 'pill-on' : ''} ${onList ? 'opacity-60' : ''}`} title={onList ? 'schon auf der Liste' : m.unit ? `z. B. ${m.unit}` : undefined}>
            {onList ? <Check className="h-3.5 w-3.5 text-success" /> : c ? <CatIcon cat={c} className="h-3.5 w-3.5" /> : <History className="h-3.5 w-3.5" />}
            {fragment.quantity ? `${fragment.quantity} ` : ''}{m.name}
          </button>
        );
      })}
    </div>
  );

  const options = (
    <>
      <PillMenu icon={Tag} label={cat || 'Kategorie: automatisch'} active={!!cat} value={cat} onChange={setCat} width="w-60"
        options={[{ value: null, label: 'Automatisch erkennen' }, ...order.map((c) => ({ value: c, label: c, icon: (p) => <CatIcon cat={c} {...p} /> }))]} />
      {current && <span className="pill pointer-events-none"><ItemIcon value={current.emoji} fallback="cart" className="h-3.5 w-3.5" />auf „{current.name}“</span>}
    </>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Einkauf" subtitle="Einkaufslisten" action={
        <ViewMenu prefs={prefs} setPrefs={setPrefs} sorts={[['store', 'Ladenweg (Kategorie)'], ['name', 'Name'], ['new', 'Zuletzt hinzugefügt']]} groups={[['category', 'Kategorie'], ['person', 'Person']]} />
      } />

      <div className="mb-4 flex items-center gap-2 overflow-x-auto pb-1">
        {data.lists.map((l) => (
          <button key={l.id} onClick={() => setListId(l.id)} onDoubleClick={() => setListEdit({ ...l })} className={`flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${l.id === listId ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted hover:text-ink'}`}>
            <ItemIcon value={l.emoji} fallback="cart" className="h-4 w-4" />{l.name}{l.open > 0 && <span className={`chip !px-1.5 ${l.id === listId ? 'bg-accent text-white' : 'bg-sunken'}`}>{l.open}</span>}
          </button>
        ))}
        <button onClick={() => setListEdit({ name: '', emoji: 'cart' })} className="icon-add" title="Neue Liste"><Plus className="h-4 w-4" /></button>
        {current && <button onClick={() => setListEdit({ ...current })} className="icon-btn" title="Liste bearbeiten"><Pencil className="h-4 w-4" /></button>}
      </div>

      <QuickAdd value={text} onChange={(v) => { setText(v); setHi(0); setDismissed(false); }} onSubmit={submit} busy={busy} inputRef={inputRef}
        placeholder="Hinzufügen, z. B. 2 Milch, Brot" options={options} dropdown={dropdown}
        aiHint="Die KI macht daraus eine Liste, z. B. „Zutaten für Lasagne für 4“"
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setDismissed(true); return; }
          if (!matches.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(matches.length, h + 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
        }} />
      <Alert>{error}</Alert>

      {sugg.length > 0 && (
        <div className="no-scrollbar -mx-4 mb-5 flex flex-nowrap gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          {sugg.map((s) => <button key={s} onClick={() => add([{ name: s }])} className="pill hover:border-success/40 hover:text-success"><Plus className="h-3 w-3 text-success" />{s}</button>)}
        </div>
      )}

      {open.length === 0 && <Empty icon={ShoppingCart} title="Die Liste ist leer" text="Oben etwas eintippen oder mit dem KI-Knopf aus einem Rezept eine Liste machen lassen." />}

      <div className="space-y-5">
        {groups.map(([g, list]) => (
          <section key={g || 'all'}>
            {g && <h2 className="section-title mb-2 flex items-center gap-1.5">{prefs.groupBy !== 'person' && <CatIcon cat={g} className="h-3.5 w-3.5" />}{g} <span className="font-normal opacity-70">· {list.length}</span></h2>}
            <div className="card rows overflow-hidden">
              {list.map((it) => {
                const who = member(it.addedBy);
                return (
                  <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                    <button onClick={() => toggle(it)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-line text-transparent transition hover:border-success hover:text-success" aria-label="Abhaken"><Check className="h-3.5 w-3.5" strokeWidth={3} /></button>
                    {(!prefs.group || prefs.groupBy === 'person') && <span className="text-muted"><CatIcon cat={it.category} className="h-4 w-4" /></span>}
                    <button className="min-w-0 flex-1 text-left" onClick={() => setItemEdit({ ...it })}>
                      <span className="font-medium">{it.name}</span>
                      {it.quantity && <span className="ml-2 text-sm text-muted">{it.quantity}</span>}
                    </button>
                    {who && <span className="h-2.5 w-2.5 rounded-full" style={{ background: who.color }} title={`von ${who.name}`} />}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {done.length > 0 && (
        <section className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <button onClick={() => setShowDone(!showDone)} className="section-title flex items-center gap-1"><ChevronDown className={`h-4 w-4 transition ${showDone ? '' : '-rotate-90'}`} /> Im Wagen ({done.length})</button>
            <button onClick={async () => { await post(`/api/shopping/lists/${listId}/clear-checked`); loadItems(); }} className="text-xs font-medium text-danger hover:underline">Leeren</button>
          </div>
          {showDone && (
            <div className="card rows overflow-hidden opacity-70">
              {done.map((it) => (
                <div key={it.id} className="flex items-center gap-3 px-3 py-2.5">
                  <button onClick={() => toggle(it)} className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-success text-white" aria-label="Zurück auf die Liste"><Check className="h-3.5 w-3.5" strokeWidth={3} /></button>
                  <span className="flex-1 text-muted line-through">{it.name} {it.quantity && <span className="text-sm">{it.quantity}</span>}</span>
                  <button onClick={async () => { await del(`/api/shopping/items/${it.id}`); loadItems(); }} className="rounded-lg p-1 text-muted hover:text-danger" aria-label="Entfernen"><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <Modal open={!!itemEdit} onClose={() => setItemEdit(null)} title="Artikel bearbeiten">
        {itemEdit && (
          <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await patch(`/api/shopping/items/${itemEdit.id}`, { name: itemEdit.name, quantity: itemEdit.quantity, category: itemEdit.category }); setItemEdit(null); loadItems(); }}>
            <Field label="Artikel"><input className="input" value={itemEdit.name} onChange={(e) => setItemEdit({ ...itemEdit, name: e.target.value })} /></Field>
            <Field label="Menge"><input className="input" value={itemEdit.quantity} onChange={(e) => setItemEdit({ ...itemEdit, quantity: e.target.value })} /></Field>
            <Field label="Kategorie">
              <select className="input" value={itemEdit.category} onChange={(e) => setItemEdit({ ...itemEdit, category: e.target.value })}>
                {data.categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <div className="flex gap-2">
              <button type="button" className="btn-danger" onClick={async () => { await del(`/api/shopping/items/${itemEdit.id}`); setItemEdit(null); loadItems(); }}><Trash2 className="h-4 w-4" /></button>
              <button className="btn-primary flex-1">Speichern</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={!!listEdit} onClose={() => setListEdit(null)} title={listEdit?.id ? 'Liste bearbeiten' : 'Neue Liste'}>
        {listEdit && (
          <form className="space-y-4" onSubmit={async (e) => {
            e.preventDefault(); setError('');
            try {
              if (listEdit.id) await put(`/api/shopping/lists/${listEdit.id}`, { name: listEdit.name, emoji: listEdit.emoji });
              else { const l = await post('/api/shopping/lists', { name: listEdit.name, emoji: listEdit.emoji }); setListId(l.id); }
              setListEdit(null); loadLists();
            } catch (err) { setError(err.message); }
          }}>
            <Field label="Name"><input className="input" required autoFocus value={listEdit.name} onChange={(e) => setListEdit({ ...listEdit, name: e.target.value, emoji: listEdit.id ? listEdit.emoji : guessIcon(e.target.value, 'lists', 'cart') })} placeholder="z. B. Drogerie, Baumarkt" /></Field>
            <Field label="Symbol"><IconPicker set="lists" value={listEdit.emoji} onChange={(v) => setListEdit({ ...listEdit, emoji: v })} /></Field>
            <div className="flex gap-2">
              {listEdit.id && <button type="button" className="btn-danger" onClick={async () => { if (!confirm(`Liste „${listEdit.name}“ mit allen Artikeln löschen?`)) return; try { await del(`/api/shopping/lists/${listEdit.id}`); setListEdit(null); loadLists(); } catch (err) { setError(err.message); } }}><Trash2 className="h-4 w-4" /></button>}
              <button className="btn-primary flex-1">Speichern</button>
            </div>
            <Alert>{error}</Alert>
          </form>
        )}
      </Modal>

      <AssistantButton module="einkauf" onApplied={loadItems} examples={['Was brauche ich für Lasagne für 4?', 'Wocheneinkauf für 2 Personen', 'Frühstück fürs Wochenende']} placeholder="z. B. Zutaten für Pfannkuchen" />
    </div>
  );
}
