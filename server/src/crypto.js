import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';

if (!process.env.APP_KEY || process.env.APP_KEY.length < 32) {
  throw new Error('APP_KEY fehlt oder ist zu kurz (mind. 32 Zeichen)');
}
const key = crypto.createHash('sha256').update(process.env.APP_KEY).digest();

authenticator.options = { window: 1, step: 30, digits: 6 };

export function encrypt(text) {
  if (text == null || text === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

export function decrypt(b64) {
  if (!b64) return null;
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export const hashPassword = (pw) => hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (h, pw) => verify(h, pw).catch(() => false);

// Passwort-Regel: mind. 10 Zeichen
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
  if (pw.length > 200) return 'Das Passwort ist zu lang.';
  return null;
}

export async function newTotp(email, issuer) {
  const secret = authenticator.generateSecret(20);
  const otpauth = authenticator.keyuri(email, issuer, secret);
  const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 280 });
  return { secret, otpauth, qr };
}

export function checkTotp(code, secret) {
  if (!/^\d{6}$/.test(String(code || ''))) return false;
  try {
    return authenticator.check(String(code), secret);
  } catch {
    return false;
  }
}

// ---------- Backup-Codes (2FA-Ersatz, einmal nutzbar) ----------
// Ohne leicht verwechselbare Zeichen (0/o, 1/l/i, u/v); 10 Zeichen aus 30 = rund 49 Bit
const RECOVERY_ALPHABET = '23456789abcdefghjkmnpqrstvwxyz';
export function newRecoveryCode() {
  const s = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Prüfsumme eines Backup-Codes (an das Konto gebunden); null, wenn die Form nicht stimmt */
export function recoveryHash(userId, code) {
  const c = String(code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return c.length === 10 ? blind(`recovery:${userId}:${c}`) : null;
}

// ---------- Verschlüsselung aller Inhalte in der Datenbank ----------
// Inhalte (Namen, E-Mails, Aufgaben, Beträge …) werden als "e1.<AES-256-GCM>" gespeichert.
// Für Suchen nach exakten Werten (E-Mail beim Login, Subdomain) gibt es einen
// nicht umkehrbaren "blinden Index" (HMAC mit eigenem, aus APP_KEY abgeleiteten Schlüssel).
export const SEAL_PREFIX = 'e1.';
const blindKey = crypto.createHmac('sha256', process.env.APP_KEY).update('zuhause/blind-index/v1').digest();

/** Beliebigen Wert (Text, Zahl, Liste, Objekt) verschlüsseln; null bleibt null */
export function seal(v) {
  if (v === undefined || v === null) return null;
  return SEAL_PREFIX + encrypt(JSON.stringify(v));
}

/** Gegenstück zu seal(); unverschlüsselte Werte kommen unverändert zurück */
export function unseal(s) {
  if (typeof s !== 'string' || !s.startsWith(SEAL_PREFIX)) return s;
  return JSON.parse(decrypt(s.slice(SEAL_PREFIX.length)));
}

/** Pseudonym für Suchen/Zählen (z. B. E-Mail, IP) – nicht zurückrechenbar */
export function blind(v) {
  if (v === undefined || v === null || v === '') return null;
  return crypto.createHmac('sha256', blindKey).update(String(v).trim().toLowerCase()).digest('hex');
}
