import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Home, KeyRound, Mail, Server, ShieldCheck, Sparkles, Trash2, Plus } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field, Spinner, Toggle } from '../components/ui.jsx';
import { post, iconUrl } from '../lib/api.js';
import CatalogPicker from '../components/CatalogPicker.jsx';
import { useAuth } from '../lib/auth.jsx';

const STEPS = [
  { id: 'code', title: 'Willkommen', icon: KeyRound },
  { id: 'household', title: 'Haushalt', icon: Home },
  { id: 'admin', title: 'Dein Konto', icon: ShieldCheck },
  { id: 'mail', title: 'E-Mail', icon: Mail },
  { id: 'ai', title: 'KI', icon: Sparkles },
  { id: 'systems', title: 'Systeme', icon: Server },
];

const AI_OPTIONS = [
  { id: 'none', name: 'Später einrichten' },
  { id: 'anthropic', name: 'Claude (Anthropic)', key: true, model: 'claude-opus-5-5' },
  { id: 'openai', name: 'ChatGPT (OpenAI)', key: true },
  { id: 'google', name: 'Gemini (Google)', key: true },
  { id: 'mistral', name: 'Mistral', key: true },
  { id: 'ollama', name: 'Ollama (lokal)', url: 'http://<ip>:11434', model: 'llama3.1' },
  { id: 'openai-compatible', name: 'Lokal / OpenAI-kompatibel', url: 'http://…/v1' },
];



