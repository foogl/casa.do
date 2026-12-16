// Sprache ↔ Daten: Datumsangaben von Alexa lesen, Einkäufe zerlegen, Einträge wiederfinden, Antworten formulieren
import { GROCERIES } from '../groceries.js';

const TZ = process.env.TZ || 'Europe/Berlin';
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: TZ });
export const plusDays = (day, n) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** AMAZON.DATE → { from, days }; null = nicht verstanden. Beispiele: 2026-12-24, 2026-W52, 2026-W52-WE, 2026-12 */
export function parseDate(v) {
  const s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { from: s, days: 1 };
  let m = s.match(/^(\d{4})-W(\d{1,2})(-WE)?$/);
  if (m) {
    const jan4 = `${m[1]}-01-04`;
    const monday = plusDays(jan4, -((new Date(`${jan4}T12:00:00Z`).getUTCDay() + 6) % 7) + (Number(m[2]) - 1) * 7);
    return m[3] ? { from: plusDays(monday, 5), days: 2 } : { from: monday, days: 7 };
  }
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m) return { from: `${s}-01`, days: new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate() };
  return null;
}

/** "heute", "morgen", "am Freitag" (nächste 6 Tage) oder "am Freitag, 25. Dezember" */
export function sayDay(day) {
  const diff = Math.round((new Date(`${day}T12:00:00Z`) - new Date(`${today()}T12:00:00Z`)) / 86400000);
  if (diff >= 0 && diff <= 2) return ['heute', 'morgen', 'übermorgen'][diff];
  if (diff === -1) return 'gestern';
  const d = new Date(`${day}T12:00:00Z`);
  const wd = d.toLocaleDateString('de-DE', { weekday: 'long', timeZone: 'UTC' });
  return diff > 0 && diff < 7 ? `am ${wd}` : `am ${wd}, ${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`;
}
export function sayTime(date) {
  const [h, m] = new Date(date).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).split(':').map(Number);
  return `${h} Uhr${m ? ` ${m}` : ''}`;
}
export const localDay = (date) => new Date(date).toLocaleDateString('sv-SE', { timeZone: TZ });
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "a, b und c"; bei langen Listen "… und 5 weitere" */
export function enumerate(list, max = 12) {
  const rest = list.length - max;
  const l = rest > 1 ? [...list.slice(0, max), `${rest} weitere`] : list;
  return l.length < 2 ? l[0] || '' : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`;
}

// ---- Einkauf ----
const NUM = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12 };
const UNIT = {
  liter: 'l', l: 'l', milliliter: 'ml', ml: 'ml', gramm: 'g', g: 'g', kilo: 'kg', kilogramm: 'kg', kg: 'kg', packung: 'Packung', packungen: 'Packungen', päckchen: 'Päckchen', flasche: 'Flasche', flaschen: 'Flaschen',
  dose: 'Dose', dosen: 'Dosen', becher: 'Becher', glas: 'Glas', gläser: 'Gläser', stück: 'Stück', bund: 'Bund', kasten: 'Kasten', kästen: 'Kästen', beutel: 'Beutel', tüte: 'Tüte', tüten: 'Tüten', tafel: 'Tafel', tafeln: 'Tafeln', kiste: 'Kiste', kisten: 'Kisten',
};
const known = new Map(GROCERIES.map((g) => [g.name.toLowerCase(), g.name]));

/** Menge am Anfang lesen: ["zwei","liter","milch"] → { quantity: "2 l", used: 2 } */
function readQuantity(t) {
  const n = /^\d+([.,]\d+)?$/.test(t[0] || '') ? t[0].replace('.', ',') : NUM[t[0]];
  if (!n || t.length < 2) return { quantity: '', used: 0 };
  const unit = UNIT[t[1]];
  if (unit && t.length > 2) return { quantity: `${n} ${unit}`, used: 2 };
  return { quantity: String(n) === '1' ? '' : String(n), used: 1 };
}

/** "zwei liter milch eier und brot" → [{Milch, 2 l}, {Eier}, {Brot}]. Alexa liefert keine Kommas, deshalb hilft die Lebensmittel-Liste beim Trennen. */
export function parseItems(spoken, own = []) {
  const names = own.length ? new Map([...own.map((n) => [n.toLowerCase(), n]), ...known]) : known;
  const out = [];
  for (const part of String(spoken || '').toLowerCase().split(/\s*,\s*|\s+(?:und|sowie|plus)\s+/)) {
    const t = part.replace(/^(?:(?:bitte|noch|mal|auch|und|in casadu)\s+)+/, '').replace(/\s+bitte$/, '').split(/\s+/).filter(Boolean);
    if (!t.length) continue;
    const found = [];
    for (let i = 0; i < t.length;) {
      const { quantity, used } = readQuantity(t.slice(i));
      let len = Math.min(4, t.length - i - used);
      while (len > 0 && !names.has(t.slice(i + used, i + used + len).join(' '))) len--;
      if (!len) { found.length = 0; break; }
      found.push({ name: names.get(t.slice(i + used, i + used + len).join(' ')), quantity });
      i += used + len;
    }
    if (found.length) { out.push(...found); continue; }
    const { quantity, used } = readQuantity(t);
    out.push({ name: cap(t.slice(used).join(' ')), quantity });
  }
  return out.slice(0, 30);
}

// ---- Einträge wiederfinden ----
const FILL = new Set(['der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'mein', 'meine', 'meinen', 'bitte', 'aufgabe', 'im', 'in', 'am', 'zu', 'und']);
const words = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
const core = (s) => { const w = words(s); const c = w.filter((x) => !FILL.has(x)); return c.length ? c : w; };

/** Anzahl abweichender Buchstaben (Levenshtein) */
function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Beste Treffer zu etwas Gesprochenem: genau gleich, sonst alle gesprochenen Wörter kommen (als Wortanfang) im Titel vor, sonst kleine Hörfehler ("staub saugen" → Staubsaugen) */
export function findMatches(spoken, list, title) {
  const s = core(spoken);
  if (!s.length) return [];
  const exact = list.filter((x) => core(title(x)).join(' ') === s.join(' '));
  if (exact.length) return exact;
  const part = list.filter((x) => { const w = core(title(x)); return s.every((a) => w.some((b) => b.startsWith(a) || (b.length >= 4 && a.startsWith(b)))); });
  if (part.length) return part;
  const joined = s.join('');
  const near = list.map((x) => ({ x, d: distance(joined, core(title(x)).join('')) })).filter(({ d }) => d <= Math.floor(joined.length / 5));
  const best = Math.min(...near.map((n) => n.d));
  return near.filter((n) => n.d === best).map((n) => n.x);
}
