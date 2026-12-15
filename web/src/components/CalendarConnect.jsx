import { useEffect, useState } from 'react';
import { Apple, ArrowLeft, Lock, Users, Check, Cloud, CloudDownload, Mail, Link2, RefreshCw, Smartphone, Trash2, AlertTriangle } from 'lucide-react';
import { del, get, patch, post } from '../lib/api.js';
import { Alert, CopyButton, Field, Modal, Spinner, Toggle } from './ui.jsx';
import { askDelete } from './Dialog.jsx';

const PROVIDERS = [
  {
    id: 'icloud', name: 'iPhone / iCloud', icon: Apple, kind: 'caldav', url: 'https://caldav.icloud.com', needsLogin: true,
    steps: [
      'Öffne account.apple.com und melde dich an.',
      'Unter „Anmeldung und Sicherheit“ → „App-spezifische Passwörter“ ein neues Passwort mit dem Namen „casadu“ erstellen.',
      'Hier deine Apple-ID (E-Mail) und dieses App-Passwort eintragen – nicht dein normales Apple-Passwort.',
    ],
  },
  {
    id: 'google', name: 'Android / Google', icon: Smartphone, kind: 'ics', needsLogin: false,
    steps: [
      'Öffne calendar.google.com am Computer.',
      'Links beim gewünschten Kalender auf ⋮ → „Einstellungen und Freigabe“.',
      'Ganz unten „Privatadresse im iCal-Format“ kopieren und hier einfügen.',
    ],
  },
  {
    id: 'outlook', name: 'Outlook / Microsoft 365', icon: Mail, kind: 'ics', needsLogin: false,
    steps: [
      'Öffne outlook.com → Einstellungen (Zahnrad) → Kalender → „Freigegebene Kalender“.',
      'Unter „Kalender veröffentlichen“ Kalender wählen, „Alle Details anzeigen“ und „Veröffentlichen“.',
      'Den ICS-Link kopieren und hier einfügen.',
    ],
  },
  {
    id: 'nextcloud', name: 'Nextcloud / CalDAV', icon: Cloud, kind: 'caldav', url: 'https://', needsLogin: true,
    steps: [
      'Adresse deines CalDAV-Servers eintragen, bei Nextcloud z. B. https://cloud.example.de/remote.php/dav.',
      'Benutzername und ein App-Passwort (Nextcloud: Einstellungen → Sicherheit → App-Passwort) eintragen.',
    ],
  },
  {
    id: 'ics', name: 'Anderer Kalender-Link (ICS)', icon: Link2, kind: 'ics', needsLogin: false,
    steps: ['Jeder Kalender-Abo-Link (https:// oder webcal://) funktioniert, z. B. Schulferien, Müllabfuhr, Fußballverein.'],
  },
];

const COLORS = ['#0ea5e9', '#22c55e', '#f59e0b', '#ec4899', '#a855f7', '#14b8a6', '#ef4444', '#64748b'];

