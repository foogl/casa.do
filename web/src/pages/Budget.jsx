import { useCallback, useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, CircleUserRound, Plus, Settings2, SlidersHorizontal, Tag, Wallet } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { useLive } from '../lib/live.js';
import { euro, todayStr, useMembers } from '../lib/members.js';
import { useAuth } from '../lib/auth.jsx';
import { IconPicker, IconTile, ItemIcon, guessIcon } from '../lib/icons.jsx';
import { Alert, Avatar, DetailRow, Field, PageHeader, Spinner } from '../components/ui.jsx';
import EntryPage from '../components/EntryPage.jsx';
import { askDelete, showAlert } from '../components/Dialog.jsx';
import { Donut, Progress } from '../components/Charts.jsx';
import { PillMenu, QuickAdd, ViewMenu, groupList, useViewPrefs } from '../components/QuickAdd.jsx';
import AssistantButton from '../components/Assistant.jsx';

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return ymd(d); };
const dayLabel = (d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const COLORS = ['#1f8ef1', '#16a34a', '#e5484d', '#d97706', '#8b5cf6', '#0ea5e9', '#ec4899', '#64748b'];

/** "47,80 Rewe" / "Rewe 47.80 €" -> { amount: 47.8, description: 'Rewe' } */
function parseAmount(text) {
  const m = text.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur|euro)?/i);
  if (!m) return null;
  const amount = Number(m[1].replace(',', '.'));
  const description = text.replace(m[0], ' ').replace(/\s+/g, ' ').replace(/^\s*(für|bei)\s+/i, '').trim();
  return amount > 0 ? { amount, description } : null;
}

/** Kategorie anhand des Texts vorschlagen: Name der Kategorie oder passendes Icon */
function guessCategory(text, cats) {
  const t = text.toLowerCase();
  const byName = cats.find((c) => t.includes(c.name.toLowerCase()));
  if (byName) return byName.id;
  const icon = guessIcon(text, 'budget');
  return (icon && cats.find((c) => c.emoji === icon)?.id) || null;
}

function CategoryManager({ cats, onChanged, onClose }) {
  const [edit, setEdit] = useState(null);
  if (edit) {
    return (
      <EntryPage editing title={edit.id ? 'Kategorie bearbeiten' : 'Neue Kategorie'} onClose={() => setEdit(null)}
        onDelete={edit.id && (async () => { if (!(await askDelete(`Kategorie „${edit.name}“ löschen?`))) return; await del(`/api/budget/categories/${edit.id}`); setEdit(null); onChanged(); })}>
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (edit.id) await put(`/api/budget/categories/${edit.id}`, edit); else await post('/api/budget/categories', edit); setEdit(null); onChanged(); }}>
          <Field label="Name"><input className="input" required placeholder="z. B. Lebensmittel" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value, emoji: edit.id ? edit.emoji : guessIcon(e.target.value, 'budget', 'money') })} /></Field>
          <IconPicker set="budget" value={edit.emoji} onChange={(v) => setEdit({ ...edit, emoji: v })} />
          <div className="flex flex-wrap gap-1.5">{COLORS.map((c) => <button type="button" key={c} onClick={() => setEdit({ ...edit, color: c })} className={`h-7 w-7 rounded-full ${edit.color === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface' : ''}`} style={{ background: c }} aria-label={c} />)}</div>
          <Field label="Monatliches Limit (€)"><input className="input" type="number" min={0} step="1" value={edit.monthlyLimit ?? ''} onChange={(e) => setEdit({ ...edit, monthlyLimit: e.target.value === '' ? null : Number(e.target.value) })} /></Field>
          <button className="btn-primary w-full">Speichern</button>
        </form>
      </EntryPage>
    );
  }
  return (
    <EntryPage title="Kategorien & Limits" back="Zum Budget" onClose={onClose}>
    <div className="space-y-3 py-2.5">
      <div className="rows -mx-3 overflow-hidden">
        {cats.map((c) => (
          <button key={c.id} onClick={() => setEdit({ ...c })} className="flex w-full items-center gap-3 p-3 text-left hover:bg-sunken">
            <IconTile value={c.emoji} fallback="money" color={c.color} size="h-9 w-9" /><span className="flex-1 font-medium">{c.name}</span>
            <span className="text-sm text-muted">{c.monthlyLimit ? `Limit ${euro(c.monthlyLimit)}` : 'kein Limit'}</span>
          </button>
        ))}
      </div>
      <button className="btn-add w-full" onClick={() => setEdit({ name: '', emoji: 'money', color: COLORS[cats.length % COLORS.length], monthlyLimit: null })}><Plus className="h-4 w-4" /> Kategorie</button>
    </div>
    </EntryPage>
  );
}

