import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarDays, ChevronDown, CloudDownload, ExternalLink, Link2, ListChecks, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { Alert, CopyButton, Field, Spinner } from './ui.jsx';
import { askConfirm, askDelete } from './Dialog.jsx';
import CalendarConnect from './CalendarConnect.jsx';

const MODES = [
  ['off', 'Aus'],
  ['read', 'Anzeigen'],
  ['sync', 'Abgleichen'],
];

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden="true">
      <path fill="#4285F4" d="M22.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.3-4.7 3.3-7.9Z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9l3.7-2.8Z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7.1l3.7 2.8c.9-2.6 3.3-4.5 6.2-4.5Z" />
    </svg>
  );
}

/** Verwaltung: eigenen Google-OAuth-Client eintragen */
function GoogleSetup({ onSaved }) {
  const [cfg, setCfg] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ clientId: '', clientSecret: '' });
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [busy, setBusy] = useState(false);
  const load = () => get('/api/settings/integrations').then((d) => { setCfg(d.google); setForm({ clientId: d.google.clientId, clientSecret: '' }); setOpen((o) => o || !d.google.configured); });
  useEffect(() => { load(); }, []);
  if (!cfg) return null;

  async function save(e) {
    e.preventDefault();
    setBusy(true); setMsg({ error: '', ok: '' });
    try { await put('/api/settings/integrations/google', form); setMsg({ error: '', ok: 'Gespeichert ✓ Jetzt kann jede Person ihr Google-Konto verbinden.' }); await load(); onSaved?.(); } catch (err) { setMsg({ error: err.message, ok: '' }); } finally { setBusy(false); }
  }

  return (
    <div className="rounded-2xl border border-line">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 p-3 text-left text-sm">
        <Settings2 className="h-4 w-4 shrink-0 text-muted" />
        <span className="flex-1 font-medium">Google einrichten <span className="font-normal text-muted">(Verwaltung)</span></span>
        <span className={`chip ${cfg.configured ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'}`}>{cfg.configured ? 'eingerichtet' : 'fehlt'}</span>
        <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <form onSubmit={save} className="space-y-3 border-t border-line p-4">
          <p className="text-sm text-muted">Einmalig für den ganzen Haushalt: In der Google Cloud Console einen OAuth-Client vom Typ „Webanwendung“ anlegen und diese Adressen eintragen:</p>
          {cfg.redirectUri ? (
            <>
              <Field label="Autorisierte JavaScript-Quelle">
                <div className="flex items-center gap-2 rounded-2xl bg-sunken p-2.5"><code className="flex-1 break-all text-xs">{cfg.origin}</code><CopyButton text={cfg.origin} /></div>
              </Field>
              <Field label="Autorisierte Weiterleitungs-URI">
                <div className="flex items-center gap-2 rounded-2xl bg-sunken p-2.5"><code className="flex-1 break-all text-xs">{cfg.redirectUri}</code><CopyButton text={cfg.redirectUri} /></div>
              </Field>
            </>
          ) : <Alert>Erst unter „System“ die Domain festlegen, dann gibt es hier die Weiterleitungs-Adresse.</Alert>}
          <a className="inline-flex items-center gap-1 text-sm text-accent hover:underline" href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Google Cloud Console öffnen <ExternalLink className="h-3.5 w-3.5" /></a>
          <p className="text-sm text-muted">Unter „APIs & Dienste → Bibliothek“ die <b>Google Calendar API</b> und die <b>Google Tasks API</b> aktivieren.</p>
          <Field label="Client-ID"><input className="input font-mono text-sm" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} placeholder="….apps.googleusercontent.com" /></Field>
          <Field label="Clientschlüssel (Client Secret)" hint={cfg.configured ? 'Leer lassen, um den gespeicherten zu behalten' : 'Wird verschlüsselt gespeichert'}><input className="input font-mono text-sm" type="password" autoComplete="off" value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} /></Field>
          <Alert>{msg.error}</Alert><Alert tone="success">{msg.ok}</Alert>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={busy || !form.clientId}>Speichern</button>
            {cfg.configured && <button type="button" className="btn-ghost text-danger" onClick={async () => { if (await askDelete('Google-Zugang entfernen?', 'Verbundene Konten im Haushalt funktionieren dann nicht mehr.', 'Entfernen')) { await put('/api/settings/integrations/google', { remove: true }); load(); onSaved?.(); } }}>Entfernen</button>}
          </div>
        </form>
      )}
    </div>
  );
}

