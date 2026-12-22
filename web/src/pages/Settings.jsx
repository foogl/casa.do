import { useEffect, useState } from 'react';
import { useTheme } from '../lib/theme.js';
import { MAIN, BOTTOM_COUNT } from '../lib/nav.js';
import { hasTile, orderedNav, toggleTile, useUiPrefs } from '../lib/uiPrefs.jsx';
import { ItemIcon } from '../lib/icons.jsx';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Coffee, Info, Lock, Server, ChevronRight, LogOut, Mail, Monitor, Palette, ShieldCheck, Users, Home as HomeIcon, KeyRound, Plug, X, EyeOff, Bot, BellRing, Sun, Moon, UserRound, SunMoon, Check, ArrowUp, ArrowDown, Eye, EyeOff as EyeClosed, Navigation, Plus, LayoutGrid, Smartphone, Mic } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { del, get, patch, post, put } from '../lib/api.js';
import AiIcon from '../components/AiIcon.jsx';
import { Alert, Avatar, CopyButton, Field, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import TotpEnroll from '../components/TotpEnroll.jsx';
import AlexaSettings from '../components/AlexaSettings.jsx';
import TokenSettings from '../components/TokenSettings.jsx';
import NotificationSettings from '../components/NotificationSettings.jsx';
import PhotoPicker from '../components/PhotoPicker.jsx';
import SystemSettings from '../components/SystemSettings.jsx';
import IntegrationSettings from '../components/IntegrationSettings.jsx';
import AndroidApp from '../components/AndroidApp.jsx';
import { DONATE_URL, LICENSE_URL, SOURCE_URL } from '../lib/about.js';

function About() {
  const [version, setVersion] = useState('');
  useEffect(() => { get('/api/health').then((d) => setVersion(d.version)).catch(() => {}); }, []);
  return (
    <div className="space-y-3 text-sm text-muted">
      <p><b>casa.do</b>{version && ` · Version ${version}`}</p>
      <p>Freie Software unter der <a className="text-accent hover:underline" href={LICENSE_URL} target="_blank" rel="noreferrer">GNU Affero General Public License v3</a>. Du darfst sie nutzen, verändern und weitergeben, Veränderungen müssen ebenfalls offen bleiben.</p>
      <div className="flex flex-wrap gap-2">
        {SOURCE_URL && <a className="btn-ghost !py-2" href={SOURCE_URL} target="_blank" rel="noreferrer">Quellcode</a>}
        {DONATE_URL && <a className="btn-ghost !py-2" href={DONATE_URL} target="_blank" rel="noreferrer"><Coffee className="h-4 w-4" /> Buy me a coffee</a>}
      </div>
    </div>
  );
}

const COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#22c55e', '#14b8a6', '#0ea5e9'];

function Section({ title, icon: Icon, children, id, desc }) {
  return (
    <section id={id} className="card scroll-mt-4 p-5 sm:p-6">
      <h2 className={`flex items-center gap-2 font-semibold ${desc ? 'mb-1' : 'mb-4'}`}><Icon className="h-5 w-5 text-accent" /> {title}</h2>
      {desc && <p className="mb-4 text-sm text-muted">{desc}</p>}
      {children}
    </section>
  );
}

function useForm(initial) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [busy, setBusy] = useState(false);
  const run = async (fn, okText = 'Gespeichert ✓') => {
    setBusy(true); setMsg({ error: '', ok: '' });
    try { const r = await fn(); setMsg({ error: '', ok: typeof r === 'string' ? r : okText }); } catch (e) { setMsg({ error: e.message, ok: '' }); } finally { setBusy(false); }
  };
  return { v, setV, msg, busy, run };
}

