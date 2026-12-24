import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field, Spinner } from '../components/ui.jsx';
import { post, safeRedirect } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';

export default function Login() {
  const { user, needsSetup, loading, household, domain, refresh } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [step, setStep] = useState('password');
  const [email, setEmail] = useState(localStorage.getItem('lastEmail') || '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false); // Backup-Code statt Authenticator-App
  const [remember, setRemember] = useState(true);
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const codeRef = useRef(null);

  const target = safeRedirect(params.get('rd'), domain?.base);

  const go = () => {
    if (target && /^https?:/.test(target)) window.location.href = target;
    else nav(target || '/', { replace: true });
  };

  useEffect(() => { if (step === 'totp') codeRef.current?.focus(); }, [step, recovery]);
  const alreadyIn = !loading && user && step === 'password';
  useEffect(() => { if (alreadyIn) go(); }, [alreadyIn]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loading && needsSetup) return <Navigate to="/setup" replace />;
  if (alreadyIn) return null;

  async function submitPassword(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await post('/api/auth/login', { email, password });
      localStorage.setItem('lastEmail', email);
      if (r.next !== 'totp') { await refresh(); return; } // ohne 2FA: angemeldet, Weiterleitung übernimmt alreadyIn
      setChallenge(r.challenge);
      setPassword('');
      setCode('');
      setRecovery(false);
      setStep('totp');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(c = code) {
    setBusy(true); setError('');
    try {
      await post('/api/auth/totp', { challenge, code: c, remember });
      await refresh();
      go();
    } catch (err) {
      setError(err.message);
      setCode('');
      if (err.data?.restart) setStep('password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title={household?.name || 'Anmelden'} subtitle={step === 'password' ? 'Melde dich an, um fortzufahren' : recovery ? 'Gib einen deiner Backup-Codes ein' : 'Bestätige mit deiner Authenticator-App'}>
      {step === 'password' ? (
        <form onSubmit={submitPassword} className="space-y-4">
          <Field label="E-Mail">
            <input className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus={!email} />
          </Field>
          <Field label="Passwort">
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={!!email} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            30 Tage angemeldet bleiben
          </label>
          <Alert>{error}</Alert>
          <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <KeyRound className="h-4 w-4" />} Weiter</button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); submitCode(); }} className="space-y-4">
          <div className="flex justify-center"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent"><ShieldCheck className="h-7 w-7" /></span></div>
          {recovery ? <input
            ref={codeRef}
            className="input text-center font-mono text-xl tracking-widest"
            aria-label="Backup-Code"
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            maxLength={20}
            value={code}
            placeholder="xxxxx-xxxxx"
            onChange={(e) => setCode(e.target.value)}
          /> : <input
            ref={codeRef}
            className="input text-center font-mono text-3xl tracking-[.5em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            placeholder="••••••"
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              if (v.length === 6 && !busy) submitCode(v);
            }}
          />}
          {recovery && <p className="text-center text-sm text-muted">Jeder Backup-Code funktioniert nur einmal.</p>}
          <Alert>{error}</Alert>
          <button className="btn-primary w-full" disabled={busy || (recovery ? code.replace(/[^a-z0-9]/gi, '').length !== 10 : code.length !== 6)}>{busy ? <Spinner /> : <ShieldCheck className="h-4 w-4" />} Anmelden</button>
          <button type="button" className="w-full text-center text-sm text-muted underline hover:text-ink" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>{recovery ? 'Code aus der Authenticator-App eingeben' : 'Backup-Code verwenden'}</button>
          <button type="button" className="btn-ghost w-full" onClick={() => { setStep('password'); setError(''); }}><ArrowLeft className="h-4 w-4" /> Zurück</button>
        </form>
      )}
    </AuthShell>
  );
}
