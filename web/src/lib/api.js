export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(path, {
    signal,
    method,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      'X-Requested-With': 'homeapp',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* leer */ }
  if (!res.ok) throw new ApiError(data?.error || `Fehler ${res.status}`, res.status, data);
  return data;
}

export const get = (p) => api(p);
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const put = (p, body = {}) => api(p, { method: 'PUT', body });
export const patch = (p, body = {}) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });

/** Icon-Name (z. B. "proxmox") oder URL -> Bild-URL */
export function iconUrl(icon) {
  if (!icon) return null;
  if (/^https?:\/\//.test(icon)) return icon;
  const name = icon.replace(/\.(png|svg)$/i, '');
  return `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/${name}.svg`;
}

/** Nur relative Pfade oder Adressen der eigenen Domain als Rücksprung erlauben */
export function safeRedirect(rd, baseDomain) {
  if (!rd) return null;
  try {
    const u = new URL(rd, window.location.origin);
    if (u.origin === window.location.origin) return u.pathname + u.search + u.hash;
    if (u.protocol === 'https:' && baseDomain && (u.hostname === baseDomain || u.hostname.endsWith(`.${baseDomain}`))) return u.href;
  } catch { /* ungültig */ }
  return null;
}