function Profile() {
  const { user, setUser } = useAuth();
  const f = useForm({ name: user.name, color: user.color });
  return (
    <Section title="Profil" icon={Palette}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); f.run(async () => { const r = await patch('/api/me', f.v); setUser(r.user); }); }}>
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <PhotoPicker person={{ ...user, name: f.v.name, color: f.v.color }} size="h-16 w-16 text-lg" onChange={(photo) => setUser({ ...user, photo })} />
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => <button type="button" key={c} onClick={() => f.setV({ ...f.v, color: c })} className={`h-8 w-8 rounded-full transition ${f.v.color === c ? 'ring-2 ring-offset-2 ring-accent ring-offset-surface' : ''}`} style={{ background: c }} aria-label={c} />)}
          </div>
        </div>
        <Field label="Name"><input className="input" value={f.v.name} onChange={(e) => f.setV({ ...f.v, name: e.target.value })} /></Field>
        <Alert>{f.msg.error}</Alert><Alert tone="success">{f.msg.ok}</Alert>
        <button className="btn-primary" disabled={f.busy}>Speichern</button>
      </form>
    </Section>
  );
}

function Appearance() {
  const { mode, setMode } = useTheme();
  const opts = [['system', 'Wie Gerät', Monitor], ['light', 'Hell', Sun], ['dark', 'Dunkel', Moon]];
  return (
    <Section title="Darstellung" icon={SunMoon} desc="Gilt für dieses Gerät.">
      <div className="grid grid-cols-3 gap-2">
        {opts.map(([k, l, I]) => (
          <button key={k} type="button" onClick={() => setMode(k)} className={`flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-sm font-medium transition ${mode === k ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-ink'}`}>
            <I className="h-5 w-5" />{l}
          </button>
        ))}
      </div>
    </Section>
  );
}

