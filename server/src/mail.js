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
  return `<!doctype html><html><body style="margin:0;background:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:32px 20px">
    <div style="background:#1e293b;border-radius:20px;padding:32px;color:#e2e8f0">
      <div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#a5b4fc;margin-bottom:8px">casa.do</div>
      <h1 style="margin:0 0 16px;font-size:22px;color:#fff">${title}</h1>
      ${bodyHtml}
    </div>
  </div></body></html>`;
}

export function mailButton(href, label) {
  return `<p style="margin:24px 0"><a href="${href}" style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:600">${label}</a></p>
  <p style="font-size:12px;color:#94a3b8;word-break:break-all">Falls der Knopf nicht geht: ${href}</p>`;
}
