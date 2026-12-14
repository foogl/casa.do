import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { get } from '../lib/api.js';

const inApp = typeof navigator !== 'undefined' && /casadu-android/.test(navigator.userAgent);
const appVersion = inApp ? (navigator.userAgent.match(/casadu-android\/([\d.]+)/) || [])[1] : null;

/** Download der Android-App (vom eigenen casadu signiert und bereitgestellt) */
export default function AndroidApp() {
  const [info, setInfo] = useState(null);
  useEffect(() => { get('/api/app/android').then(setInfo).catch(() => setInfo({ available: false })); }, []);
  if (!info) return null;
  if (!info.available) return <p className="text-sm text-muted">Die Android-App ist auf diesem casadu noch nicht bereitgestellt.</p>;
  const update = inApp && appVersion && appVersion !== info.version;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted">
        casadu als App mit Homescreen-Widget: Termine, Aufgaben und To-dos untereinander, Überfälliges immer bei „Heute“, abhaken direkt im Widget.
        {inApp && !update && ' Du nutzt bereits die aktuelle Version.'}
        {update && ` Installiert ist ${appVersion}, neu ist ${info.version}. Das Update bitte im Browser des Handys hier unter Einstellungen herunterladen.`}
      </p>
      {!inApp && <a className="btn-primary inline-flex" href={info.url} download>
        <Download className="h-4 w-4" /> {update ? 'Update herunterladen' : 'App herunterladen'} <span className="font-normal opacity-80">· {info.version} · {(info.size / 1048576).toFixed(1)} MB</span>
      </a>}
      {!inApp && (
        <ol className="list-decimal space-y-1 pl-5 text-muted">
          <li>Auf dem Android-Handy herunterladen und öffnen, die Installation aus dieser Quelle erlauben.</li>
          <li>In der App die Adresse dieses casadu eingeben und wie gewohnt anmelden.</li>
          <li>Lange auf den Homescreen tippen → Widgets → „casadu Timeline“.</li>
        </ol>
      )}
    </div>
  );
}
