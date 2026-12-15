import { useEffect, useState } from 'react';
import { KeyRound, Mail, MoreHorizontal, Shield, Trash2, UserPlus, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { del, get, patch, post } from '../lib/api.js';
import PhotoPicker from '../components/PhotoPicker.jsx';
import { Alert, Avatar, CopyButton, Field, Modal, PageHeader, Spinner } from '../components/ui.jsx';
import { askDelete } from '../components/Dialog.jsx';

function LinkResult({ result }) {
  if (!result) return null;
  return (
    <div className="space-y-3">
      {result.mailed ? (
        <Alert tone="success">Die E-Mail wurde verschickt.</Alert>
      ) : (
        <Alert tone="info">{result.mailError ? `Mail-Versand fehlgeschlagen (${result.mailError}). ` : ''}Teile diesen Link, z. B. per WhatsApp. Er ist 7 Tage gültig.</Alert>
      )}
      <div className="flex items-center gap-2 rounded-2xl bg-sunken p-3">
        <code className="flex-1 break-all text-xs">{result.link}</code>
        <CopyButton text={result.link} />
      </div>
      {navigator.share && <button className="btn-ghost w-full" onClick={() => navigator.share({ title: 'Einladung', url: result.link })}>Link teilen …</button>}
    </div>
  );
}

export default function Members() {
  const { user } = useAuth();
  const [users, setUsers] = useState(null);
  const [invites, setInvites] = useState([]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [form, setForm] = useState({ email: '', role: 'member' });
  const [result, setResult] = useState(null);
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [u, i] = await Promise.all([get('/api/users'), get('/api/invites')]);
    setUsers(u); setInvites(i);
  };
  useEffect(() => { load(); }, []);

  async function invite(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      setResult(await post('/api/invites', form));
      load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function act(fn) {
    setError('');
    try { await fn(); await load(); } catch (err) { setError(err.message); }
  }

  if (!users) return <Spinner className="h-6 w-6" />;

  return (
    <div>
      <PageHeader title="Mitglieder" subtitle="Wer gehört zum Haushalt?" action={<button className="btn-primary" onClick={() => { setForm({ email: '', role: 'member' }); setResult(null); setError(''); setInviteOpen(true); }}><UserPlus className="h-4 w-4" /> <span className="hidden sm:inline">Einladen</span></button>} />
      <Alert>{!inviteOpen && !menu ? error : ''}</Alert>

      <div className="space-y-2">
        {users.map((u) => (
          <div key={u.id} className={`card flex items-center gap-3 p-4 ${u.disabled ? 'opacity-50' : ''}`}>
            <PhotoPicker person={u} size="h-11 w-11" showRemove={false} onChange={(photo) => setUsers(users.map((x) => (x.id === u.id ? { ...x, photo } : x)))} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{u.name}</span>
                {u.role === 'admin' && <span className="chip bg-accent-soft text-accent"><Shield className="h-3 w-3" /> Admin</span>}
                {u.disabled && <span className="chip bg-danger/10 text-danger">gesperrt</span>}
                {u.id === user.id && <span className="chip bg-sunken text-muted">du</span>}
              </div>
              <div className="truncate text-xs text-muted">{u.email}{u.lastSeen ? ` · zuletzt ${new Date(u.lastSeen).toLocaleDateString('de-DE')}` : ''}</div>
            </div>
            {u.id !== user.id && <button className="rounded-full p-2 hover:bg-sunken" onClick={() => { setMenu(u); setResult(null); setError(''); }}><MoreHorizontal className="h-5 w-5" /></button>}
          </div>
        ))}
      </div>

      {invites.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wider text-muted">Offene Einladungen</h2>
          <div className="space-y-2">
            {invites.map((i) => (
              <div key={i.id} className="card flex items-center gap-3 p-4">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-sunken"><Mail className="h-5 w-5 text-muted" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{i.email}</div>
                  <div className="text-xs text-muted">gültig bis {new Date(i.expiresAt).toLocaleDateString('de-DE')}</div>
                </div>
                <button className="rounded-full p-2 hover:bg-sunken" title="Zurückziehen" onClick={() => act(() => del(`/api/invites/${i.id}`))}><X className="h-5 w-5" /></button>
              </div>
            ))}
          </div>
        </>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title="Mitglied einladen">
        {result ? (
          <div className="space-y-4">
            <LinkResult result={result} />
            <button className="btn-primary w-full" onClick={() => setInviteOpen(false)}>Fertig</button>
          </div>
        ) : (
          <form onSubmit={invite} className="space-y-4">
            <Field label="E-Mail"><input className="input" type="email" required autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Rolle">
              <div className="grid grid-cols-2 gap-2">
                {[['member', 'Mitglied', 'Haushalt & freigegebene Systeme'], ['admin', 'Admin', 'Darf alles verwalten']].map(([k, t, d]) => (
                  <button type="button" key={k} onClick={() => setForm({ ...form, role: k })} className={`rounded-2xl border p-3 text-left transition ${form.role === k ? 'border-accent bg-accent-soft' : 'border-line'}`}>
                    <div className="text-sm font-semibold">{t}</div><div className="text-xs text-muted">{d}</div>
                  </button>
                ))}
              </div>
            </Field>
            <Alert>{error}</Alert>
            <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <UserPlus className="h-4 w-4" />} Einladung erstellen</button>
          </form>
        )}
      </Modal>

      <Modal open={!!menu} onClose={() => setMenu(null)} title={menu?.name}>
        {menu && (result ? (
          <div className="space-y-4"><LinkResult result={result} /><button className="btn-primary w-full" onClick={() => setMenu(null)}>Fertig</button></div>
        ) : (
          <div className="space-y-2">
            <button className="btn-ghost w-full justify-start" onClick={() => act(async () => { await patch(`/api/users/${menu.id}`, { role: menu.role === 'admin' ? 'member' : 'admin' }); setMenu(null); })}>
              <Shield className="h-4 w-4" /> {menu.role === 'admin' ? 'Zum Mitglied machen' : 'Zum Admin machen'}
            </button>
            <button className="btn-ghost w-full justify-start" onClick={() => act(async () => { setResult(await post(`/api/users/${menu.id}/reset`)); })}>
              <KeyRound className="h-4 w-4" /> Passwort & 2FA zurücksetzen
            </button>
            <button className="btn-ghost w-full justify-start" onClick={() => act(async () => { await patch(`/api/users/${menu.id}`, { disabled: !menu.disabled }); setMenu(null); })}>
              <X className="h-4 w-4" /> {menu.disabled ? 'Entsperren' : 'Sperren'}
            </button>
            <button className="btn-danger w-full justify-start" onClick={async () => { if (await askDelete(`${menu.name} entfernen?`, 'Der Zugang zu casadu wird gelöscht.', 'Entfernen')) act(async () => { await del(`/api/users/${menu.id}`); setMenu(null); }); }}>
              <Trash2 className="h-4 w-4" /> Entfernen
            </button>
            <Alert>{error}</Alert>
          </div>
        ))}
      </Modal>
    </div>
  );
}
