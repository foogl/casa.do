import { useEffect, useState } from 'react';
import { isStandalone } from './push.js';

// Android/Chromium: das Installations-Angebot des Browsers früh abfangen (kommt oft vor dem ersten Rendern)
let deferred = null;
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('pwa-installed', '1'); listeners.forEach((f) => f()); });
}

const ua = () => navigator.userAgent;
/** In der casadu-App (Android, Capacitor) läuft casadu schon als App */
export const isNativeApp = () => typeof navigator !== 'undefined' && /casadu-android|casadu-ios/i.test(navigator.userAgent);
export const isIosDevice = () => /iphone|ipad|ipod/i.test(ua()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(ua());
const isMobile = () => isIosDevice() || isAndroid() || window.matchMedia?.('(pointer: coarse)').matches;
/** Eingebaute Browser von WhatsApp, Instagram, Facebook & Co. können nichts installieren */
const isInApp = () => /FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|TikTok|; wv\)/i.test(ua());

/** Welche Art Hinweis passt: 'prompt' (direkt installierbar), 'ios', 'ios-other', 'firefox', 'inapp' oder null */
export function useInstallHint() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); listeners.add(f); return () => listeners.delete(f); }, []);
  if (typeof window === 'undefined' || isNativeApp() || isStandalone() || localStorage.getItem('pwa-installed')) return { kind: null };
  if (!isMobile()) return { kind: null };
  const until = Number(localStorage.getItem('pwa-hint-later') || 0);
  if (until > Date.now()) return { kind: null };
  let kind = null;
  if (isInApp()) kind = 'inapp';
  else if (deferred) kind = 'prompt';
  else if (isIosDevice()) kind = /CriOS|FxiOS|EdgiOS/i.test(ua()) ? 'ios-other' : 'ios';
  else if (isAndroid() && /firefox/i.test(ua())) kind = 'firefox';
  return {
    kind,
    async install() {
      if (!deferred) return false;
      deferred.prompt();
      const { outcome } = await deferred.userChoice;
      deferred = null; listeners.forEach((f) => f());
      if (outcome === 'accepted') localStorage.setItem('pwa-installed', '1');
      return outcome === 'accepted';
    },
    later() { localStorage.setItem('pwa-hint-later', String(Date.now() + 14 * 86400000)); listeners.forEach((f) => f()); },
  };
}
