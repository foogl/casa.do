import { ArrowUp } from 'lucide-react';
import { Spinner } from './ui.jsx';

/** Runde Eingabeleiste: Kreis links (KI-Symbol, Foto …), Text, runder Pfeil rechts. Überall gleich. */
export function PromptShell({ left, children, right, className = '' }) {
  return (
    <div className={`flex items-end gap-1 rounded-[26px] border border-line bg-surface p-1.5 transition focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent-soft ${className}`}>
      {left}{children}{right}
    </div>
  );
}

export const promptInput = 'h-10 min-w-0 flex-1 text-ellipsis bg-transparent px-2 text-[15px] outline-none placeholder:text-muted';

/** Runder Knopf links; ohne onClick nur ein Symbol */
export function PromptButton({ onClick, title, children, ...rest }) {
  const cls = 'grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sunken text-muted dark:bg-white/[.07]';
  if (!onClick) return <span className={cls}>{children}</span>;
  return <button type="button" title={title} aria-label={title} onClick={onClick} className={`${cls} transition hover:text-ink active:scale-95`} {...rest}>{children}</button>;
}

/** Absenden: dezent solange leer, sonst in Akzentfarbe */
export function PromptSend({ ready, busy, label }) {
  return (
    <button aria-label={label} title={label} disabled={!ready || busy}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition active:scale-95 ${ready || busy ? 'bg-accent text-white hover:brightness-110' : 'bg-sunken text-muted dark:bg-white/[.04]'}`}>
      {busy ? <Spinner className="h-4 w-4" /> : <ArrowUp className="h-5 w-5" />}
    </button>
  );
}
