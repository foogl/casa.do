import { useEffect, useState } from 'react';

const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function applyTheme(mode) {
  const dark = mode === 'dark' || (mode === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#13141b' : '#f4f5f8');
  return dark;
}

/** 'system' | 'light' | 'dark' – gespeichert pro Gerät */
export function useTheme() {
  const [mode, setModeState] = useState(() => localStorage.getItem('theme') || 'system');
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    setDark(applyTheme(mode));
    if (mode !== 'system') return undefined;
    const m = media();
    const on = () => setDark(applyTheme('system'));
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [mode]);
  // mehrere Stellen nutzen den Hook (Layout + Profil): bei Änderung alle mitziehen
  useEffect(() => {
    const on = () => setModeState(localStorage.getItem('theme') || 'system');
    window.addEventListener('casadu-theme', on);
    return () => window.removeEventListener('casadu-theme', on);
  }, []);
  const setMode = (m) => { localStorage.setItem('theme', m); setModeState(m); window.dispatchEvent(new Event('casadu-theme')); };
  return { mode, setMode, dark, toggle: () => setMode(dark ? 'light' : 'dark') };
}
