import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpCircle, CheckCircle2, Download, HardDrive, RefreshCw, RotateCcw, Trash2, Upload } from 'lucide-react';
import { api, del, get, post, put } from '../lib/api.js';
import { Alert, Spinner, Toggle } from './ui.jsx';
import { askConfirm, askDelete } from './Dialog.jsx';

const KIND = { auto: 'automatisch', manuell: 'manuell', 'vor-update': 'vor Update', 'vor-wiederherstellung': 'vor Wiederherstellung', hochgeladen: 'hochgeladen' };
const size = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function SystemSettings() {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [waiting, setWaiting] = useState('');
  const fileRef = useRef(null);

  const load = () => get('/api/system').then(setD).catch((e) => setMsg({ error: e.message, ok: '' }));
  useEffect(() => { load(); }, []);

  // Während ein Job läuft regelmäßig nachsehen; die App startet bei Updates kurz neu
  const running = d?.supervisor?.job?.state === 'läuft' || waiting;
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(async () => {
      try {
        const n = await get('/api/system');
        setD(n);
        if (n.supervisor?.job?.state !== 'läuft') {
          setWaiting('');
          if (n.supervisor?.job?.state === 'fertig' && /Update/.test(n.supervisor.job.type)) setTimeout(() => window.location.reload(), 1500);
        }
      } catch { /* App startet gerade neu */ }
    }, 2500);
    return () => clearInterval(t);
  }, [running]);

  const act = async (fn, waitText) => {
    setMsg({ error: '', ok: '' });
    try { const r = await fn(); if (waitText) setWaiting(waitText); await load(); return r; } catch (e) { setMsg({ error: e.message, ok: '' }); return null; }
  };

  if (!d) return <Spinner className="h-5 w-5" />;
  const s = d.supervisor;
  if (!s) {
    return (
      <div className="space-y-2 text-sm text-muted">
        <p>Version <b>{d.version}</b></p>
        <Alert tone="info">{d.error || 'Diese Installation läuft ohne Supervisor. Updates und Backups gibt es bei der Docker-Installation (docker compose).'}</Alert>
      </div>
    );
  }
  const job = s.job;
  const u = s.update;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-surface-2 p-4">
          <div className="text-xs text-muted">Installierte Version</div>
          <div className="text-2xl font-bold">{d.version}</div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted"><span className={`h-2 w-2 rounded-full ${s.app.healthy ? 'bg-success' : 'bg-danger'}`} />App {s.app.container} · Supervisor {s.supervisor}</div>
        </div>
        <div className="rounded-2xl bg-surface-2 p-4">
          {u?.available ? (
            <>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-accent"><ArrowUpCircle className="h-4 w-4" /> Update verfügbar</div>
              <div className="text-2xl font-bold">{u.latest}</div>
              <button className="btn-primary mt-2 w-full !py-2" disabled={running} onClick={async () => (await askConfirm({ title: `Auf Version ${u.latest} aktualisieren?`, text: 'Vorher wird automatisch gesichert. Die App ist etwa 1 Minute nicht erreichbar.', ok: 'Aktualisieren', icon: ArrowUpCircle })) && act(() => post('/api/system/update', { version: u.latest }), 'Update läuft …')}>Jetzt aktualisieren</button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-success"><CheckCircle2 className="h-4 w-4" /> Auf dem neuesten Stand</div>
              <div className="mt-1 text-xs text-muted">{u?.checkedAt ? `Geprüft ${new Date(u.checkedAt).toLocaleString('de-DE')}` : 'Noch nicht geprüft'} · Quelle: {s.updateSource}</div>
              <button className="btn-ghost mt-2 w-full !py-2" disabled={running} onClick={() => act(() => post('/api/system/update/check'))}><RefreshCw className="h-4 w-4" /> Nach Updates suchen</button>
            </>
          )}
        </div>
      </div>
      {u?.available && u.notes && <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-2xl bg-surface-2 p-3 text-xs">{u.notes}</pre>}

      {job && (
        <div className={`flex items-center gap-3 rounded-2xl p-3 text-sm ${job.state === 'fehler' ? 'bg-danger/10 text-danger' : job.state === 'läuft' ? 'bg-accent-soft' : 'bg-success/15 text-success'}`}>
          {job.state === 'läuft' ? <Spinner className="h-4 w-4" /> : job.state === 'fehler' ? <AlertTriangle className="h-4 w-4 text-danger" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
          <div className="min-w-0 flex-1">
            <div className="font-medium">{job.type}: {job.state === 'läuft' ? job.step : job.state === 'fehler' ? 'fehlgeschlagen' : 'erledigt'}</div>
            {job.error && <div className="text-xs">{job.error}</div>}
            {job.finishedAt && <div className="text-xs opacity-70">{new Date(job.finishedAt).toLocaleString('de-DE')}</div>}
          </div>
        </div>
      )}
      {waiting && !job?.state && <Alert tone="info">{waiting}</Alert>}

      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-semibold"><HardDrive className="h-4 w-4" /> Sicherungen</h3>
          <div className="flex gap-2">
            <button className="btn-ghost !px-3 !py-2" title="Sicherung hochladen" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /></button>
            <button className="btn-primary !py-2" disabled={running} onClick={() => act(() => post('/api/system/backups'), 'Sicherung läuft …')}>Jetzt sichern</button>
          </div>
          <input ref={fileRef} type="file" accept=".gz" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (!f) return;
            await act(async () => {
              const r = await fetch('/api/system/backups/upload', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/octet-stream', 'X-Requested-With': 'homeapp' }, body: f });
              const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Upload fehlgeschlagen');
            });
            setMsg({ error: '', ok: 'Sicherung hochgeladen – sie kann jetzt wiederhergestellt werden.' });
          }} />
        </div>
        <div className="divide-y divide-line rounded-2xl border border-line">
          {s.backups.length === 0 && <div className="p-4 text-sm text-muted">Noch keine Sicherung vorhanden.</div>}
          {s.backups.map((b) => (
            <div key={b.id} className="flex items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="font-medium">{new Date(b.date).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                <div className="text-xs text-muted">{KIND[b.kind] || b.kind} · v{b.version} · {size(b.size)}</div>
              </div>
              <a className="rounded-full p-2 text-muted hover:bg-sunken" href={`/api/system/backups/${encodeURIComponent(b.id)}/download`} title="Herunterladen"><Download className="h-4 w-4" /></a>
              <button className="rounded-full p-2 text-muted hover:bg-sunken" disabled={running} title="Wiederherstellen" onClick={async () => (await askConfirm({ title: 'Diesen Stand wiederherstellen?', text: 'Alle Änderungen danach gehen verloren. Vorher wird automatisch noch einmal gesichert.', ok: 'Wiederherstellen', danger: true, icon: RotateCcw })) && act(() => post(`/api/system/backups/${encodeURIComponent(b.id)}/restore`), 'Wiederherstellung läuft …')}><RotateCcw className="h-4 w-4" /></button>
              <button className="rounded-full p-2 text-muted hover:text-danger" title="Löschen" onClick={async () => (await askDelete('Sicherung löschen?', 'Dieser Stand lässt sich danach nicht mehr wiederherstellen.')) && act(() => del(`/api/system/backups/${encodeURIComponent(b.id)}`))}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">Sicherungen enthalten die Datenbank – die Inhalte bleiben darin verschlüsselt. Zum Wiederherstellen auf einem anderen Server wird derselbe APP_KEY benötigt.</p>
      </div>

      <div className="space-y-1">
        <Toggle label="Tägliche Sicherung" hint={`Bewahrt die letzten ${s.settings.keep} automatischen Sicherungen auf`} checked={s.settings.autoBackup} onChange={(v) => act(() => put('/api/system/settings', { autoBackup: v }))} />
        <Toggle label="Updates automatisch installieren" hint="Nachts nach der Sicherung; bei Problemen wird automatisch zurückgerollt" checked={s.settings.autoUpdate} onChange={(v) => act(() => put('/api/system/settings', { autoUpdate: v }))} />
        <div className="grid grid-cols-2 gap-3 pt-2">
          <label className="text-sm"><span className="label">Uhrzeit</span>
            <select className="input" value={s.settings.backupHour} onChange={(e) => act(() => put('/api/system/settings', { backupHour: Number(e.target.value) }))}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h}:00 Uhr</option>)}</select>
          </label>
          <label className="text-sm"><span className="label">Aufbewahren</span>
            <select className="input" value={s.settings.keep} onChange={(e) => act(() => put('/api/system/settings', { keep: Number(e.target.value) }))}>{[3, 7, 14, 30].map((n) => <option key={n} value={n}>{n} Sicherungen</option>)}</select>
          </label>
        </div>
      </div>
      <Alert>{msg.error}</Alert><Alert tone="success">{msg.ok}</Alert>
    </div>
  );
}