function SubscribeFeed() {
  const [feed, setFeed] = useState(null);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get('/api/calendar/feed-status').then((d) => setActive(d.active)); }, []);
  const isIos = /iPhone|iPad/.test(navigator.userAgent);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Damit erscheinen alle Termine des Haushalts und deine Aufgaben automatisch im Kalender deines Handys. Der Link ist persönlich – nicht weitergeben.</p>
      {!feed ? (
        <>
          {active && <Alert tone="info">Du hast schon einen Abo-Link. Ein neuer Link macht den alten ungültig.</Alert>}
          <button className="btn-primary w-full" disabled={busy} onClick={async () => { setBusy(true); setFeed(await post('/api/calendar/feed')); setActive(true); setBusy(false); }}>
            {busy ? <Spinner /> : <Link2 className="h-4 w-4" />} {active ? 'Neuen Abo-Link erstellen' : 'Abo-Link erstellen'}
          </button>
          {active && <button className="btn-ghost w-full" onClick={async () => { await del('/api/calendar/feed'); setActive(false); }}>Abo-Link deaktivieren</button>}
        </>
      ) : (
        <>
          <a href={feed.webcal} className="btn-primary w-full"><Smartphone className="h-4 w-4" /> Im Handy-Kalender abonnieren</a>
          <div className="flex items-center gap-2 rounded-2xl bg-sunken p-3"><code className="flex-1 break-all text-xs">{feed.url}</code><CopyButton text={feed.url} /></div>
          <div className="space-y-2 text-sm">
            <div className={`rounded-2xl p-3 ${isIos ? 'bg-accent-soft' : 'bg-surface-2'}`}>
              <b>iPhone:</b> Knopf oben antippen → „Abonnieren“. Oder: Einstellungen → Kalender → Accounts → Account hinzufügen → Andere → „Kalenderabo hinzufügen“ → Link einfügen.
            </div>
            <div className={`rounded-2xl p-3 ${!isIos ? 'bg-success/15' : 'bg-surface-2'}`}>
              <b>Android:</b> Am Computer calendar.google.com öffnen → links bei „Weitere Kalender“ auf + → „Per URL“ → Link einfügen. Erscheint danach im Google-Kalender auf dem Handy (Google aktualisiert alle paar Stunden).
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function AddSource({ onDone, onBack }) {
  const [prov, setProv] = useState(null);
  const [form, setForm] = useState({ name: '', url: '', username: '', password: '', color: COLORS[0], shared: true });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!prov) {
    return (
      <div className="space-y-2">
        <button className="mb-2 flex items-center gap-1 text-sm text-muted" onClick={onBack}><ArrowLeft className="h-4 w-4" /> Zurück</button>
        {PROVIDERS.map((p) => (
          <button key={p.id} onClick={() => { setProv(p); setForm({ ...form, name: p.id === 'ics' ? '' : `Kalender (${p.name.split(' ')[0]})`, url: p.url || '' }); }} className="flex w-full items-center gap-3 rounded-2xl border border-line p-4 text-left font-medium hover:bg-sunken">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sunken text-muted"><p.icon className="h-[18px] w-[18px]" /></span> {p.name}
          </button>
        ))}
        <p className="pt-2 text-xs text-muted">Hinweis: Eine Web-App darf den Kalender direkt auf dem Handy nicht auslesen. Deshalb verbinden wir den Online-Kalender dahinter (iCloud, Google, Outlook …), mit dem dein Handy ohnehin synchronisiert.</p>
      </div>
    );
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await post('/api/calendar/sources', { ...form, kind: prov.kind });
      onDone();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <button type="button" className="flex items-center gap-1 text-sm text-muted" onClick={() => setProv(null)}><ArrowLeft className="h-4 w-4" /> {prov.name}</button>
      <ol className="list-decimal space-y-1 rounded-2xl bg-surface-2 p-4 pl-8 text-sm">
        {prov.steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      <Field label="Name in der App"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="z. B. Lenas Kalender" /></Field>
      {(prov.id !== 'icloud') && <Field label={prov.kind === 'caldav' ? 'Server-Adresse' : 'Kalender-Link'}><input className="input font-mono text-sm" required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={prov.kind === 'ics' ? 'https://… .ics' : 'https://'} /></Field>}
      {prov.needsLogin && (
        <>
          <Field label={prov.id === 'icloud' ? 'Apple-ID (E-Mail)' : 'Benutzername'}><input className="input" required autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="App-Passwort"><input className="input" type="password" required autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        </>
      )}
      <div className="flex gap-2">{COLORS.map((c) => <button type="button" key={c} onClick={() => setForm({ ...form, color: c })} className={`h-8 w-8 rounded-full ${form.color === c ? 'ring-2 ring-accent ring-offset-2 ring-offset-white' : ''}`} style={{ background: c }} />)}</div>
      <Toggle checked={form.shared} onChange={(v) => setForm({ ...form, shared: v })} label="Für alle im Haushalt sichtbar" hint="Aus: nur du siehst diese Termine" />
      <Alert>{error}</Alert>
      <button className="btn-primary w-full" disabled={busy}>{busy ? <><Spinner /> Verbinde …</> : <><Check className="h-4 w-4" /> Verbinden</>}</button>
    </form>
  );
}

export default function CalendarConnect({ open, onClose, onChanged }) {
  const [tab, setTab] = useState('show');
  const [sources, setSources] = useState(null);
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(null);
  const load = () => get('/api/calendar/sources').then(setSources);
  useEffect(() => { if (open) { load(); setAdding(false); } }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Handy-Kalender">
      <div className="mb-4 flex gap-1 rounded-full bg-sunken p-1 text-sm">
        {[['show', 'In der App anzeigen'], ['sub', 'Aufs Handy holen']].map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-full py-2 font-medium transition ${tab === k ? 'bg-surface shadow' : 'opacity-60'}`}>{l}</button>)}
      </div>
      {tab === 'sub' ? <SubscribeFeed /> : adding ? (
        <AddSource onBack={() => setAdding(false)} onDone={() => { setAdding(false); load(); onChanged?.(); }} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Zeig die Termine aus euren Handy-Kalendern hier in der App – jede Person kann ihre eigenen verbinden.</p>
          {!sources ? <Spinner /> : sources.map((s) => (
            <div key={s.id} className="flex items-center gap-3 rounded-2xl border border-line p-3">
              <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: s.color }} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{s.name}</div>
                <div className="text-xs text-muted">{s.mine ? (s.shared ? 'für alle sichtbar' : 'nur für dich') : `von ${s.owner}`}{s.lastSync ? ` · ${new Date(s.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>
                {s.lastError && <div className="mt-0.5 flex items-center gap-1 text-xs text-danger"><AlertTriangle className="h-3 w-3" /> {s.lastError}</div>}
              </div>
              <button className="rounded-full p-2 hover:bg-sunken" title="Jetzt abgleichen" onClick={async () => { setSyncing(s.id); await post(`/api/calendar/sources/${s.id}/sync`); setSyncing(null); load(); onChanged?.(); }}>
                <RefreshCw className={`h-4 w-4 ${syncing === s.id ? 'animate-spin' : ''}`} />
              </button>
              {s.mine && <button className="rounded-full p-2 hover:bg-sunken" title={s.shared ? 'Nur für mich' : 'Für alle'} onClick={async () => { await patch(`/api/calendar/sources/${s.id}`, { shared: !s.shared }); load(); onChanged?.(); }}>{s.shared ? <Users className="h-4 w-4" /> : <Lock className="h-4 w-4" />}</button>}
              {s.mine && <button className="rounded-full p-2 text-danger hover:bg-danger/10" onClick={async () => { if (await askDelete(`${s.name} trennen?`, undefined, 'Trennen')) { await del(`/api/calendar/sources/${s.id}`); load(); onChanged?.(); } }}><Trash2 className="h-4 w-4" /></button>}
            </div>
          ))}
          <button className="btn-primary w-full" onClick={() => setAdding(true)}><CloudDownload className="h-4 w-4" /> Kalender verbinden</button>
        </div>
      )}
    </Modal>
  );
}