export default function Budget() {
  const { user } = useAuth();
  const members = useMembers();
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [data, setData] = useState(null);
  const [cats, setCats] = useState([]);
  const [edit, setEdit] = useState(null);
  const [manage, setManage] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [quick, setQuick] = useState({ type: 'expense', categoryId: undefined, bookedOn: todayStr(), paidBy: null });
  const [prefs, setPrefs] = useViewPrefs('budget', { sort: 'date', group: false, groupBy: 'day' });

  const load = useCallback(() => {
    get(`/api/budget?month=${monthKey(month)}`).then(setData);
    get('/api/budget/categories').then(setCats);
  }, [month]);
  useEffect(() => { load(); }, [load]);
  useLive('budget', load);

  const cat = (id) => cats.find((c) => c.id === id);
  const member = (id) => members.find((m) => m.id === id);
  const paidBy = quick.paidBy || user.id;
  // Kategorie: von Hand gewählt (auch „keine“ = null) oder aus dem Text erraten
  const quickCat = quick.categoryId !== undefined ? quick.categoryId : guessCategory(text, cats);

  async function save(e) {
    e.preventDefault(); setError('');
    try {
      const amount = Math.abs(Number(String(edit.amountText).replace(',', '.'))) * (edit.type === 'expense' ? -1 : 1);
      const body = { amount, description: edit.description, categoryId: edit.type === 'expense' ? edit.categoryId : null, bookedOn: edit.bookedOn, paidBy: edit.paidBy };
      if (edit.id) await put(`/api/budget/transactions/${edit.id}`, body); else await post('/api/budget/transactions', body);
      if (edit.id) setEdit({ ...edit, ...body, orig: undefined, view: true }); else { setText(''); setEdit(null); }
      load();
    } catch (err) { setError(err.message); }
  }

  const draft = () => {
    const p = parseAmount(text);
    return { type: quick.type, amountText: p ? String(p.amount).replace('.', ',') : '', description: p ? p.description : text.trim(), categoryId: quickCat, bookedOn: quick.bookedOn, paidBy };
  };

  async function quickAdd() {
    const p = parseAmount(text);
    if (!p) { setError(''); setEdit(draft()); return; } // ohne Betrag: Formular öffnen
    setBusy(true);
    try {
      await post('/api/budget/transactions', { amount: p.amount * (quick.type === 'expense' ? -1 : 1), description: p.description, categoryId: quick.type === 'expense' ? quickCat : null, bookedOn: quick.bookedOn, paidBy });
      setText(''); setQuick((q) => ({ ...q, categoryId: undefined }));
      load();
    } catch (err) { showAlert(err.message); } finally { setBusy(false); }
  }

  const balance = data ? data.income - data.expenses : 0;
  const maxTrend = data ? Math.max(1, ...data.trend.map((t) => Math.max(t.expenses, t.income))) : 1;
  const parts = data ? [...cats.map((c) => ({ label: c.name, value: data.byCategory[c.id] || 0, color: c.color })), { label: 'Ohne Kategorie', value: data.byCategory.none || 0, color: 'var(--muted)' }].filter((p) => p.value > 0).sort((a, b) => b.value - a.value) : [];

  const txs = data ? [...data.transactions].sort((a, b) => (prefs.sort === 'amount' ? Math.abs(b.amount) - Math.abs(a.amount) : b.bookedOn.localeCompare(a.bookedOn))) : [];
  const groups = !prefs.group ? [['', txs]]
    : prefs.groupBy === 'category' ? groupList(txs, (t) => (t.amount > 0 ? 'Einnahmen' : cat(t.categoryId)?.name || 'Ohne Kategorie'), (k) => { const i = cats.findIndex((c) => c.name === k); return k === 'Einnahmen' ? -1 : i < 0 ? 999 : i; })
      : prefs.groupBy === 'person' ? groupList(txs, (t) => member(t.paidBy)?.name || 'Unbekannt')
        : groupList(txs, (t) => dayLabel(t.bookedOn), () => 0);

  const quickDateLabel = quick.bookedOn === todayStr() ? 'Heute' : quick.bookedOn === yesterday() ? 'Gestern' : dayLabel(quick.bookedOn);
  const qc = cat(quickCat);
  const options = (
    <>
      <PillMenu icon={quick.type === 'expense' ? ArrowUpRight : ArrowDownLeft} label={quick.type === 'expense' ? 'Ausgabe' : 'Einnahme'} active value={quick.type} onChange={(v) => setQuick({ ...quick, type: v })}
        options={[{ value: 'expense', label: 'Ausgabe', icon: ArrowUpRight }, { value: 'income', label: 'Einnahme', icon: ArrowDownLeft }]} />
      {quick.type === 'expense' && (
        <PillMenu icon={Tag} label={qc ? qc.name : 'Ohne Kategorie'} active={!!qc} value={quickCat} onChange={(v) => setQuick({ ...quick, categoryId: v })} width="w-60"
          options={[...cats.map((c) => ({ value: c.id, label: c.name, icon: (p) => <ItemIcon value={c.emoji} fallback="money" {...p} /> })), { value: null, label: 'Ohne Kategorie' }]} />
      )}
      <PillMenu icon={CalendarDays} label={quickDateLabel} value={quick.bookedOn} onChange={(v) => setQuick({ ...quick, bookedOn: v })}
        options={[{ value: todayStr(), label: 'Heute' }, { value: yesterday(), label: 'Gestern' }]}>
        {({ close }) => <input type="date" className="input mt-1 !py-1.5 text-sm" value={quick.bookedOn} onChange={(e) => { if (e.target.value) { setQuick({ ...quick, bookedOn: e.target.value }); close(); } }} />}
      </PillMenu>
      {members.length > 1 && (
        <PillMenu icon={CircleUserRound} label={member(paidBy)?.name || 'Ich'} value={paidBy} onChange={(v) => setQuick({ ...quick, paidBy: v })}
          options={members.map((m) => ({ value: m.id, label: m.name }))} />
      )}
      <button type="button" className="pill" onMouseDown={(e) => e.preventDefault()} onClick={() => { setError(''); setEdit(draft()); }}><SlidersHorizontal className="h-3.5 w-3.5" />Mehr</button>
    </>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Budget" subtitle="Haushaltskasse" action={<>
        <ViewMenu prefs={prefs} setPrefs={setPrefs} sorts={[['date', 'Datum'], ['amount', 'Betrag']]} groups={[['day', 'Tag'], ['category', 'Kategorie'], ['person', 'Person']]} />
        <button className="icon-btn" onClick={() => setManage(true)} title="Kategorien & Limits"><Settings2 className="h-4 w-4" /></button>
      </>} />

      <QuickAdd value={text} onChange={setText} onSubmit={quickAdd} busy={busy} options={options}
        placeholder={quick.type === 'expense' ? 'Ausgabe, z. B. 47,80 Rewe' : 'Einnahme, z. B. 2400 Gehalt'}
        aiHint="Die KI bucht es, z. B. „Tankfüllung 65 € gestern“, oder beantwortet Fragen zum Budget" />

      <div className="mb-4 flex items-center justify-between">
        <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Vorheriger Monat"><ChevronLeft className="h-4 w-4" /></button>
        <div className="font-semibold">{month.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</div>
        <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Nächster Monat"><ChevronRight className="h-4 w-4" /></button>
      </div>

      {!data ? <Spinner className="h-6 w-6 text-muted" /> : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            {[['Ausgaben', data.expenses, ArrowUpRight, 'text-danger', ''], ['Einnahmen', data.income, ArrowDownLeft, 'text-success', ''], ['Saldo', balance, Wallet, 'text-accent', balance < 0 ? 'text-danger' : 'text-success']].map(([l, v, I, ic, tone]) => (
              <div key={l} className="card p-4">
                <div className="flex items-center gap-1.5 text-xs text-muted"><I className={`h-3.5 w-3.5 ${ic}`} /> {l}</div>
                <div className={`mt-1 text-lg font-semibold sm:text-2xl ${tone}`}>{euro(v)}</div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="panel">
              <h2 className="mb-4 font-semibold">Kategorien</h2>
              {parts.length > 0 && (
                <div className="mb-5 flex items-center gap-5">
                  <Donut parts={parts} size={110} stroke={11} />
                  <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                    {parts.slice(0, 5).map((p) => (
                      <div key={p.label} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} /><span className="min-w-0 flex-1 truncate">{p.label}</span><span className="text-muted">{Math.round((p.value / data.expenses) * 100)} %</span></div>
                    ))}
                  </div>
                </div>
              )}
              <div className="space-y-3">
                {cats.map((c) => {
                  const spent = data.byCategory[c.id] || 0;
                  const over = c.monthlyLimit && spent > c.monthlyLimit;
                  if (!c.monthlyLimit) return null;
                  return (
                    <div key={c.id}>
                      <div className="mb-1 flex items-center justify-between text-sm"><span className="flex items-center gap-1.5"><ItemIcon value={c.emoji} fallback="money" className="h-4 w-4 text-muted" />{c.name}</span><span className={over ? 'font-semibold text-danger' : 'text-muted'}>{euro(spent)} / {euro(c.monthlyLimit)}</span></div>
                      <Progress value={(spent / c.monthlyLimit) * 100} color={over ? 'var(--danger)' : c.color} />
                    </div>
                  );
                })}
                {data.expenses === 0 && <p className="text-sm text-muted">Noch keine Ausgaben in diesem Monat.</p>}
                {!cats.some((c) => c.monthlyLimit) && <p className="text-xs text-muted">Tipp: Limits pro Kategorie über das Zahnrad oben rechts festlegen.</p>}
              </div>
            </section>

            <section className="panel">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-semibold">Letzte 6 Monate</h2>
                <div className="flex gap-3 text-xs text-muted"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-danger" />Ausgaben</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-success" />Einnahmen</span></div>
              </div>
              <div className="flex h-40 items-end gap-2">
                {data.trend.map((t) => (
                  <div key={t.month} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex h-32 w-full items-end justify-center gap-1">
                      <div className="w-2.5 rounded-full bg-danger/80" style={{ height: `${Math.max(3, (t.expenses / maxTrend) * 100)}%` }} title={`Ausgaben ${euro(t.expenses)}`} />
                      <div className="w-2.5 rounded-full bg-success/80" style={{ height: `${Math.max(3, (t.income / maxTrend) * 100)}%` }} title={`Einnahmen ${euro(t.income)}`} />
                    </div>
                    <span className="text-[11px] text-muted">{new Date(`${t.month}-01`).toLocaleDateString('de-DE', { month: 'short' })}</span>
                  </div>
                ))}
              </div>
              {members.length > 1 && (
                <div className="mt-5 space-y-2 border-t border-line pt-4">
                  <h3 className="text-sm font-semibold">Wer hat bezahlt?</h3>
                  {members.map((m) => <div key={m.id} className="flex items-center gap-2 text-sm"><Avatar name={m.name} color={m.color} photo={m.photo} size="h-6 w-6 text-[10px]" /><span className="flex-1">{m.name}</span><span className="text-muted">{euro(data.byPerson[m.id] || 0)}</span></div>)}
                </div>
              )}
            </section>
          </div>

          <section className="mt-5">
            <h2 className="section-title mb-2">Buchungen</h2>
            {txs.length === 0 && <div className="card p-4 text-sm text-muted">Keine Buchungen in diesem Monat.</div>}
            {groups.map(([g, list]) => (
              <div key={g || 'all'} className="mb-4">
                {g && <h3 className="mb-1.5 text-xs font-medium text-muted">{g} <span className="opacity-70">· {euro(list.reduce((s, t) => s + t.amount, 0))}</span></h3>}
                <div className="card rows overflow-hidden">
                  {list.map((t) => {
                    const c = cat(t.categoryId);
                    const who = member(t.paidBy);
                    return (
                      <button key={t.id} onClick={() => { setError(''); setEdit({ ...t, view: true, type: t.amount < 0 ? 'expense' : 'income', amountText: String(Math.abs(t.amount)).replace('.', ',') }); }} className="flex w-full items-center gap-3 p-3 text-left hover:bg-sunken">
                        {t.amount > 0 ? <IconTile value="coins" color="var(--success)" /> : <IconTile value={c?.emoji} fallback="money" color={c?.color || 'var(--muted)'} />}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{t.description || c?.name || (t.amount > 0 ? 'Einnahme' : 'Ausgabe')}</div>
                          <div className="text-xs text-muted">{dayLabel(t.bookedOn)}{c && t.description ? ` · ${c.name}` : ''}{who ? ` · ${who.name}` : ''}</div>
                        </div>
                        <span className={`font-semibold ${t.amount < 0 ? '' : 'text-success'}`}>{t.amount > 0 ? '+' : ''}{euro(t.amount)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        </>
      )}

      {edit && (
        <EntryPage back="Alle Buchungen" editing={!edit.view} title={edit.view ? edit.description || cat(edit.categoryId)?.name || (edit.type === 'income' ? 'Einnahme' : 'Ausgabe') : edit.id ? 'Buchung bearbeiten' : edit.type === 'income' ? 'Neue Einnahme' : 'Neue Ausgabe'}
          icon={edit.view && (edit.type === 'income' ? <IconTile value="coins" color="var(--success)" /> : <IconTile value={cat(edit.categoryId)?.emoji} fallback="money" color={cat(edit.categoryId)?.color || 'var(--muted)'} />)}
          onClose={() => setEdit(edit.view || !edit.id ? null : edit.orig)} onEdit={() => { setError(''); setEdit({ ...edit, view: false, orig: edit }); }}
          onDelete={edit.id && (async () => { if (await askDelete('Buchung löschen?', `${euro(edit.amount)} vom ${dayLabel(edit.bookedOn)} wird endgültig gelöscht.`)) { await del(`/api/budget/transactions/${edit.id}`); setEdit(null); load(); } })}>
        {edit.view ? (
          <div className="rows">
            <DetailRow icon={Wallet}><span className={`text-lg font-semibold ${edit.amount > 0 ? 'text-success' : ''}`}>{edit.amount > 0 ? '+' : ''}{euro(edit.amount)}</span></DetailRow>
            <DetailRow icon={CalendarDays}>{new Date(`${edit.bookedOn}T12:00`).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</DetailRow>
            {edit.type === 'expense' && <DetailRow icon={Tag}>{cat(edit.categoryId)?.name || 'Ohne Kategorie'}</DetailRow>}
            <DetailRow icon={CircleUserRound}>{member(edit.paidBy) && <span className="flex items-center gap-1.5"><Avatar name={member(edit.paidBy).name} color={member(edit.paidBy).color} photo={member(edit.paidBy).photo} size="h-6 w-6 text-[10px]" />{edit.type === 'income' ? 'Von' : 'Bezahlt von'} {member(edit.paidBy).name}</span>}</DetailRow>
          </div>
        ) : (
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-2 gap-1 rounded-full border border-line p-1 text-sm">
              {[['expense', 'Ausgabe'], ['income', 'Einnahme']].map(([k, l]) => <button type="button" key={k} onClick={() => setEdit({ ...edit, type: k })} className={`rounded-full py-2 font-medium ${edit.type === k ? (k === 'expense' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success') : 'text-muted'}`}>{l}</button>)}
            </div>
            <div className="relative"><input className="input !py-5 text-center text-3xl font-semibold" inputMode="decimal" required autoFocus placeholder="0,00" value={edit.amountText} onChange={(e) => setEdit({ ...edit, amountText: e.target.value.replace(/[^\d.,]/g, '') })} /><span className="absolute right-5 top-1/2 -translate-y-1/2 text-xl text-muted">€</span></div>
            <Field label="Wofür?"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} placeholder={edit.type === 'income' ? 'z. B. Gehalt' : 'z. B. Wocheneinkauf Rewe'} /></Field>
            {edit.type === 'expense' && (
              <div className="grid grid-cols-4 gap-2">
                {cats.map((c) => (
                  <button type="button" key={c.id} onClick={() => setEdit({ ...edit, categoryId: c.id })} className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] font-medium ${edit.categoryId === c.id ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted'}`}>
                    <ItemIcon value={c.emoji} fallback="money" className="h-5 w-5" /><span className="w-full truncate text-center">{c.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Datum"><input className="input" type="date" value={edit.bookedOn} onChange={(e) => setEdit({ ...edit, bookedOn: e.target.value })} /></Field>
              <Field label={edit.type === 'income' ? 'Von' : 'Bezahlt von'}>
                <select className="input" value={edit.paidBy || ''} onChange={(e) => setEdit({ ...edit, paidBy: e.target.value || null })}>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              </Field>
            </div>
            <Alert>{error}</Alert>
            <button className="btn-primary w-full">Speichern</button>
          </form>
        )}
        </EntryPage>
      )}
      {manage && <CategoryManager cats={cats} onChanged={load} onClose={() => setManage(false)} />}
      <AssistantButton module="budget" onApplied={load} examples={['47,80 € bei Rewe für Lebensmittel', 'Tankfüllung 65 € gestern', 'Wie viel haben wir diesen Monat ausgegeben?']} placeholder="z. B. 12 € Apotheke" />
    </div>
  );
}
