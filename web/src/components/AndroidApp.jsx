import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { get } from '../lib/api.js';
import { isNativeApp } from '../lib/install.js';
import { appVersion, useAppUpdate } from '../lib/appUpdate.js';
import { AppUpdateAction } from './AppUpdateBanner.jsx';

const inApp = isNativeApp();

/** Download der Android-App (vom eigenen casa.do signiert und bereitgestellt) */
export default function AndroidApp() {
  const [info, setInfo] = useState(null);
  const u = useAppUpdate();
  useEffect(() => { get('/api/app/android').then(setInfo).catch(() => setInfo({ available: false })); }, []);
  if (!info) return null;
  if (!info.available) return <p className="text-sm text-muted">Die Android-App ist auf diesem casa.do noch nicht bereitgestellt.</p>;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">
        casa.do als App mit Homescreen-Widget: Termine, Aufgaben und To-dos untereinander, Überfälliges immer bei „Heute“, abhaken direkt im Widget.
        {inApp && !u.available && ` Du nutzt bereits die aktuelle Version${appVersion ? ` (${appVersion})` : ''}.`}
        {u.available && ` Installiert ist ${appVersion}, neu ist ${u.version}.`}
      </p>
      {u.available && <AppUpdateAction u={u} />}
      {!inApp && <a className="btn-primary inline-flex" href={info.url} download>
        <Download className="h-4 w-4" /> App herunterladen <span className="font-normal opacity-80">· {info.version} · {(info.size / 1048576).toFixed(1)} MB</span>
      </a>}
      {!inApp && (
        <ol className="list-decimal space-y-1 pl-5 text-muted">
          <li>Auf dem Android-Handy herunterladen und öffnen, die Installation aus dieser Quelle erlauben.</li>
          <li>In der App die Adresse dieses casa.do eingeben und wie gewohnt anmelden.</li>
          <li>Lange auf den Homescreen tippen → Widgets → „casa.do Timeline“.</li>
        </ol>
      )}
    </div>
  );
}
