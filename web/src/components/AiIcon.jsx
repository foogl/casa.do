/** KI-Symbol von casadu: großer Funke als Umriss (Strichstärke wie die übrigen Symbole), kleiner Funke gefüllt. Einfarbig ohne Verlauf, überall im KI-Lila (--ai); mono = Farbe der Umgebung, nur für blaue Knöpfe */
export default function AiIcon({ className = 'h-5 w-5', mono = false, strokeWidth = 1.8 }) {
  const paint = mono ? 'currentColor' : 'var(--ai)';
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={paint} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.7 6.3C11.24 11.69 12.01 12.46 17.4 14C12.01 15.54 11.24 16.31 9.7 21.7C8.16 16.31 7.39 15.54 2 14C7.39 12.46 8.16 11.69 9.7 6.3Z" strokeWidth={strokeWidth} />
      <path d="M18.8 2C19.76 3.76 20.24 4.24 22 5.2C20.24 6.16 19.76 6.64 18.8 8.4C17.84 6.64 17.36 6.16 15.6 5.2C17.36 4.24 17.84 3.76 18.8 2Z" fill={paint} strokeWidth="0.8" />
    </svg>
  );
}
