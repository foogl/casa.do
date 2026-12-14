import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import AuthShell from '../components/AuthShell.jsx';
import { Alert, Field, FullScreenSpinner, Spinner } from '../components/ui.jsx';
import { get, post } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';

export default function Invite() {
  const { token } = useParams();
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [inv, setInv] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ name: '', password: '', password2: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get(`/api/invites/accept/${token}`).then((d) => { setInv(d); setForm((f) => ({ ...f, name: d.name || '' })); }).catch((e) => setLoadError(e.message));
  }, [token]);

  if (loadError) return <AuthShell title="Einladung"><Alert>{loadError}</Alert></AuthShell>;
  if (!inv) return <FullScreenSpinner />;

  const accountOk = form.name.trim() && form.password.length >= 10 && form.password === form.password2;

  async function finish(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await post(`/api/invites/accept/${token}`, { name: form.name, password: form.password });
      await refresh();
      nav('/', { replace: true });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <AuthShell title={inv.reset ? 'Zugang neu einrichten' : `Willkommen bei ${inv.household}`} subtitle={inv.email}>
        <form onSubmit={finish} className="space-y-4">
          <Field label="Dein Name"><input className="input" required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <input type="email" autoComplete="username" value={inv.email} readOnly hidden />
          <Field label="Passwort" hint="Mindestens 10 Zeichen"><input className="input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field label="Passwort wiederholen"><input className="input" type="password" autoComplete="new-password" value={form.password2} onChange={(e) => setForm({ ...form, password2: e.target.value })} /></Field>
          {form.password2 && form.password !== form.password2 && <Alert>Die Passwörter stimmen nicht überein.</Alert>}
          <Alert>{error}</Alert>
          <p className="text-xs text-muted">Zusätzlichen Schutz per Authenticator-App (2FA) kannst du nach der Anmeldung in den Einstellungen einrichten.</p>
          <button className="btn-primary w-full" disabled={busy || !accountOk}>{busy ? <Spinner /> : <Check className="h-4 w-4" />} Fertig</button>
        </form>
    </AuthShell>
  );
}