function AccountCalendars({ account, onChanged }) {
  const [cals, setCals] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  useEffect(() => { get(`/api/integrations/${account.id}/calendars`).then(setCals).catch((e) => setError(e.message)); }, [account.id]);
  const active = new Map(account.calendars.map((c) => [c.calendarId, c]));

  async function setMode(cal, mode) {
    if (mode === 'sync' && !(await askConfirm({ title: `„${cal.name}“ mit casa.do abgleichen?`, text: 'Termine aus diesem Google-Kalender werden zu casa.do-Terminen (für den ganzen Haushalt sichtbar), und alle casadu-Termine werden in diesen Kalender eingetragen.\n\nÄnderungen und Löschungen wirken in beide Richtungen.', ok: 'Abgleichen', icon: RefreshCw }))) return;
    setBusy(cal.id); setError('');
    try {
      const r = await put(`/api/integrations/${account.id}/calendars`, { calendarId: cal.id, name: cal.name.slice(0, 60), mode, color: cal.color });
      if (r && r.ok === false) setError(r.error);
      onChanged();
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  }

  if (error && !cals) return <Alert>{error}</Alert>;
  if (!cals) return <div className="p-3"><Spinner /></div>;
  return (
    <div className="space-y-2">
      {cals.map((c) => {
        const a = active.get(c.id);
        const mode = a?.mode || 'off';
        return (
          <div key={c.id} className="rounded-2xl bg-surface-2 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: a?.color || c.color }} />
              <div className="min-w-0 flex-1 basis-40">
                <div className="truncate text-sm font-medium">{c.name}{c.primary && <span className="ml-1.5 text-xs text-muted">Hauptkalender</span>}</div>
                {a && <div className="text-xs text-muted">{mode === 'sync' ? 'Zwei-Wege-Abgleich' : 'wird angezeigt'}{a.lastSync ? ` · ${new Date(a.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>}
              </div>
              <div className="ml-auto flex rounded-full bg-sunken p-0.5 text-xs">
                {MODES.filter(([m]) => m !== 'sync' || c.writable).map(([m, label]) => (
                  <button key={m} disabled={busy === c.id} onClick={() => mode !== m && setMode(c, m)} className={`rounded-full px-2.5 py-1.5 font-medium transition ${mode === m ? 'bg-surface shadow' : 'opacity-60 hover:opacity-100'}`}>{busy === c.id && mode !== m ? '…' : label}</button>
                ))}
              </div>
            </div>
            {a?.lastError && <div className="mt-1.5 flex items-center gap-1 text-xs text-danger"><AlertTriangle className="h-3 w-3" /> {a.lastError}</div>}
          </div>
        );
      })}
      <Alert>{error}</Alert>
    </div>
  );
}

/** Google Tasks: Listen ein-/ausschalten (Zwei-Wege-Abgleich mit „Meine To-dos“) */
function AccountTaskLists({ account, onChanged, onReconnect }) {
  const [res, setRes] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  useEffect(() => { get(`/api/integrations/${account.id}/tasklists`).then(setRes).catch((e) => setError(e.message)); }, [account.id, account.tasksScope]);
  const active = new Map(account.taskLists.map((l) => [l.remoteId, l]));

  async function toggle(l, enabled) {
    setBusy(l.id); setError('');
    try {
      const r = await put(`/api/integrations/${account.id}/tasklists`, { remoteId: l.id, name: l.name.slice(0, 60), enabled });
      if (r && r.ok === false) setError(r.error);
      onChanged();
    } catch (e) { setError(e.message); } finally { setBusy(null); }
  }

  if (error && !res) return <Alert>{error}</Alert>;
  if (!res) return <div className="p-3"><Spinner /></div>;
  if (res.needsReconnect) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
        <span className="min-w-0 flex-1 basis-48 text-muted">Für Google Tasks braucht casa.do eine zusätzliche Berechtigung. Einmal neu verbinden, die Kalender-Einstellungen bleiben erhalten.</span>
        <button className="btn-ghost" onClick={onReconnect}><Link2 className="h-4 w-4" /> Neu verbinden</button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {res.lists.map((l) => {
        const a = active.get(l.id);
        return (
          <div key={l.id} className="rounded-2xl bg-surface-2 p-3">
            <div className="flex items-center gap-3">
              <ListChecks className="h-4 w-4 shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{l.name}</div>
                {a && <div className="text-xs text-muted">Abgleich mit „To-dos“{a.lastSync ? ` · ${new Date(a.lastSync).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>}
              </div>
              <div className="ml-auto flex rounded-full bg-sunken p-0.5 text-xs">
                {[[false, 'Aus'], [true, 'Abgleichen']].map(([on, label]) => (
                  <button key={label} disabled={busy === l.id} onClick={() => !!a !== on && toggle(l, on)} className={`rounded-full px-2.5 py-1.5 font-medium transition ${!!a === on ? 'bg-surface shadow' : 'opacity-60 hover:opacity-100'}`}>{busy === l.id && !!a !== on ? '…' : label}</button>
                ))}
              </div>
            </div>
            {a?.lastError && <div className="mt-1.5 flex items-center gap-1 text-xs text-danger"><AlertTriangle className="h-3 w-3" /> {a.lastError}</div>}
          </div>
        );
      })}
      {!res.lists.length && <p className="text-sm text-muted">Keine Listen in Google Tasks gefunden.</p>}
      <Alert>{error}</Alert>
    </div>
  );
}

export default function IntegrationSettings() {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState({ error: '', ok: '' });
  const [connecting, setConnecting] = useState(false);
  const [subs, setSubs] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const load = () => get('/api/integrations').then(setData);

  useEffect(() => {
    load();
    const p = new URLSearchParams(window.location.search);
    if (p.get('integration') === 'google') {
      setNotice(p.get('ok') ? { ok: 'Google-Konto verbunden ✓ Wähle jetzt, welche Kalender und Aufgabenlisten casa.do anzeigen oder abgleichen soll.', error: '' } : { error: p.get('error') || 'Verbindung fehlgeschlagen', ok: '' });
      window.history.replaceState(null, '', '/einstellungen#integrationen');
      setTimeout(() => document.getElementById('integrationen')?.scrollIntoView({ behavior: 'smooth' }), 300);
    }
  }, []);

  async function connect() {
    setConnecting(true); setNotice({ error: '', ok: '' });
    try { const r = await post('/api/integrations/google/start'); window.location.href = r.url; } catch (e) { setNotice({ error: e.message, ok: '' }); setConnecting(false); }
  }

  async function syncNow() {
    setSyncing(true);
    try {
      const all = data.accounts.flatMap((a) => a.calendars);
      for (const c of all) await post(`/api/calendar/sources/${c.sourceId}/sync`);
      await load();
    } finally { setSyncing(false); }
  }

  if (!data) return <Spinner />;
  const g = data.google;
  const hasCalendars = data.accounts.some((a) => a.calendars.length);

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-sunken"><GoogleMark /></span>
          <h3 className="flex-1 text-sm font-semibold">Google Kalender & Tasks</h3>
          {hasCalendars && <button className="rounded-full p-2 hover:bg-sunken" title="Jetzt abgleichen" onClick={syncNow}><RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /></button>}
        </div>
        <p className="text-sm text-muted">„Anzeigen“ zeigt die Termine im casa.do-Kalender. „Abgleichen“ hält einen Google-Kalender und die casa.do-Termine in beide Richtungen gleich, etwa euren Familienkalender. Google-Tasks-Listen erscheinen unter Aufgaben → To-dos (nur für dich) und werden in beide Richtungen abgeglichen.</p>
        <Alert>{notice.error}</Alert><Alert tone="success">{notice.ok}</Alert>

        {data.accounts.filter((a) => a.provider === 'google').map((a) => (
          <div key={a.id} className="space-y-2 rounded-2xl border border-line p-3">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1 truncate text-sm font-semibold">{a.account}</div>
              <button className="rounded-full p-2 text-danger hover:bg-danger/10" title="Trennen" onClick={async () => { if (await askDelete(`${a.account} trennen?`, 'Bereits abgeglichene Termine bleiben in casa.do und in Google erhalten.', 'Trennen')) { await del(`/api/integrations/${a.id}`); load(); } }}><Trash2 className="h-4 w-4" /></button>
            </div>
            {a.error && <Alert>{a.error}</Alert>}
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">Kalender</div>
            <AccountCalendars account={a} onChanged={load} />
            <div className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted">Google Tasks</div>
            <AccountTaskLists account={a} onChanged={load} onReconnect={connect} />
          </div>
        ))}

        {g.available ? (
          <button className="btn-primary" disabled={connecting} onClick={connect}>{connecting ? <Spinner className="h-4 w-4" /> : <Link2 className="h-4 w-4" />} {data.accounts.length ? 'Weiteres Google-Konto verbinden' : 'Google-Konto verbinden'}</button>
        ) : !g.isAdmin && <Alert tone="info">Google ist noch nicht eingerichtet. Das kann die Verwaltung des Haushalts hier in den Einstellungen erledigen.</Alert>}
        {g.isAdmin && <GoogleSetup onSaved={load} />}
      </div>

      <div className="h-px bg-sunken" />

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-sunken text-muted"><CalendarDays className="h-[18px] w-[18px]" /></span>
          <h3 className="text-sm font-semibold">iCloud, Outlook, Nextcloud & Kalender-Abos</h3>
        </div>
        <p className="text-sm text-muted">Termine aus iCloud (CalDAV), Nextcloud, Outlook oder jedem ICS-Link anzeigen, und casa.do als Abo aufs Handy holen.</p>
        <button className="btn-ghost" onClick={() => setSubs(true)}><CloudDownload className="h-4 w-4" /> Kalender verwalten</button>
      </div>
      <CalendarConnect open={subs} onClose={() => setSubs(false)} />
    </div>
  );
}