/** Navigation (Reihenfolge, ein-/ausblenden, Listen verknüpfen) und Listen-Kacheln fürs Dashboard */
function NavSettings() {
  const ui = useUiPrefs();
  const items = orderedNav(MAIN, ui.lists, ui.prefs);
  const store = (next) => ui.save({ nav: next.map(({ key, hidden }) => ({ key, hidden: !!hidden })) });
  const move = (i, d) => { const n = [...items]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; store(n); };
  const linked = new Set(items.filter((x) => x.list).map((x) => x.list.id));
  let shown = 0;
  return (
    <Section title="Navigation & Dashboard" icon={Navigation} desc={`Reihenfolge und Sichtbarkeit nur für dich. Die ersten ${BOTTOM_COUNT} sichtbaren Einträge stehen am Handy unten in der Leiste, der Rest unter „Mehr“.`}>
      <div className="rows rounded-2xl border border-line">
        {items.map((n, i) => {
          const Icon = n.list ? (p) => <ItemIcon value={n.list.emoji} fallback="cart" {...p} /> : n.icon;
          const bottom = !n.hidden && shown++ < BOTTOM_COUNT;
          return (
            <div key={n.key} className={`flex items-center gap-2 px-3 py-2 ${n.hidden ? 'opacity-50' : ''}`}>
              <Icon className="h-[18px] w-[18px] shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{n.list ? n.list.name : n.label}
                {n.list && <span className="ml-1.5 text-xs font-normal text-muted">Liste</span>}
                {bottom && <span className="chip ml-1.5 bg-sunken text-[10px] text-muted">Handy-Leiste</span>}
              </span>
              <button type="button" className="rounded-full p-1.5 text-muted hover:bg-sunken hover:text-ink disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Nach oben"><ArrowUp className="h-4 w-4" /></button>
              <button type="button" className="rounded-full p-1.5 text-muted hover:bg-sunken hover:text-ink disabled:opacity-30" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Nach unten"><ArrowDown className="h-4 w-4" /></button>
              {n.list
                ? <button type="button" className="rounded-full p-1.5 text-muted hover:bg-sunken hover:text-danger" onClick={() => store(items.filter((x) => x.key !== n.key))} title="Verknüpfung entfernen"><X className="h-4 w-4" /></button>
                : <button type="button" className="rounded-full p-1.5 text-muted hover:bg-sunken hover:text-ink" onClick={() => store(items.map((x) => (x.key === n.key ? { ...x, hidden: !x.hidden } : x)))} title={n.hidden ? 'Einblenden' : 'Ausblenden'}>{n.hidden ? <EyeClosed className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>}
            </div>
          );
        })}
      </div>
      {ui.lists.some((l) => !linked.has(l.id)) && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs text-muted">Einkaufsliste in der Navigation verknüpfen</p>
          <div className="flex flex-wrap gap-1.5">
            {ui.lists.filter((l) => !linked.has(l.id)).map((l) => (
              <button key={l.id} type="button" className="pill" onClick={() => { const n = [...items]; const at = n.findIndex((x) => x.key === '/einkauf'); n.splice(at < 0 ? n.length : at + 1, 0, { key: `list:${l.id}`, hidden: false }); store(n); }}>
                <Plus className="h-3 w-3" /><ItemIcon value={l.emoji} fallback="cart" className="h-3.5 w-3.5" />{l.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {ui.lists.length > 0 && (
        <div className="mt-4">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs text-muted"><LayoutGrid className="h-3.5 w-3.5" /> Listen als Kachel auf dem Dashboard</p>
          <div className="flex flex-wrap gap-1.5">
            {ui.lists.map((l) => {
              const on = hasTile(ui.prefs, l.id);
              return (
                <button key={l.id} type="button" className={`pill ${on ? 'pill-on' : ''}`} onClick={() => ui.save({ tiles: toggleTile(ui.prefs, l.id, !on) })}>
                  {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}<ItemIcon value={l.emoji} fallback="cart" className="h-3.5 w-3.5" />{l.name}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {(ui.prefs.nav || []).length > 0 && <button type="button" className="mt-4 text-xs text-muted underline hover:text-ink" onClick={() => ui.save({ nav: [] })}>Navigation zurücksetzen</button>}
    </Section>
  );
}

function Privacy() {
  return (
    <Section title="Datenschutz" icon={Lock}>
      <ul className="space-y-2.5 text-sm text-muted [&>li]:flex [&>li]:gap-2.5 [&_svg]:mt-0.5 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 [&_svg]:text-accent">
        <li><KeyRound /><span>Alle Inhalte (Namen, E-Mails, Aufgaben, Einkauf, Termine, Rezepte, Beträge, Zugangsdaten) liegen <b>verschlüsselt</b> in der Datenbank (AES-256-GCM).</span></li>
        <li><EyeOff /><span>IP-Adressen und E-Mails in Anmelde-Protokollen werden nur als nicht umkehrbare Prüfsumme gespeichert; einzelne Aufrufe werden nicht protokolliert.</span></li>
        <li><Bot /><span>An die KI gehen keine echten Namen oder E-Mail-Adressen – Personen heißen dort „Person A“, „Person B“ …</span></li>
        <li><BellRing /><span>Push-Nachrichten sind auf dem Weg zum Handy Ende-zu-Ende-verschlüsselt.</span></li>
      </ul>
    </Section>
  );
}

function Security() {
  const pw = useForm({ current: '', next: '', next2: '' });
  const [totp, setTotp] = useState(null);
  const [code, setCode] = useState('');
  const t = useForm(null);
  const [on, setOn] = useState(null);
  const [off, setOff] = useState(null);
  const [recovery, setRecovery] = useState(null); // { total, left }
  const [bk, setBk] = useState(null); // Fenster Backup-Codes: { password } oder { codes }
  const loadTotp = () => get('/api/me/totp').then((r) => { setOn(r.enabled); setRecovery(r.recovery); }).catch(() => {});
  useEffect(() => { loadTotp(); }, []);
  const [sessions, setSessions] = useState([]);
  const loadSessions = () => get('/api/me/sessions').then(setSessions).catch(() => {});
  useEffect(() => { loadSessions(); }, []);

  return (
    <Section title="Sicherheit" icon={ShieldCheck}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); pw.run(async () => { if (pw.v.next !== pw.v.next2) throw new Error('Die neuen Passwörter stimmen nicht überein'); await post('/api/me/password', { current: pw.v.current, next: pw.v.next }); pw.setV({ current: '', next: '', next2: '' }); loadSessions(); return 'Passwort geändert ✓ Andere Geräte wurden abgemeldet.'; }); }}>
        <h3 className="text-sm font-semibold">Passwort ändern</h3>
        <input className="input" type="password" placeholder="Aktuelles Passwort" autoComplete="current-password" value={pw.v.current} onChange={(e) => pw.setV({ ...pw.v, current: e.target.value })} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input className="input" type="password" placeholder="Neues Passwort (min. 10 Zeichen)" autoComplete="new-password" value={pw.v.next} onChange={(e) => pw.setV({ ...pw.v, next: e.target.value })} />
          <input className="input" type="password" placeholder="Neues Passwort wiederholen" autoComplete="new-password" value={pw.v.next2} onChange={(e) => pw.setV({ ...pw.v, next2: e.target.value })} />
        </div>
        <Alert>{pw.msg.error}</Alert><Alert tone="success">{pw.msg.ok}</Alert>
        <button className="btn-ghost" disabled={pw.busy || !pw.v.current || !pw.v.next}><KeyRound className="h-4 w-4" /> Passwort ändern</button>
      </form>

      <div className="my-6 h-px bg-sunken" />
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">Zwei-Faktor-Anmeldung (2FA)
        {on !== null && <span className={`chip ${on ? 'bg-success/15 text-success' : 'bg-sunken text-muted'}`}>{on ? 'aktiv' : 'aus'}</span>}
      </h3>
      <p className="mb-3 text-sm text-muted">{on
        ? 'Bei der Anmeldung brauchst du zusätzlich den Code aus deiner Authenticator-App. Neues Handy? Einfach neu einrichten, der alte Code gilt erst nach der Bestätigung nicht mehr.'
        : 'Freiwillig, aber empfohlen: Mit einer Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator, 2FAS) brauchst du bei der Anmeldung zusätzlich einen Code.'}</p>
      <div className="flex flex-wrap gap-2">
        <button className={on ? 'btn-ghost' : 'btn-primary'} onClick={() => t.run(async () => { setCode(''); setTotp(await post('/api/me/totp/begin')); }, '')}><ShieldCheck className="h-4 w-4" /> {on ? 'Neu einrichten' : '2FA einrichten'}</button>
        {on && <button className="btn-ghost text-danger" onClick={() => setOff('')}>Ausschalten</button>}
      </div>
      <Alert tone="success">{!totp && off === null && !bk && t.msg.ok}</Alert>
      {on && recovery && (
        <div className="mt-5">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">Backup-Codes
            <span className={`chip ${recovery.left > 2 ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'}`}>{recovery.total ? `${recovery.left} von ${recovery.total} übrig` : 'fehlen noch'}</span>
          </h3>
          <p className="mb-3 text-sm text-muted">Handy verloren? Mit einem Backup-Code meldest du dich ohne Authenticator-App an. Jeder Code funktioniert einmal.</p>
          <button className={recovery.left ? 'btn-ghost' : 'btn-primary'} onClick={() => t.run(async () => { setBk({ password: '' }); }, '')}><KeyRound className="h-4 w-4" /> {recovery.total ? 'Neue Codes erstellen' : 'Backup-Codes erstellen'}</button>
        </div>
      )}
      <Modal open={!!bk} onClose={() => setBk(null)} title="Backup-Codes">
        {bk?.codes ? (
          <div className="space-y-4">
            <p className="text-sm text-muted">Die Codes siehst du <b>nur jetzt</b>. Bewahre sie getrennt vom Handy auf, zum Beispiel ausgedruckt oder im Passwort-Manager.</p>
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-sunken p-4 text-center font-mono text-sm">{bk.codes.map((c) => <span key={c}>{c}</span>)}</div>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={bk.codes.join('\n')} label="Alle kopieren" />
              <button type="button" className="btn-primary flex-1" onClick={() => setBk(null)}>Ich habe sie gesichert</button>
            </div>
          </div>
        ) : bk && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); t.run(async () => { const r = await post('/api/me/recovery-codes', { password: bk.password }); setBk({ codes: r.codes }); loadTotp(); return 'Backup-Codes erstellt ✓'; }); }}>
            <p className="text-sm text-muted">{recovery?.total ? 'Deine bisherigen Backup-Codes werden dabei ungültig. ' : ''}Zur Bestätigung dein aktuelles Passwort:</p>
            <input className="input" type="password" autoComplete="current-password" autoFocus value={bk.password} onChange={(e) => setBk({ password: e.target.value })} />
            <Alert>{t.msg.error}</Alert>
            <button className="btn-primary w-full" disabled={t.busy || !bk.password}>Codes erstellen</button>
          </form>
        )}
      </Modal>
      <Modal open={off !== null} onClose={() => setOff(null)} title="2FA ausschalten">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); t.run(async () => { await post('/api/me/totp/disable', { password: off }); setOff(null); loadTotp(); return '2FA ausgeschaltet'; }); }}>
          <p className="text-sm text-muted">Danach reicht zum Anmelden wieder das Passwort. Zur Bestätigung dein aktuelles Passwort:</p>
          <input className="input" type="password" autoComplete="current-password" autoFocus value={off || ''} onChange={(e) => setOff(e.target.value)} />
          <Alert>{t.msg.error}</Alert>
          <button className="btn-danger w-full" disabled={t.busy || !off}>Ausschalten</button>
        </form>
      </Modal>
      <Modal open={!!totp} onClose={() => setTotp(null)} title={on ? 'Authenticator neu einrichten' : '2FA einrichten'}>
        {totp && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); t.run(async () => { await post('/api/me/totp/confirm', { code }); setTotp(null); loadTotp(); return on ? '2FA neu eingerichtet ✓' : '2FA ist jetzt aktiv ✓'; }); }}>
            <TotpEnroll totp={totp} code={code} setCode={setCode} />
            <Alert>{t.msg.error}</Alert>
            <button className="btn-primary w-full" disabled={t.busy || code.length !== 6}>Bestätigen</button>
          </form>
        )}
      </Modal>

      <div className="my-6 h-px bg-sunken" />
      <h3 className="mb-3 text-sm font-semibold">Angemeldete Geräte</h3>
      <div className="space-y-2">
        {sessions.map((s) => (
          <div key={s.id} className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">
            <Monitor className="h-5 w-5 shrink-0 text-muted" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{deviceName(s.userAgent)} {s.current && <span className="chip ml-1 bg-success/15 text-success">dieses Gerät</span>}</div>
              <div className="text-xs text-muted">{s.ip} · zuletzt {new Date(s.lastSeen).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</div>
            </div>
            {!s.current && <button className="rounded-full p-2 hover:bg-sunken" title="Abmelden" onClick={async () => { await del(`/api/me/sessions/${s.id}`); loadSessions(); }}><X className="h-4 w-4" /></button>}
          </div>
        ))}
      </div>
    </Section>
  );
}

