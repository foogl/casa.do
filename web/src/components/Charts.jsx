import { useId, useState } from 'react';

const nice = (max) => {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return Math.ceil(max / p / 0.5) * 0.5 * p;
};

/** Flächendiagramm mit Achsen. data: [{label, value}] */
export function AreaChart({ data, color = 'var(--accent)', height = 180, format = (v) => v, ticks = 4, labelEvery }) {
  const id = useId().replace(/:/g, '');
  const [hover, setHover] = useState(null);
  if (!data?.length) return null;
  const W = 600; const H = height; const L = 46; const B = 22; const T = 8;
  const max = nice(Math.max(...data.map((d) => d.value), 0));
  const x = (i) => L + (i * (W - L - 4)) / Math.max(1, data.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const pts = data.map((d, i) => [x(i), y(d.value)]);
  const line = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H - B} L${L},${H - B} Z`;
  const every = labelEvery || Math.ceil(data.length / 6);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height }} preserveAspectRatio="none"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(data.length - 1, Math.round(((px - L) / (W - L - 4)) * (data.length - 1))))); }}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity=".35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (max / ticks) * i;
          return (
            <g key={i}>
              <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{format(v)}</text>
            </g>
          );
        })}
        <path d={area} fill={`url(#g${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) => (i % every === 0 || i === data.length - 1) && (
          <text key={i} x={x(i)} y={H - 4} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.label}</text>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeOpacity=".4" vectorEffect="non-scaling-stroke" />}
        {hover != null && <circle cx={x(hover)} cy={y(data[hover].value)} r="4" fill={color} stroke="var(--surface)" strokeWidth="2" />}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute top-0 rounded-lg border border-line bg-surface px-2 py-1 text-xs shadow-lg" style={{ left: `${(x(hover) / W) * 100}%`, transform: 'translateX(-50%)' }}>
          <span className="text-muted">{data[hover].label}</span> <b>{format(data[hover].value)}</b>
        </div>
      )}
    </div>
  );
}

/** Schlanke Balken ohne Achsen (für Kennzahl-Karten). data: [{label, value}] */
export function Bars({ data, color = 'var(--accent)', height = 70, highlightLast = false }) {
  if (!data?.length) return null;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-1.5" style={{ height }}>
      {data.map((d, i) => (
        <div key={i} className="flex h-full flex-1 items-end" title={`${d.label}: ${d.value}`}>
          <div className="w-full rounded-full transition-all" style={{ height: `${Math.max(8, (d.value / max) * 100)}%`, background: color, opacity: highlightLast && i !== data.length - 1 ? 0.45 : 1 }} />
        </div>
      ))}
    </div>
  );
}

/** Ringdiagramm. parts: [{label, value, color}] */
export function Donut({ parts, size = 92, stroke = 9 }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  const r = (size - stroke) / 2; const c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--sunken)" strokeWidth={stroke} />
      {parts.filter((p) => p.value > 0).map((p) => {
        const len = (p.value / total) * c;
        const el = <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={p.color} strokeWidth={stroke} strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-off} strokeLinecap="round" />;
        off += len;
        return el;
      })}
    </svg>
  );
}

export function Progress({ value, color = 'var(--success)' }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-sunken">
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  );
}
