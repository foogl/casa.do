import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { del, get, post, put, iconUrl } from '../lib/api.js';
import { Alert, Field, Modal, PageHeader, Spinner, Toggle } from '../components/ui.jsx';
import { askDelete } from '../components/Dialog.jsx';
import { SystemTile } from './Home.jsx';
import CatalogPicker from '../components/CatalogPicker.jsx';

const EMPTY = { name: '', description: '', icon: '', subdomain: '', targetUrl: 'http://', tlsInsecure: true, access: 'members', showTile: true };
const ACCESS = { admins: 'Nur Admins', members: 'Alle Mitglieder', public: 'Ohne Login' };

export default function Systems() {
  const { user, domain } = useAuth();
  const isAdmin = user.role === 'admin';
  const [list, setList] = useState(null);
  const [status, setStatus] = useState(null);
  const [edit, setEdit] = useState(null);
  const [catalog, setCatalog] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => get('/api/systems').then(setList);
  useEffect(() => {
    load();
    get('/api/systems/status').then(setStatus).catch(() => {});
  }, []);

  async function save(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { id, url, sort, ...body } = edit;
      if (id) await put(`/api/systems/${id}`, body); else await post('/api/systems', body);
      setEdit(null);
      await load();
      get('/api/systems/status').then(setStatus).catch(() => {});
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function move(i, dir) {
    const ids = list.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setList(ids.map((id) => list.find((s) => s.id === id)));
    await post('/api/systems/order', { ids });
  }

  if (!list) return <Spinner className="h-6 w-6" />;

  if (!isAdmin) {
    return (
      <div>
        <PageHeader title="Systeme" subtitle="Deine Dienste im Heimnetz" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((s) => <SystemTile key={s.id} s={s} status={status} />)}</div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Systeme"
        subtitle={`Weiterleitungen auf *.${domain?.base}, geschützt durch deinen Login`}
        action={<button className="btn-add" onClick={() => { setError(''); setCatalog(true); }}><Plus className="h-4 w-4" /> <span className="hidden sm:inline">Hinzufügen</span></button>}
      />
      <div className="space-y-2">
        {list.map((s, i) => {
          const st = status?.[s.id];
          return (
            <div key={s.id} className="card flex items-center gap-3 p-3 sm:p-4">
              <div className="flex flex-col">
                <button className="rounded-full p-1 text-muted hover:bg-sunken disabled:opacity-20" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Nach oben"><ArrowUp className="h-4 w-4" /></button>
                <button className="rounded-full p-1 text-muted hover:bg-sunken disabled:opacity-20" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Nach unten"><ArrowDown className="h-4 w-4" /></button>
              </div>
              <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sunken">
                {s.icon && <img src={iconUrl(s.icon)} alt="" className="h-7 w-7" />}
                <span className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface ${st ? (st.up ? 'bg-success' : 'bg-danger') : 'bg-muted'}`} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.name}</span>
                  <span className={`chip ${s.access === 'public' ? 'bg-warning/15 text-warning' : 'bg-accent-soft text-accent'}`}>{ACCESS[s.access]}</span>
                  {!s.showTile && <span className="chip bg-sunken text-muted">keine Kachel</span>}
                </div>
                <div className="truncate text-xs text-muted"><a href={s.url} target="_blank" rel="noopener" className="hover:underline">{s.subdomain}.{domain?.base}</a> → {s.targetUrl}</div>
              </div>
              <button className="rounded-full p-2 hover:bg-sunken" onClick={() => { setError(''); setEdit({ ...s }); }} aria-label="Bearbeiten"><Pencil className="h-4 w-4" /></button>
            </div>
          );
        })}
        {list.length === 0 && <div className="card p-8 text-center text-muted">Noch keine Systeme. Füge dein erstes hinzu.</div>}
      </div>

      <Modal open={catalog} onClose={() => setCatalog(false)} title="System hinzufügen">
        {catalog && <CatalogPicker baseDomain={domain?.base} onPick={(sys) => { setCatalog(false); setEdit(sys); }} onCustom={() => { setCatalog(false); setEdit({ ...EMPTY }); }} />}
      </Modal>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `${edit.name} bearbeiten` : 'System hinzufügen'}>
        {edit && (
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-[1fr_auto] items-end gap-3">
              <Field label="Name"><input className="input" required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <div className="grid h-[50px] w-[50px] place-items-center rounded-2xl bg-sunken">{edit.icon && <img src={iconUrl(edit.icon)} alt="" className="h-8 w-8" />}</div>
            </div>
            <Field label="Beschreibung"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
            <Field label="Adresse" hint={`Erreichbar unter https://${edit.subdomain || '…'}.${domain?.base}`}>
              <div className="flex items-center gap-2">
                <input className="input" required placeholder="nas" value={edit.subdomain} onChange={(e) => setEdit({ ...edit, subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} />
                <span className="shrink-0 text-sm text-muted">.{domain?.base}</span>
              </div>
            </Field>
            <Field label="Ziel im Heimnetz" hint="z. B. https://192.168.1.10 oder http://192.168.1.20:8123"><input className="input font-mono text-sm" required value={edit.targetUrl} onChange={(e) => setEdit({ ...edit, targetUrl: e.target.value.trim() })} /></Field>
            <Field label="Icon" hint={<>Name von <a className="underline" href="https://dashboardicons.com" target="_blank" rel="noopener">dashboardicons.com</a> (z. B. proxmox, jellyfin, pi-hole) oder Bild-URL</>}><input className="input" value={edit.icon} onChange={(e) => setEdit({ ...edit, icon: e.target.value.trim() })} /></Field>
            <Field label="Wer darf zugreifen?">
              <div className="grid grid-cols-3 gap-2">
                {Object.entries(ACCESS).map(([k, v]) => (
                  <button type="button" key={k} onClick={() => setEdit({ ...edit, access: k })} className={`rounded-2xl border p-2.5 text-xs font-medium transition ${edit.access === k ? 'border-accent bg-accent-soft' : 'border-line'}`}>{v}</button>
                ))}
              </div>
            </Field>
            {edit.access === 'public' && <Alert tone="info">Ohne Login ist das System für jeden im Internet erreichbar. Nur wählen, wenn es selbst einen sicheren Login hat (z. B. Home Assistant für die App).</Alert>}
            <Toggle checked={edit.showTile} onChange={(v) => setEdit({ ...edit, showTile: v })} label="Als Kachel auf der Startseite" />
            {edit.targetUrl.startsWith('https') && <Toggle checked={edit.tlsInsecure} onChange={(v) => setEdit({ ...edit, tlsInsecure: v })} label="Selbst signiertes Zertifikat erlauben" hint="Für Proxmox, TrueNAS & Co. im Heimnetz meist nötig" />}
            <Alert>{error}</Alert>
            <div className="flex gap-2 pt-2">
              {edit.id && (
                <button type="button" className="btn-danger" onClick={async () => { if (await askDelete(`${edit.name} entfernen?`, undefined, 'Entfernen')) { await del(`/api/systems/${edit.id}`); setEdit(null); load(); } }}><Trash2 className="h-4 w-4" /></button>
              )}
              <button className="btn-primary flex-1" disabled={busy}>{busy && <Spinner />} Speichern</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