function deviceName(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return `${os}${br ? ` · ${br}` : ''}`;
}

function AdminSettings({ part }) {
  const { refresh } = useAuth();
  const [s, setS] = useState(null);
  const hh = useForm({ name: '' });
  const smtp = useForm({ host: '', port: 587, user: '', pass: '', from: '' });
  const ai = useForm({ provider: 'none', model: '', apiKey: '', baseUrl: '' });

  useEffect(() => {
    get('/api/settings').then((d) => {
      setS(d);
      hh.setV({ name: d.household?.name || '' });
      if (d.smtp) smtp.setV({ ...d.smtp, pass: '' });
      if (d.ai) ai.setV({ provider: d.ai.provider, model: d.ai.model || '', apiKey: '', baseUrl: d.ai.baseUrl || '' });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return <Spinner />;
  const prov = s.aiProviders.find((p) => p.id === ai.v.provider);
  const aiForm = (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); ai.run(() => put('/api/settings/ai', ai.v)); }}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[{ id: 'none', name: 'Aus' }, ...s.aiProviders].map((p) => (
              <button type="button" key={p.id} onClick={() => ai.setV({ provider: p.id, model: p.defaultModel || '', apiKey: '', baseUrl: '' })} className={`rounded-2xl border p-3 text-left text-xs font-medium transition ${ai.v.provider === p.id ? 'border-accent bg-accent-soft' : 'border-line'}`}>{p.name}</button>
            ))}
          </div>
          {prov?.needsKey && <Field label="API-Schlüssel" hint={s.ai?.hasKey && s.ai.provider === prov.id ? 'Leer lassen, um den gespeicherten zu behalten' : ''}><input className="input font-mono" type="password" autoComplete="off" value={ai.v.apiKey} onChange={(e) => ai.setV({ ...ai.v, apiKey: e.target.value })} /></Field>}
          {prov?.needsUrl && <Field label="Adresse des KI-Servers"><input className="input" placeholder={prov.defaultUrl || 'http://…'} value={ai.v.baseUrl} onChange={(e) => ai.setV({ ...ai.v, baseUrl: e.target.value })} /></Field>}
          {prov && <Field label="Modell"><input className="input" value={ai.v.model} onChange={(e) => ai.setV({ ...ai.v, model: e.target.value })} /></Field>}
          <Alert>{ai.msg.error}</Alert><Alert tone="success">{ai.msg.ok}</Alert>
          <button className="btn-primary" disabled={ai.busy}>Speichern</button>
        </form>
  );

  if (part === 'ai') return (
      <Section title="KI" icon={AiIcon} desc="Welcher KI-Dienst für Assistent, Vorschläge und Rezept-Import genutzt wird.">
        {aiForm}
      </Section>
  );
  return (
    <>
      <Section title="Haushalt" icon={HomeIcon}>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); hh.run(async () => { await put('/api/settings/household', hh.v); await refresh(); }); }}>
          <input className="input" value={hh.v.name} onChange={(e) => hh.setV({ name: e.target.value })} />
          <button className="btn-primary" disabled={hh.busy}>Speichern</button>
        </form>
        <div className="mt-3"><Alert>{hh.msg.error}</Alert><Alert tone="success">{hh.msg.ok}</Alert></div>
        <Link to="/mitglieder" className="mt-4 flex items-center gap-3 rounded-2xl bg-surface-2 p-3 text-sm font-medium hover:bg-surface-2"><Users className="h-5 w-5 text-accent" /> Mitglieder & Einladungen <ChevronRight className="ml-auto h-4 w-4" /></Link>
      </Section>

      <Section title="E-Mail-Versand" icon={Mail} desc="Für Einladungen per Mail. Ohne Mail-Versand bekommst du einen Link zum Teilen.">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); smtp.run(() => put('/api/settings/smtp', { ...smtp.v, port: Number(smtp.v.port) })); }}>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2"><Field label="SMTP-Server"><input className="input" placeholder="smtp.gmail.com" value={smtp.v.host} onChange={(e) => smtp.setV({ ...smtp.v, host: e.target.value })} /></Field></div>
            <Field label="Port"><input className="input" value={smtp.v.port} onChange={(e) => smtp.setV({ ...smtp.v, port: e.target.value })} /></Field>
          </div>
          <Field label="Benutzer"><input className="input" value={smtp.v.user} onChange={(e) => smtp.setV({ ...smtp.v, user: e.target.value })} /></Field>
          <Field label="Passwort" hint={s.smtp?.hasPass ? 'Leer lassen, um das gespeicherte zu behalten' : 'Bei Gmail: App-Passwort'}><input className="input" type="password" autoComplete="off" value={smtp.v.pass} onChange={(e) => smtp.setV({ ...smtp.v, pass: e.target.value })} /></Field>
          <Field label="Absender"><input className="input" placeholder="casa.do <name@gmail.com>" value={smtp.v.from} onChange={(e) => smtp.setV({ ...smtp.v, from: e.target.value })} /></Field>
          <Alert>{smtp.msg.error}</Alert><Alert tone="success">{smtp.msg.ok}</Alert>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={smtp.busy || !smtp.v.host}>Speichern</button>
            <button type="button" className="btn-ghost" disabled={smtp.busy} onClick={() => smtp.run(async () => { const r = await post('/api/settings/smtp/test'); return `Testmail an ${r.to} verschickt ✓`; })}>Testmail senden</button>
          </div>
        </form>
      </Section>

    </>
  );
}

