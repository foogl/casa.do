import { Download, ExternalLink, X } from 'lucide-react';
import { LOGO } from '../lib/brand.js';
import { appVersion, useAppUpdate } from '../lib/appUpdate.js';

/** Knopf bzw. Fortschritt fürs Update, im Hinweis oben und in den Einstellungen */
export function AppUpdateAction({ u }) {
  if (!u.canUpdate) {
    return (
      <p className="text-sm leading-relaxed text-muted">
        Dieses eine Mal noch über den Browser: am Handy <strong className="font-medium text-ink [overflow-wrap:anywhere]">{window.location.host}</strong> in
        Chrome öffnen, dann Einstellungen → Android-App → App herunterladen. Danach geht es direkt hier.
      </p>
    );
  }
  if (u.phase === 'downloading') {
    return (
      <div role="progressbar" aria-label="Update wird geladen" aria-valuenow={u.percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="mb-1.5 text-sm text-muted">Wird geladen … {u.percent} %</div>
        <div className="h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${u.percent}%` }} /></div>
      </div>
    );
  }
  const play = u.source === 'play';
  const Icon = play ? ExternalLink : Download;
  const label = play ? 'Im Play Store aktualisieren' : { ready: 'Installation erneut starten', error: 'Erneut versuchen' }[u.phase] || 'Jetzt aktualisieren';
  return (
    <div className="space-y-2">
      {u.phase === 'error' && <p className="text-sm text-danger">{u.error}</p>}
      {(u.phase === 'ready' || u.phase === 'permission') && <p className="text-sm text-muted">Android fragt beim ersten Mal, ob casa.do Apps installieren darf. Bitte erlauben und danach „Aktualisieren“ antippen.</p>}
      <button type="button" className="btn-primary !py-2" onClick={u.start}><Icon className="h-4 w-4" /> {label}
        {!play && u.phase === 'idle' && u.size && <span className="font-normal opacity-80">· {(u.size / 1048576).toFixed(1).replace('.', ',')} MB</span>}
      </button>
    </div>
  );
}

/** Hinweis in der Android-App, sobald eine neue Version bereitsteht */
export default function AppUpdateBanner() {
  const u = useAppUpdate();
  if (!u.available || u.postponed) return null;
  return (
    <div className="card mb-4 flex items-start gap-3 border-accent/30 bg-accent-soft p-3.5">
      <img src={LOGO} alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">Neue App-Version {u.version}</div>
        <div className="mb-2.5 mt-0.5 text-sm text-muted">Installiert ist {appVersion}.</div>
        <AppUpdateAction u={u} />
      </div>
      {u.phase !== 'downloading' && <button type="button" onClick={u.later} className="icon-btn !h-8 !w-8" aria-label="Später" title="Später"><X className="h-4 w-4" /></button>}
    </div>
  );
}
