import { useState } from 'react';
import { ExternalLink, Smartphone } from 'lucide-react';
import { CopyButton } from './ui.jsx';

const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Zeigt QR-Code (am PC) bzw. Schlüssel + Link (am Handy) und das Code-Feld. */
export default function TotpEnroll({ totp, code, setCode }) {
  const [showQr, setShowQr] = useState(!isMobile());
  const pretty = totp.secret.replace(/(.{4})/g, '$1 ').trim();
  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-full bg-sunken p-1 text-sm">
        <button type="button" onClick={() => setShowQr(true)} className={`flex-1 rounded-full py-2 font-medium transition ${showQr ? 'bg-surface shadow' : 'opacity-60'}`}>QR-Code scannen</button>
        <button type="button" onClick={() => setShowQr(false)} className={`flex-1 rounded-full py-2 font-medium transition ${!showQr ? 'bg-surface shadow' : 'opacity-60'}`}>Auf diesem Handy</button>
      </div>

      {showQr ? (
        <div className="flex flex-col items-center gap-3">
          <img src={totp.qr} alt="TOTP QR-Code" className="h-56 w-56 rounded-2xl bg-white p-2" />
          <p className="text-center text-sm text-muted">Mit einer Authenticator-App scannen (Google/Microsoft Authenticator, Aegis, 2FAS …)</p>
        </div>
      ) : (
        <div className="space-y-3">
          <a href={totp.otpauth} className="btn-primary w-full"><Smartphone className="h-4 w-4" /> In Authenticator-App öffnen <ExternalLink className="h-4 w-4" /></a>
          <p className="text-center text-xs text-muted">Klappt das nicht: In der App „Einrichtungsschlüssel eingeben“ wählen und diesen Schlüssel einfügen:</p>
          <div className="flex items-center gap-2 rounded-2xl bg-sunken p-3">
            <code className="flex-1 break-all font-mono text-sm tracking-wider">{pretty}</code>
            <CopyButton text={totp.secret} />
          </div>
        </div>
      )}

      <div>
        <span className="label">6-stelliger Code aus der App</span>
        <input
          className="input text-center font-mono text-2xl tracking-[.5em]"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="••••••"
        />
      </div>
    </div>
  );
}
