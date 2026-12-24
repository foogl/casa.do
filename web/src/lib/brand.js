// Eigenes Logo (erzeugt von web/brand/logo.py, Regeln in DESIGN.md). Neue Fassung = neuer Ordner, damit kein Browser das alte Bild behält.
const DIR = '/brand/v2';

export const LOGO = `${DIR}/do.svg`;

const FAMILY = { 'casa.do': 'do', 'casa.doc': 'doc', 'casa.alarm': 'alarm', 'usb-sicherung': 'sicherung' };

/** Logo der eigenen casa-Apps für Kacheln, erkannt am Namen; sonst null */
export function brandIcon(name) {
  const f = FAMILY[(name || '').trim().toLowerCase()];
  return f ? `${DIR}/${f}.svg` : null;
}
