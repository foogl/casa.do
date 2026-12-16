import { get, post } from './api.js';
import { isNativeApp } from './install.js';

// In der Android-App gibt es kein Web Push in der eingebetteten Ansicht: dort meldet die App das Gerät selbst an (ab 1.1.8)
const native = () => (isNativeApp() ? window.Capacitor?.Plugins?.CasaduPush : null);
const hasNative = () => !!window.Capacitor?.isPluginAvailable?.('CasaduPush');
export const needsAppUpdate = () => isNativeApp() && !hasNative();

export const pushSupported = () => (isNativeApp() ? hasNative() : webPush());
const webPush = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

function keyToBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iphone/i.test(ua) ? 'iPhone' : /ipad/i.test(ua) ? 'iPad' : /android/i.test(ua) ? 'Android' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : /linux/i.test(ua) ? 'Linux' : 'Gerät';
  const br = /edg\//i.test(ua) ? 'Edge' : /firefox/i.test(ua) ? 'Firefox' : /chrome|crios/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : '';
  return `${os}${br ? ` · ${br}` : ''}${isStandalone() ? ' (App)' : ''}`;
}

export async function currentSubscription() {
  if (!pushSupported()) return null;
  if (native()) { const s = await native().getState(); return s.active ? s : null; }
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Fragt nach Erlaubnis und meldet dieses Gerät an. */
export async function enablePush() {
  if (!pushSupported()) throw new Error('Dieser Browser unterstützt keine Benachrichtigungen.');
  if (native()) return native().enable();
  if (isIos() && !isStandalone()) throw new Error('Auf dem iPhone zuerst über „Teilen → Zum Home-Bildschirm“ installieren und die App von dort öffnen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt. Das lässt sich in den Einstellungen des Handys/Browsers ändern.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await get('/api/push');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) });
  await post('/api/push/subscribe', { subscription: sub.toJSON(), device: deviceLabel() });
  return sub;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  if (native()) { await native().disable(); return; }
  await post('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}