export default function Setup() {
  const { needsSetup, loading, refresh } = useAuth();
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');

  const [token, setToken] = useState('');
  const [household, setHousehold] = useState({ name: '' });
  const [domain, setDomain] = useState({ base: window.location.hostname.split('.').slice(-2).join('.'), portal: window.location.hostname.split('.')[0] || 'portal' });
  const [admin, setAdmin] = useState({ name: '', email: '', password: '', password2: '' });
  const [useSmtp, setUseSmtp] = useState(false);
  const [smtp, setSmtp] = useState({ host: 'smtp.gmail.com', port: 587, user: '', pass: '', from: '' });
  const [ai, setAi] = useState({ provider: 'none', model: '', apiKey: '', baseUrl: '' });
  const [systems, setSystems] = useState([]);
  const [picking, setPicking] = useState(false);

  useEffect(() => { setError(''); setInfo(''); }, [step]);

  if (loading) return null;
  if (!needsSetup) return <Navigate to="/" replace />;

  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const back = () => setStep((s) => Math.max(s - 1, 0));

  async function run(fn) {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  const stepOk = {
    code: token.trim().length > 0,
    household: household.name.trim() && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain.base) && domain.portal,
    admin: admin.name && /\S+@\S+\.\S+/.test(admin.email) && admin.password.length >= 10 && admin.password === admin.password2,
    mail: !useSmtp || (smtp.host && smtp.from),
    ai: true,
    systems: true,
  };

  async function onNext() {
    const id = STEPS[step].id;
    if (id === 'code') return run(async () => { await post('/api/setup/start', { token }); next(); });
    if (id === 'systems') return finish(); // 2FA richtet jeder später selbst in den Einstellungen ein
    return next();
  }

  async function finish() {
    await run(async () => {
      await post('/api/setup/complete', {
        token,
        household,
        domain,
        admin: { name: admin.name, email: admin.email, password: admin.password },
        smtp: useSmtp ? { ...smtp, port: Number(smtp.port) } : null,
        ai: ai.provider === 'none' ? null : ai,
        systems: systems.filter((s) => s.enabled).map(({ enabled, ...s }) => s),
      });
      await refresh();
      nav('/', { replace: true });
    });
  }

  const S = STEPS[step];
  const selectedAi = AI_OPTIONS.find((o) => o.id === ai.provider);

  return (
    <AuthShell title="Einrichtung" subtitle={`Schritt ${step + 1} von ${STEPS.length}: ${S.title}`} wide>
      <div className="mb-6 flex gap-1.5">
        {STEPS.map((s, i) => <div key={s.id} className={`h-1.5 flex-1 rounded-full transition ${i <= step ? 'bg-accent' : 'bg-sunken'}`} />)}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (stepOk[S.id] && !busy) onNext(); }} className="space-y-4">
        {S.id === 'code' && (
          <>
            <p className="text-sm text-muted">Willkommen! Zum Schutz vor Fremden braucht die Einrichtung einen einmaligen Code. Er steht auf dem Server in <code className="rounded bg-sunken px-1">/etc/homeapp/setup-token</code>.</p>
            <Field label="Einrichtungs-Code"><input className="input font-mono" value={token} onChange={(e) => setToken(e.target.value)} autoFocus /></Field>
          </>
        )}

        {S.id === 'household' && (
          <>
            <Field label="Name des Haushalts" hint="z. B. „Familie Müller“ oder „WG Lindenstraße“"><input className="input" value={household.name} onChange={(e) => setHousehold({ name: e.target.value })} autoFocus /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Domain"><input className="input" value={domain.base} onChange={(e) => setDomain({ ...domain, base: e.target.value.trim().toLowerCase() })} /></Field>
              <Field label="Adresse der App"><input className="input" value={domain.portal} onChange={(e) => setDomain({ ...domain, portal: e.target.value.trim().toLowerCase() })} /></Field>
            </div>
            <Alert tone="info">Die App ist dann unter <b>https://{domain.portal}.{domain.base}</b> erreichbar, deine Systeme unter <b>https://&lt;name&gt;.{domain.base}</b>.</Alert>
          </>
        )}

        {S.id === 'admin' && (
          <>
            <Field label="Dein Name"><input className="input" value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} autoFocus /></Field>
            <Field label="E-Mail (dein Benutzername)"><input className="input" type="email" autoComplete="username" value={admin.email} onChange={(e) => setAdmin({ ...admin, email: e.target.value })} /></Field>
            <Field label="Passwort" hint="Mindestens 10 Zeichen"><input className="input" type="password" autoComplete="new-password" value={admin.password} onChange={(e) => setAdmin({ ...admin, password: e.target.value })} /></Field>
            <Field label="Passwort wiederholen"><input className="input" type="password" autoComplete="new-password" value={admin.password2} onChange={(e) => setAdmin({ ...admin, password2: e.target.value })} /></Field>
            {admin.password2 && admin.password !== admin.password2 && <Alert>Die Passwörter stimmen nicht überein.</Alert>}
          </>
        )}

        {S.id === 'mail' && (
          <>
            <Toggle checked={useSmtp} onChange={setUseSmtp} label="Einladungen per E-Mail verschicken" hint="Ohne Mail-Versand bekommst du stattdessen einen Link zum Teilen, z. B. per WhatsApp." />
            {useSmtp && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2"><Field label="SMTP-Server"><input className="input" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} /></Field></div>
                  <Field label="Port"><input className="input" inputMode="numeric" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value })} /></Field>
                </div>
                <Field label="Benutzer"><input className="input" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value, from: smtp.from || e.target.value })} /></Field>
                <Field label="Passwort" hint="Bei Gmail: ein App-Passwort (myaccount.google.com/apppasswords)"><input className="input" type="password" autoComplete="off" value={smtp.pass} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} /></Field>
                <Field label="Absender"><input className="input" value={smtp.from} placeholder="casa.do <name@gmail.com>" onChange={(e) => setSmtp({ ...smtp, from: e.target.value })} /></Field>
                <button type="button" className="btn-ghost w-full" disabled={busy || !smtp.host || !admin.email} onClick={() => run(async () => { await post('/api/setup/smtp-test', { token, smtp: { ...smtp, port: Number(smtp.port) }, to: admin.email }); setInfo(`Testmail an ${admin.email} verschickt ✓`); })}>
                  <Mail className="h-4 w-4" /> Testmail an mich senden
                </button>
                <Alert tone="success">{info}</Alert>
              </div>
            )}
          </>
        )}

        {S.id === 'ai' && (
          <>
            <p className="text-sm text-muted">Die KI hilft bei Rezept-Import, Aufgaben, Einkaufslisten und mehr. Du kannst das jederzeit in den Einstellungen ändern.</p>
            <div className="grid grid-cols-2 gap-2">
              {AI_OPTIONS.map((o) => (
                <button type="button" key={o.id} onClick={() => setAi({ provider: o.id, model: o.model || '', apiKey: '', baseUrl: o.url && !o.url.includes('<') && !o.url.includes('…') ? o.url : '' })} className={`rounded-2xl border p-3 text-left text-sm font-medium transition ${ai.provider === o.id ? 'border-accent bg-accent-soft' : 'border-line hover:bg-sunken'}`}>
                  {o.name}
                </button>
              ))}
            </div>
            {selectedAi?.key && <Field label="API-Schlüssel"><input className="input font-mono" type="password" autoComplete="off" value={ai.apiKey} onChange={(e) => setAi({ ...ai, apiKey: e.target.value })} /></Field>}
            {selectedAi?.url && <Field label="Adresse des KI-Servers"><input className="input" placeholder={selectedAi.url} value={ai.baseUrl} onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })} /></Field>}
            {ai.provider !== 'none' && <Field label="Modell" hint="Leer lassen für die Standardeinstellung"><input className="input" value={ai.model} onChange={(e) => setAi({ ...ai, model: e.target.value })} /></Field>}
          </>
        )}

        {S.id === 'systems' && (
          <>
            <p className="text-sm text-muted">Welche Dienste aus deinem Heimnetz sollen über die App erreichbar sein? Sie erscheinen als Kacheln und sind durch deinen Login geschützt. Du kannst das auch überspringen und später ergänzen.</p>
            {picking ? (
              <div className="rounded-2xl border border-line p-3"><CatalogPicker baseDomain={domain.base} onPick={(sys) => { setSystems([...systems, { ...sys, enabled: true }]); setPicking(false); }} /></div>
            ) : (
              <button type="button" className="btn-add w-full" onClick={() => setPicking(true)}><Plus className="h-4 w-4" /> System hinzufügen</button>
            )}
            <div className="space-y-2">
              {systems.map((s, i) => (
                <div key={i} className={`flex items-center gap-3 rounded-2xl border p-3 ${s.enabled ? 'border-line' : 'opacity-50 border-dashed border-line'}`}>
                  <img src={iconUrl(s.icon)} alt="" className="h-9 w-9" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{s.name}</div>
                    <div className="truncate text-xs text-muted">{s.subdomain}.{domain.base} → {s.targetUrl}</div>
                  </div>
                  <select className="rounded-xl border border-line bg-transparent px-2 py-1 text-xs" value={s.access} onChange={(e) => setSystems(systems.map((x, j) => (j === i ? { ...x, access: e.target.value } : x)))}>
                    <option value="admins">Nur Admins</option>
                    <option value="members">Alle Mitglieder</option>
                    <option value="public">Ohne Login</option>
                  </select>
                  <button type="button" className="rounded-full p-2 hover:bg-sunken" onClick={() => setSystems(systems.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        <Alert>{error}</Alert>

        <div className="flex gap-3 pt-2">
          {step > 0 && <button type="button" className="btn-ghost" onClick={back} disabled={busy}><ArrowLeft className="h-4 w-4" /></button>}
          <button className="btn-primary flex-1" disabled={busy || !stepOk[S.id]}>
            {busy ? <Spinner /> : S.id === 'systems' ? <Check className="h-4 w-4" /> : null}
            {S.id === 'systems' ? 'Einrichtung abschließen' : 'Weiter'}
            {!busy && S.id !== 'systems' && <ArrowRight className="h-4 w-4" />}
          </button>
        </div>
      </form>
    </AuthShell>
  );
}
