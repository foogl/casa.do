import { ArrowUp, Mic, Square } from 'lucide-react';
import { Spinner } from './ui.jsx';
import AiIcon from './AiIcon.jsx';
import { useSpeech } from '../lib/speech.js';

/** Runde Eingabeleiste: Symbol links (KI, Foto …), Text, runder Pfeil rechts. Überall gleich. */
export function PromptShell({ left, children, right, className = '' }) {
  return (
    <div className={`flex items-end gap-1 rounded-[26px] bg-ink/[.05] p-1.5 transition-colors focus-within:bg-ink/[.08] ${left ? '' : 'pl-3'} ${className}`}>
      {left}{children}{right}
    </div>
  );
}

export const promptInput = 'h-10 min-w-0 flex-1 text-ellipsis bg-transparent px-2 text-[15px] outline-none placeholder:text-muted';

/** Runder Knopf links; ohne onClick nur ein Symbol, plain = ohne Kreis im Hintergrund (KI-Symbol) */
export function PromptButton({ onClick, title, plain = false, children, ...rest }) {
  const cls = `grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted ${plain ? '' : 'bg-ink/[.06]'}`;
  if (!onClick) return <span className={cls}>{children}</span>;
  return <button type="button" title={title} aria-label={title} onClick={onClick} className={`${cls} transition hover:text-ink active:scale-95`} {...rest}>{children}</button>;
}

/** Absenden: runder Pfeil, immer im casadu-Blau; solange das Feld leer ist, nur gesperrt */
export function PromptSend({ ready, busy, label }) {
  return (
    <button aria-label={label} title={label} disabled={!ready || busy}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-white transition enabled:hover:brightness-110 enabled:active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-default">
      {busy ? <Spinner className="h-4 w-4" /> : <ArrowUp className="h-5 w-5" />}
    </button>
  );
}

/** Mikrofon: Text per Sprache diktieren. Erscheint nur, wo der Browser Spracherkennung kann. */
export function PromptVoice({ value, onChange }) {
  const { supported, listening, error, toggle } = useSpeech(value, onChange);
  if (!supported) return null;
  const label = listening ? 'Aufnahme beenden' : error || 'Per Sprache eingeben';
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={listening} onMouseDown={(e) => e.preventDefault()} onClick={toggle}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition active:scale-95 ${listening ? 'animate-pulse bg-danger text-white' : 'bg-ink/[.06] text-muted hover:bg-ink/[.1] hover:text-ink'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60`}>
      {listening ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-5 w-5" />}
    </button>
  );
}

/** KI-Knopf: lila Kreis mit Funken, gleich groß wie Mikrofon und Pfeil (steht rechts vor dem Mikrofon) */
export function PromptAi({ onClick, title = 'Mit KI ausfüllen', ...rest }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ai-soft text-ai ring-1 ring-inset ring-ai/40 transition hover:bg-ai/25 hover:ring-ai/70 active:scale-95 active:bg-ai/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai disabled:opacity-50" {...rest}>
      <AiIcon className="h-5 w-5" />
    </button>
  );
}
