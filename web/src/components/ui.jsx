import { useEffect, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, Check, Copy, Loader2, Pencil, Trash2, X } from 'lucide-react';

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin ${className}`} />;
}

export function FullScreenSpinner() {
  return <div className="grid min-h-screen place-items-center"><Spinner className="h-8 w-8 text-accent" /></div>;
}

export function Alert({ children, tone = 'error' }) {
  if (!children) return null;
  const tones = {
    error: 'bg-danger/10 text-danger border-danger/20',
    success: 'bg-success/10 text-success border-success/20',
    info: 'bg-accent-soft text-accent border-accent/20',
  };
  const Icon = tone === 'success' ? Check : AlertCircle;
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function CopyButton({ text, label = 'Kopieren' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost !px-3 !py-2"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); } catch { /* ignore */ }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      {done ? 'Kopiert' : label}
    </button>
  );
}

export function Modal({ open, onClose, title, actions, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/55 backdrop-blur-[2px] sm:items-center" onClick={onClose}>
      {/* Am Handy volle Höhe: der Eintrag wird immer komplett gezeigt wie bei Rezepten, nicht nur ein Streifen unten */}
      <div className="card h-dvh w-full max-w-lg overflow-y-auto !rounded-none border-0 p-5 shadow-2xl sm:h-auto sm:max-h-[92vh] sm:!rounded-2xl sm:border sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-lg font-semibold">{title}</h2>
          <div className="btn-group">
            {actions}
            <button className="icon-btn" onClick={onClose} aria-label="Schließen"><X className="h-4 w-4" /></button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 rounded-2xl py-2 text-left">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <Switch checked={checked} />
    </button>
  );
}

export function Switch({ checked }) {
  return (
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-sunken ring-1 ring-line'}`}>
      <span className={`absolute top-1 h-4 w-4 rounded-full bg-surface shadow transition ${checked ? 'left-6' : 'left-1'}`} />
    </span>
  );
}

/** Seitenkopf wie im Dashboard: Titel, Pfad darunter, Aktionen rechts */
export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        <p className="mt-0.5 truncate text-sm text-muted">Start <span className="mx-1">·</span> {subtitle || title}</p>
      </div>
      {action && <div className="btn-group">{action}</div>}
    </div>
  );
}

/** Veränderung in Prozent als kleines Abzeichen (grün = gut) */
export function Trend({ value, invert = false }) {
  if (value == null || !Number.isFinite(value)) return null;
  const good = invert ? value <= 0 : value >= 0;
  const Arrow = value >= 0 ? ArrowUp : ArrowDown;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold ${good ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'}`}>
      <Arrow className="h-3 w-3" strokeWidth={2.5} />{Math.abs(value).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %
    </span>
  );
}

export function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className="card grid place-items-center gap-1 p-10 text-center">
      {Icon && <span className="mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent"><Icon className="h-6 w-6" /></span>}
      <p className="font-semibold">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {children}
    </div>
  );
}

export function Avatar({ name, color, photo, size = 'h-9 w-9 text-sm' }) {
  const initials = (name || '?').split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  if (photo) return <img src={photo} alt={name || ''} className={`shrink-0 rounded-full object-cover ${size}`} style={{ boxShadow: `0 0 0 2px ${color || '#6366f1'}` }} />;
  return <span className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${size}`} style={{ background: color || '#6366f1' }}>{initials}</span>;
}

/** Foto quadratisch zuschneiden und verkleinern (JPEG, 320 px) */
export function squarePhoto(file, px = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.width, img.height);
      const c = document.createElement('canvas');
      c.width = px; c.height = px;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, px, px);
      resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
    img.src = URL.createObjectURL(file);
  });
}

/** Reiter wie im Dashboard (segmentiert) */
export function Tabs({ value, onChange, tabs, className = 'mb-5' }) {
  return (
    <div className={`flex gap-1 rounded-full border border-line bg-surface p-1 text-sm ${className}`}>
      {tabs.map(([k, l, badge]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-2 font-medium transition ${value === k ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink'}`}>
          {l}{badge ? <span className="rounded-md bg-danger/15 px-1.5 text-[11px] font-semibold text-danger">{badge}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Kleine Auswahl-Chips (Filter, Zeitraum) */
export function Chips({ value, onChange, options }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([k, l]) => <button key={k} type="button" onClick={() => onChange(k)} className={`pill ${value === k ? 'pill-on' : ''}`}>{l}</button>)}
    </div>
  );
}

/** Stift oben neben dem X: von der Leseansicht in den Bearbeiten-Modus */
export function EditButton({ onClick }) {
  return <button type="button" className="icon-btn" onClick={onClick} title="Bearbeiten" aria-label="Bearbeiten"><Pencil className="h-4 w-4" /></button>;
}

/** Papierkorb oben rechts, neben Stift bzw. X: in Lese- und Bearbeiten-Ansicht gleich */
export function DeleteButton({ onClick, label = 'Löschen' }) {
  return <button type="button" className="icon-btn !text-danger" onClick={onClick} title={label} aria-label={label}><Trash2 className="h-4 w-4" /></button>;
}

/** Eine Zeile in einer Leseansicht: Symbol links, Inhalt rechts */
export function DetailRow({ icon: Icon, children }) {
  if (!children) return null;
  return (
    <div className="flex items-start gap-3 py-2.5 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
