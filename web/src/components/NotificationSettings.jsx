import { useEffect, useState } from 'react';
import { Bell, BellOff, CalendarDays, CircleCheck, ShoppingCart, Smartphone, Trash2, Wallet } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { currentSubscription, disablePush, enablePush, isIos, isStandalone, needsAppUpdate, pushSupported } from '../lib/push.js';
import { Alert, Spinner, Toggle } from './ui.jsx';

const TOPICS = [
  ['chores', 'Aufgaben', CircleCheck, 'Neue Aufgabe für dich, „du bist dran“'],
  ['shopping', 'Einkauf', ShoppingCart, 'Jemand setzt etwas auf die Liste'],
  ['events', 'Termine', CalendarDays, 'Neue Termine und Erinnerung vorher'],
  ['budget', 'Budget', Wallet, 'Kategorie zu 80 % bzw. ganz aufgebraucht'],
];

export default function NotificationSettings() {
  const [data, setData] = useState(null);
  const [here, setHere] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ error: '', ok: '' });

  const load = async () => {
    const [d, sub] = await Promise.all([get('/api/push'), currentSubscription().catch(() => null)]);
    setData(d);
    // App: in der Geräteliste entfernt = auf diesem Gerät aus
    setHere(sub?.id && !d.devices.some((x) => x.id === sub.id) ? null : sub);
  };
  useEffect(() => { load().catch(() => {}); }, []);

  const act = async (fn, ok) => {
    setBusy(true); setMsg({ error: '', ok: '' });
    try { await fn(); await load(); if (ok) setMsg({ error: '', ok }); } catch (e) { setMsg({ error: e.message, ok: '' }); } finally { setBusy(false); }
  };
  const savePrefs = (prefs) => { setData({ ...data, prefs }); put('/api/push/prefs', prefs).catch((e) => setMsg({ error: e.message, ok: '' })); };

  if (!data) return <Spinner className="h-5 w-5" />;
  const supported = pushSupported();
  const needsInstall = isIos() && !isStandalone();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 p-4">
        <div className={`grid h-10 w-10 place-items-center rounded-xl ${here ? 'bg-success/15 text-success' : 'bg-sunken text-muted'}`}>{here ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}</div>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{here ? 'Auf diesem Gerät aktiv' : 'Auf diesem Gerät aus'}</div>
          <div className="text-xs text-muted">
            {needsAppUpdate() ? 'Dafür bitte zuerst die casa.do-App aktualisieren (mindestens Version 1.1.8).'
              : !supported ? 'Dieser Browser unterstützt keine Push-Benachrichtigungen.'
              : needsInstall ? 'iPhone: erst „Teilen → Zum Home-Bildschirm“, dann die App von dort öffnen.'
                : 'Nachrichten kommen verschlüsselt an – auch wenn die App geschlossen ist.'}
          </div>
        </div>
        {supported && (here
          ? <div className="flex gap-2"><button className="btn-ghost !py-2" disabled={busy} onClick={() => act(() => post('/api/push/test'), 'Test verschickt – kommt gleich an.')}>Testen</button><button className="btn-ghost !py-2" disabled={busy} onClick={() => act(disablePush)}>Aus</button></div>
          : <button className="btn-primary !py-2" disabled={busy || needsInstall} onClick={() => act(enablePush, 'Aktiviert ✓')}>{busy ? <Spinner className="h-4 w-4" /> : <Bell className="h-4 w-4" />} Aktivieren</button>)}
      </div>

      <div className="rows">
        {TOPICS.map(([k, label, TopicIcon, hint]) => (
          <div key={k} className="py-1"><Toggle label={<span className="flex items-center gap-2"><TopicIcon className="h-4 w-4 text-muted" />{label}</span>} hint={hint} checked={!!data.prefs[k]} onChange={(v) => savePrefs({ ...data.prefs, [k]: v })} /></div>
        ))}
        <div className="grid grid-cols-2 gap-3 py-3">
          <label className="text-sm"><span className="label">Termin-Erinnerung</span>
            <select className="input" value={data.prefs.eventLead} onChange={(e) => savePrefs({ ...data.prefs, eventLead: Number(e.target.value) })}>
              {[[0, 'keine'], [10, '10 Min vorher'], [30, '30 Min vorher'], [60, '1 Std vorher'], [120, '2 Std vorher'], [1440, '1 Tag vorher']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="text-sm"><span className="label">Tagesüberblick um</span>
            <select className="input" value={data.prefs.digestHour} onChange={(e) => savePrefs({ ...data.prefs, digestHour: Number(e.target.value) })}>
              {Array.from({ length: 18 }, (_, i) => i + 5).map((h) => <option key={h} value={h}>{h}:00 Uhr</option>)}
            </select>
          </label>
        </div>
      </div>

      {data.devices.length > 0 && (
        <div>
          <div className="label">Angemeldete Geräte</div>
          <div className="space-y-2">
            {data.devices.map((d) => (
              <div key={d.id} className="flex items-center gap-3 rounded-2xl border border-line p-3 text-sm">
                <Smartphone className="h-4 w-4 text-muted" />
                <span className="flex-1">{d.device || 'Gerät'}</span>
                <span className="text-xs text-muted">{d.lastUsed ? `zuletzt ${new Date(d.lastUsed).toLocaleDateString('de-DE')}` : 'neu'}</span>
                <button className="rounded-full p-1.5 text-muted hover:text-danger" onClick={() => act(() => del(`/api/push/devices/${d.id}`))}><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </div>
      )}
      <Alert>{msg.error}</Alert><Alert tone="success">{msg.ok}</Alert>
    </div>
  );
}
