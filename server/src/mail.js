import nodemailer from 'nodemailer';
import { getSetting } from './settings.js';
import { decrypt } from './crypto.js';

export async function smtpConfigured() {
  const s = await getSetting('smtp');
  return !!(s && s.host && s.from);
}

function transportFrom(s, pass) {
  return nodemailer.createTransport({
    host: s.host,
    port: Number(s.port) || 587,
    secure: Number(s.port) === 465,
    auth: s.user ? { user: s.user, pass } : undefined,
    connectionTimeout: 10000,
  });
}

/** Versendet eine Mail mit den gespeicherten (oder übergebenen) SMTP-Daten. */
export async function sendMail({ to, subject, html, text }, override = null) {
  let s = override;
  let pass = override?.pass;
  if (!s) {
    s = await getSetting('smtp');
    if (!s?.host) throw new Error('Kein Mail-Versand eingerichtet');
    pass = decrypt(s.pass_enc);
  }
  const t = transportFrom(s, pass);
  await t.sendMail({ from: s.from, to, subject, html, text });
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mailLayout(title, bodyHtml) {
  return `<!doctype html><html><body style="margin:0;background:#13141b;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px">
    <div style="background:#1c1d26;border-radius:16px;padding:32px;color:#eceef4">
      <div style="font-size:20px;font-weight:700;letter-spacing:-.035em;color:#eceef4;margin-bottom:16px">casa<span style="color:#48abff">.</span>do</div>
      <h1 style="margin:0 0 16px;font-size:22px;color:#fff">${title}</h1>
      ${bodyHtml}
    </div>
  </div></body></html>`;
}

export function mailButton(href, label) {
  return `<p style="margin:24px 0"><a href="${href}" style="display:inline-block;background:#1f8ef1;color:#fff;text-decoration:none;padding:12px 22px;border-radius:20px;font-weight:600">${label}</a></p>
  <p style="font-size:12px;color:#8b90a3;word-break:break-all">Falls der Knopf nicht geht: ${href}</p>`;
}
