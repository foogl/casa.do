import { LOGO } from '../lib/brand.js';

/** Schriftzug: nur der Punkt ist blau, vorgelesen wird ein Wort */
export function Wordmark({ className = '' }) {
  return (
    <span role="img" aria-label="casa.do" className={`whitespace-nowrap font-bold tracking-[-.035em] text-ink ${className}`}>
      casa<span className="text-brand">.</span>do
    </span>
  );
}

/** Logo groß mit Schriftzug daneben (Anmeldung, Einrichtung, Einladung) */
export function BrandLockup({ className = '' }) {
  return (
    <div className={`flex items-center justify-center gap-4 ${className}`}>
      <img src={LOGO} alt="" className="h-16 w-16 shrink-0" />
      <Wordmark className="text-[38px] leading-none" />
    </div>
  );
}
