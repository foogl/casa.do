import { Sparkles } from 'lucide-react';

/** KI-Symbol von casadu: die drei Funken, überall im ruhigen KI-Lila (--ai); mono = Farbe der Umgebung, nur für blaue Knöpfe */
export default function AiIcon({ className = 'h-5 w-5', mono = false, ...rest }) {
  return <Sparkles className={className} color={mono ? 'currentColor' : 'var(--ai)'} aria-hidden="true" {...rest} />;
}
