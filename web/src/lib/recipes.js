// Mengen umrechnen und Rezepte suchen (Rezepte, Essensplan)
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const NUM = String.raw`\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔])?|[½¼¾⅓⅔⅛]`;

function parseNum(t) {
  const x = t.replace(/\s+/g, '');
  if (x.includes('/')) { const [a, b] = x.split('/').map(Number); return b ? a / b : NaN; }
  const frac = x.match(/[½¼¾⅓⅔⅛]$/);
  const base = frac ? x.slice(0, -1) : x;
  return (base ? parseFloat(base.replace(',', '.')) : 0) + (frac ? FRACTIONS[frac[0]] : 0);
}

function fmtNum(n) {
  if (n >= 20) return String(Math.round(n));
  const r = Math.round(n * 10) / 10;
  if (Math.abs(r - 0.5) < 0.01) return '½';
  if (Math.abs(r - 0.3) < 0.04 && Math.abs(n - 1 / 3) < 0.02) return '⅓';
  if (Math.abs(n - 0.25) < 0.01) return '¼';
  return String(r).replace('.', ',');
}

/** Menge umrechnen: "200", "1/2", "1,5", "1-2" */
export function scale(amount, factor) {
  if (factor === 1 || amount == null) return amount;
  const s = String(amount);
  const m = s.match(new RegExp(`^\\s*(${NUM})(?:\\s*-\\s*(${NUM}))?\\s*$`));
  if (!m) return amount;
  const a = parseNum(m[1]);
  if (!Number.isFinite(a)) return amount;
  return m[2] ? `${fmtNum(a * factor)}-${fmtNum(parseNum(m[2]) * factor)}` : fmtNum(a * factor);
}

const UNITS = 'kg|g|mg|ml|cl|dl|l|Liter|Gramm|EL|TL|Esslöffel|Teelöffel|Msp\\.?|Prisen?|Stück|Stk\\.?|Becher|Dosen?|Pck\\.?|Päckchen|Packungen?|Bund|Zehen?|Scheiben?|Tassen?|Gläser|Glas|Handvoll|Würfel|Zweige?|Blätter|Blatt|Knollen?|Stangen?|Köpfe?|Kopf';

/** Mengen im Zubereitungstext umrechnen. Liefert Teile [{ t, scaled }] für die Anzeige */
export function scaleText(text, factor, ingredients) {
  if (factor === 1 || !text) return [{ t: text, scaled: false }];
  const words = [...new Set(ingredients.flatMap((i) => i.name.split(/[\s,()-]+/)).filter((w) => w.length >= 3).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))];
  const after = `(?:${UNITS})\\b${words.length ? `|(?:${words.join('|')})` : ''}`;
  const re = new RegExp(`(?<![\\d,./])(${NUM})(?:\\s*-\\s*(${NUM}))?(?=\\s*(?:${after}))`, 'gi');
  const out = []; let last = 0;
  for (const m of text.matchAll(re)) {
    out.push({ t: text.slice(last, m.index), scaled: false });
    out.push({ t: scale(m[0], factor), scaled: true });
    last = m.index + m[0].length;
  }
  out.push({ t: text.slice(last), scaled: false });
  return out;
}

// ---- Suche: jedes Wort einzeln, egal in welcher Reihenfolge; Titel, Schlagworte, Zutaten, Beschreibung, Schritte ----
const norm = (t) => String(t || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// ein paar gleichbedeutende Wörter (Suchwörter in normalisierter Form)
const SYNONYMS = { sosse: ['sosse', 'sauce'], sauce: ['sauce', 'sosse'], sossen: ['sosse', 'sauce'], hahnchen: ['hahnchen', 'huhn', 'chicken'], chicken: ['chicken', 'hahnchen'], pasta: ['pasta', 'nudel', 'spaghetti'], nudeln: ['nudel', 'pasta', 'spaghetti'] };
// einfache Wortstämme, damit z. B. "Dressings", "Zwiebeln" oder "Nudel" trotzdem passen
const stem = (w) => (w.length >= 5 ? w.replace(/(en|er|e|n|s)$/, '') : w);

export function matchRecipe(r, query) {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return 0;
  const title = norm(r.title);
  const rest = norm([r.tags.join(' '), r.ingredients.map((i) => i.name).join(' '), r.description, r.steps.join(' ')].join(' '));
  const all = `${title} ${rest}`;
  const glued = all.replace(/ /g, ''); // "Joghurtdressing" findet auch "Joghurt Dressing" und umgekehrt
  const hit = (w) => { const st = stem(w); return title.includes(st) ? 3 : all.includes(st) || glued.includes(st) ? 1 : 0; };
  let score = 0;
  for (const w of words) {
    let best = Math.max(...(SYNONYMS[w] || [w]).map(hit));
    // zusammengeschriebene Suche ("joghurtdressing") in zwei Teile zerlegen
    for (let i = 3; !best && i <= w.length - 3; i++) if (hit(w.slice(0, i)) && hit(w.slice(i))) best = 1;
    if (!best) return null;
    score += best;
  }
  if (title.includes(norm(query))) score += 5;
  return score;
}
