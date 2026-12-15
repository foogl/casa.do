import { useEffect, useState } from 'react';
import { KeyRound, Plus, Trash2 } from 'lucide-react';
import { del, get, post } from '../lib/api.js';
import { Alert, CopyButton, Field, Modal, Spinner } from './ui.jsx';
import { askDelete } from './Dialog.jsx';

const EXPIRY = [[30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr'], [0, 'Unbegrenzt']];
const fmt = (d) => (d ? new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

/** Persönliche Zugangsschlüssel für KI-Programme (MCP) und eigene Skripte */
export default function TokenSettings() {
  const [list, setList] = useState(null);
  const [form, setForm] = useState(null);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => get('/api/tokens').then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const endpoint = `${window.location.origin}/mcp`;

  async function create(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const r = await post('/api/tokens', { name: form.name.trim(), days: form.days });
      setCreated({ ...r, name: form.name.trim() }); setForm(null); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const cli = (t) => `claude mcp add --transport http casadu ${endpoint} --header "Authorization: Bearer ${t}"`;
  const json = (t) => JSON.stringify({ mcpServers: { casadu: { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${t}` } } } }, null, 2);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Damit können KI-Programme wie Claude Desktop oder Claude Code über MCP auf Aufgaben, Einkauf, Termine, Rezepte, Essensplan und Budget zugreifen, und zwar mit deinen Rechten.
        Ein Schlüssel kann keine Admin-Einstellungen ändern, keine weiteren Schlüssel anlegen und öffnet keine anderen Dienste hinter dem Login.
      </p>
      <Alert>{error}</Alert>
      {!list ? <Spinner className="h-5 w-5 text-muted" /> : (
        <div className="card rows overflow-hidden">
          {list.length === 0 && <div className="p-4 text-sm text-muted">Noch keine Schlüssel angelegt.</div>}
          {list.map((t) => {
            const expired = t.expiresAt && new Date(t.expiresAt) < new Date();
            return (
              <div key={t.id} className="flex items-center gap-3 p-3">
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${expired ? 'bg-sunken text-muted' : 'bg-accent-soft text-accent'}`}><KeyRound className="h-4 w-4" /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{t.name} <span className="font-mono text-xs text-muted">…{t.hint}</span></div>
                  <div className="text-xs text-muted">
                    {t.lastUsed ? `zuletzt genutzt ${fmt(t.lastUsed)}` : 'noch nie genutzt'}
                    {' · '}{expired ? <span className="text-danger">abgelaufen</span> : t.expiresAt ? `gültig bis ${fmt(t.expiresAt)}` : 'unbegrenzt gültig'}
                  </div>
                </div>
                <button className="rounded-full p-2 text-muted hover:bg-danger/10 hover:text-danger" title="Widerrufen" onClick={async () => { if (await askDelete(`Schlüssel „${t.name}“ widerrufen?`, 'Programme, die ihn nutzen, verlieren sofort den Zugriff.', 'Widerrufen')) { await del(`/api/tokens/${t.id}`); load(); } }}><Trash2 className="h-4 w-4" /></button>
              </div>
            );
          })}
        </div>
      )}
      <button className="btn-add" onClick={() => { setError(''); setForm({ name: '', days: 90 }); }}><Plus className="h-4 w-4" /> Neuer Schlüssel</button>

      <Modal open={!!form} onClose={() => setForm(null)} title="Neuer Zugangsschlüssel">
        {form && (
          <form className="space-y-4" onSubmit={create}>
            <Field label="Wofür?" hint="Nur zur Wiedererkennung, z. B. das Gerät oder Programm."><input className="input" required autoFocus maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="z. B. Claude Desktop Laptop" /></Field>
            <Field label="Gültig für">
              <div className="grid grid-cols-4 gap-2">
                {EXPIRY.map(([d, l]) => <button type="button" key={d} onClick={() => setForm({ ...form, days: d })} className={`rounded-full border py-2 text-xs font-medium ${form.days === d ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted'}`}>{l}</button>)}
              </div>
            </Field>
            <Alert>{error}</Alert>
            <button className="btn-primary w-full" disabled={busy || !form.name.trim()}>{busy && <Spinner className="h-4 w-4" />} Schlüssel erzeugen</button>
          </form>
        )}
      </Modal>

      <Modal open={!!created} onClose={() => setCreated(null)} title="Schlüssel erstellt">
        {created && (
          <div className="space-y-4">
            <Alert tone="info">Der Schlüssel wird nur jetzt angezeigt. Kopiere ihn an einen sicheren Ort, später lässt er sich nicht mehr einsehen.</Alert>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 p-3"><code className="min-w-0 flex-1 break-all text-xs">{created.token}</code><CopyButton text={created.token} /></div>
            <div>
              <span className="label">Claude Code: im Terminal ausführen</span>
              <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-2 p-3"><code className="min-w-0 flex-1 break-all text-xs">{cli(created.token)}</code><CopyButton text={cli(created.token)} /></div>
            </div>
            <div>
              <span className="label">Andere MCP-Programme: Konfiguration</span>
              <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-2 p-3"><pre className="min-w-0 flex-1 overflow-x-auto text-xs">{json(created.token)}</pre><CopyButton text={json(created.token)} /></div>
            </div>
            <p className="text-xs text-muted">Adresse der Schnittstelle: <code>{endpoint}</code></p>
            <button className="btn-primary w-full" onClick={() => setCreated(null)}>Fertig</button>
          </div>
        )}
      </Modal>
    </div>
  );
}
