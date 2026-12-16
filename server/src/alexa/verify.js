// Prüft, ob eine Anfrage wirklich von Amazon Alexa kommt (Vorgaben für selbst betriebene Skills):
// Zertifikat von Amazons Adresse, gültige Kette bis zu einer bekannten Stammstelle, Signatur über den Rohtext, Zeitstempel.
import crypto, { X509Certificate } from 'node:crypto';
import tls from 'node:tls';

const ALEXA_HOST = 'echo-api.amazon.com';
const TOLERANCE_MS = 150 * 1000;
const cache = new Map(); // Adresse → { key, until }
let roots = null;

export class AlexaVerifyError extends Error {}
const fail = (m) => { throw new AlexaVerifyError(m); };

const trustedRoots = () => {
  roots ||= (tls.getCACertificates?.('default') || tls.rootCertificates).flatMap((pem) => { try { return [new X509Certificate(pem)]; } catch { return []; } });
  return roots;
};
const inDate = (c) => Date.now() >= Date.parse(c.validFrom) && Date.now() <= Date.parse(c.validTo);
const issuedBy = (c, issuer) => c.checkIssued(issuer) && c.verify(issuer.publicKey);

export function checkCertUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return fail('Zertifikatsadresse fehlt'); }
  if (u.protocol !== 'https:' || u.hostname !== 's3.amazonaws.com' || u.port || u.username || u.password || !u.pathname.startsWith('/echo.api/')) fail('Zertifikatsadresse ungültig');
  return u.href;
}

/** Zertifikatskette prüfen; liefert das Alexa-Zertifikat */
export function checkChain(pem) {
  const certs = (String(pem).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || []).slice(0, 10).map((p) => new X509Certificate(p));
  const leaf = certs[0];
  if (!leaf || !leaf.checkHost(ALEXA_HOST, { subject: 'never' })) fail('Zertifikat gehört nicht zu Alexa');
  let cur = leaf;
  for (let i = 0; i < 8; i++) {
    if (!inDate(cur)) fail('Zertifikat abgelaufen');
    if (trustedRoots().some((r) => inDate(r) && (r.fingerprint256 === cur.fingerprint256 || issuedBy(cur, r)))) return leaf;
    const next = certs.find((c) => c !== cur && c.ca && issuedBy(cur, c));
    if (!next) break;
    cur = next;
  }
  return fail('Zertifikatskette nicht vertrauenswürdig');
}

async function publicKey(url) {
  const hit = cache.get(url);
  if (hit && hit.until > Date.now()) return hit.key;
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(4000) });
  if (!r.ok) fail(`Zertifikat nicht abrufbar (${r.status})`);
  const pem = await r.text();
  if (pem.length > 64 * 1024) fail('Zertifikat zu groß');
  const leaf = checkChain(pem);
  if (cache.size >= 20) cache.clear();
  cache.set(url, { key: leaf.publicKey, until: Math.min(Date.now() + 24 * 3600_000, Date.parse(leaf.validTo)) });
  return leaf.publicKey;
}

/** Wirft AlexaVerifyError, wenn etwas nicht stimmt; liefert sonst den gelesenen Inhalt */
export async function verifyAlexaRequest(headers, raw, skillId) {
  const url = checkCertUrl(headers.signaturecertchainurl);
  const signature = String(headers['signature-256'] || '');
  if (!signature || !Buffer.isBuffer(raw)) fail('Signatur fehlt');
  const key = await publicKey(url);
  if (!crypto.verify('RSA-SHA256', raw, key, Buffer.from(signature, 'base64'))) fail('Signatur falsch');
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { fail('Inhalt nicht lesbar'); }
  const t = Date.parse(body?.request?.timestamp);
  if (!(Math.abs(Date.now() - t) <= TOLERANCE_MS)) fail('Zeitstempel zu alt');
  const id = body.context?.System?.application?.applicationId || body.session?.application?.applicationId;
  if (!skillId || id !== skillId) fail('Anderer Skill');
  return body;
}
