import { Download, EllipsisVertical, Share, SquarePlus, X } from 'lucide-react';
import { LOGO } from '../lib/brand.js';
import { useInstallHint } from '../lib/install.js';

const Key = ({ icon: I, children }) => (
  <span className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 align-middle text-xs font-medium text-ink">
    {I && <I className="h-3.5 w-3.5 text-accent" />}{children}
  </span>
);

/** Hinweis im Handy-Browser: casa.do als App auf den Home-Bildschirm holen */
export default function InstallBanner({ className = 'mb-4' }) {
  const h = useInstallHint();
  if (!h.kind) return null;
  const text = {
    prompt: <>casa.do als App installieren: startet vom Home-Bildschirm, ohne Browserleiste, mit Push-Nachrichten.</>,
    ios: <>Als App auf den Home-Bildschirm: auf <Key icon={Share}>Teilen</Key> tippen (unten in der Leiste, am iPad oben), dann <Key icon={SquarePlus}>Zum Home-Bildschirm</Key>.</>,
    'ios-other': <>Als App auf den Home-Bildschirm: auf <Key icon={Share}>Teilen</Key> tippen (oben rechts oder im Menü), dann <Key icon={SquarePlus}>Zum Home-Bildschirm</Key>.</>,
    firefox: <>Als App installieren: oben rechts auf <Key icon={EllipsisVertical}>Menü</Key> tippen, dann <Key icon={Download}>Installieren</Key>.</>,
    inapp: <>Zum Installieren die Seite im normalen Browser öffnen (Safari bzw. Chrome): im Menü dieser App „Im Browser öffnen“ wählen.</>,
  }[h.kind];
  return (
    <div className={`card flex items-start gap-3 border-accent/30 bg-accent-soft p-3.5 ${className}`}>
      <img src={LOGO} alt="" className="h-10 w-10 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">casa.do als App nutzen</div>
        <div className="mt-0.5 text-sm leading-relaxed text-muted">{text}</div>
        {h.kind === 'prompt' && <button className="btn-primary mt-2.5 !py-2" onClick={() => h.install()}><Download className="h-4 w-4" /> Installieren</button>}
      </div>
      <button onClick={h.later} className="icon-btn !h-8 !w-8" aria-label="Später" title="Später"><X className="h-4 w-4" /></button>
    </div>
  );
}
