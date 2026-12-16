import { ArrowUp } from 'lucide-react';
import { Spinner } from './ui.jsx';

/** Runde Eingabeleiste: Symbol links (KI, Foto …), Text, runder Pfeil rechts. Überall gleich. */
export function PromptShell({ left, children, right, className = '' }) {
  return (
    <div className={`flex items-end gap-1 rounded-[26px] bg-ink/[.05] p-1.5 transition-colors focus-within:bg-ink/[.08] ${className}`}>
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

/** Absenden: dezent solange leer, sonst in Akzentfarbe */
export function PromptSend({ ready, busy, label }) {
  return (
    <button aria-label={label} title={label} disabled={!ready || busy}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition active:scale-95 ${ready || busy ? 'bg-accent text-white hover:brightness-110' : 'bg-ink/[.06] text-muted'}`}>
      {busy ? <Spinner className="h-4 w-4" /> : <ArrowUp className="h-5 w-5" />}
    </button>
  );
}