const TABS = [
  { id: 'profil', label: 'Profil', icon: UserRound },
  { id: 'sicherheit', label: 'Sicherheit', icon: ShieldCheck },
  { id: 'haushalt', label: 'Haushalt', icon: HomeIcon, admin: true },
  { id: 'verbindungen', label: 'KI & Verbindungen', icon: Plug },
  { id: 'system', label: 'System', icon: Server, admin: true },
  { id: 'info', label: 'Über casa.do', icon: Info },
];
// alte Sprungmarken (z. B. nach der Google-Anmeldung) auf den passenden Bereich lenken
const ALIAS = { integrationen: 'verbindungen' };
const fromHash = () => { const h = decodeURIComponent(window.location.hash.slice(1)); return ALIAS[h] || h; };

export default function Settings() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const admin = user.role === 'admin';
  const tabs = TABS.filter((t) => !t.admin || admin);
  const [tab, setTabState] = useState(() => (tabs.some((t) => t.id === fromHash()) ? fromHash() : 'profil'));
  useEffect(() => {
    const on = () => { const h = fromHash(); if (tabs.some((t) => t.id === h)) setTabState(h); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [admin]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTab = (t) => { setTabState(t); window.history.replaceState(null, '', `#${t}`); };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Einstellungen" />
      <div className="lg:flex lg:items-start lg:gap-6">
        {/* Bereiche: am Handy waagerecht wischbar, am Desktop links als Liste */}
        <nav className="no-scrollbar -mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0 lg:sticky lg:top-0 lg:mb-0 lg:w-56 lg:shrink-0 lg:flex-col lg:overflow-visible">
          {tabs.map(({ id, label, icon: I }) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition lg:py-2.5 ${tab === id ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`}>
              <I className="h-4 w-4" />{label}
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-4">
          {tab === 'profil' && <>
            <Profile />
            <Appearance />
            <NavSettings />
            <Section title="Benachrichtigungen" icon={Bell}><NotificationSettings /></Section>
            <Section title="Android-App" icon={Smartphone}><AndroidApp /></Section>
            <button className="btn-danger w-full" onClick={async () => { await logout(); nav('/login'); }}><LogOut className="h-4 w-4" /> Abmelden</button>
          </>}
          {tab === 'sicherheit' && <>
            <Security />
            <Privacy />
          </>}
          {tab === 'haushalt' && admin && <AdminSettings part="household" />}
          {tab === 'verbindungen' && <>
            {admin && <AdminSettings part="ai" />}
            <Section title="Integrationen" icon={Plug} id="integrationen" desc="Kalender und andere Dienste mit casa.do verbinden."><IntegrationSettings /></Section>
            <Section title="Alexa" icon={Mic}><AlexaSettings admin={admin} /></Section>
            <Section title="Zugangsschlüssel für KI & Apps (MCP)" icon={KeyRound}><TokenSettings /></Section>
          </>}
          {tab === 'system' && admin && <Section title="System, Updates & Sicherungen" icon={Server}><SystemSettings /></Section>}
          {tab === 'info' && <Section title="Über casa.do" icon={Info}><About /></Section>}
        </div>
      </div>
    </div>
  );
}
