import dns from 'node:dns/promises';
import net from 'node:net';

// Abrufe externer Adressen (Kalender-Abos, Rezept-Seiten).
// Gesperrt: Loopback, Link-Local (Cloud-Metadaten) und unspezifizierte Adressen.
function blockedIp(ip) {
  if (net.isIPv4(ip)) {
    return ip.startsWith('127.') || ip.startsWith('169.254.') || ip.startsWith('0.') || ip === '255.255.255.255';
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fe80:') || v.startsWith('::ffff:127.');
}

export async function assertFetchable(rawUrl) {
  let u;
  try { u = new URL(rawUrl.replace(/^webcals?:\/\//i, 'https://')); } catch { throw new Error('Ungültige Adresse'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Nur http(s)-Adressen');
  if (u.hostname === 'localhost') throw new Error('Diese Adresse ist nicht erlaubt');
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
  if (addrs.some((a) => blockedIp(a.address))) throw new Error('Diese Adresse ist nicht erlaubt');
  return u;
}

/** fetch mit Zeitlimit und Größenbegrenzung; liefert Text */
export async function fetchText(rawUrl, { headers = {}, maxBytes = 8 * 1024 * 1024, timeoutMs = 20000 } = {}) {
  const u = await assertFetchable(rawUrl);
  const res = await fetch(u, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Casadu/1.0)', Accept: '*/*', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Abruf fehlgeschlagen (${res.status})`);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) { reader.cancel(); throw new Error('Antwort zu groß'); }
    chunks.push(value);
  }
  return { text: Buffer.concat(chunks).toString('utf8'), contentType: res.headers.get('content-type') || '', url: res.url };
}
