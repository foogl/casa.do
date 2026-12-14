import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, put } from './api.js';
import { useLive } from './live.js';

/**
 * Persönliche Oberfläche (pro Person in der Datenbank):
 *  nav:   [{ key: '/aufgaben' | 'list:<id>', hidden }]  – Reihenfolge, ausgeblendete Einträge, verknüpfte Listen
 *  tiles: ['list:<id>', …]                               – Listen als Kachel auf dem Dashboard
 */
const Ctx = createContext(null);

export function useUiPrefsState() {
  const [prefs, setPrefs] = useState({});
  const [lists, setLists] = useState([]);
  const loadLists = useCallback(() => get('/api/shopping').then((d) => setLists(d.lists)).catch(() => {}), []);
  useEffect(() => { get('/api/me/ui').then(setPrefs).catch(() => {}); loadLists(); }, [loadLists]);
  useLive('shopping', loadLists);
  const save = useCallback(async (patch) => {
    setPrefs((p) => ({ ...p, ...patch }));
    try { setPrefs(await put('/api/me/ui', patch)); } catch { /* bleibt lokal bis zum nächsten Laden */ }
  }, []);
  return { prefs, lists, save, reloadLists: loadLists };
}

export const UiPrefsProvider = ({ value, children }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>;
export const useUiPrefs = () => useContext(Ctx) || { prefs: {}, lists: [], save: async () => {}, reloadLists: () => {} };

/** Navigation in persönlicher Reihenfolge: base = feste Bereiche, Listen nur wenn verknüpft und sichtbar */
export function orderedNav(base, lists, prefs) {
  const saved = Array.isArray(prefs?.nav) ? prefs.nav : [];
  const byKey = new Map(base.map((b) => [b.to, b]));
  const out = [];
  const seen = new Set();
  for (const { key, hidden } of saved) {
    if (seen.has(key)) continue;
    if (key.startsWith('list:')) {
      const l = lists.find((x) => x.id === key.slice(5));
      if (l) { out.push({ key, list: l, hidden: !!hidden }); seen.add(key); }
    } else if (byKey.has(key)) { out.push({ key, ...byKey.get(key), hidden: !!hidden }); seen.add(key); }
  }
  for (const b of base) if (!seen.has(b.to)) out.push({ key: b.to, ...b, hidden: false });
  return out;
}

/** Liste in die Navigation bzw. aufs Dashboard legen/entfernen */
export function toggleNavList(prefs, base, lists, id, on) {
  const cur = orderedNav(base, lists, prefs).map(({ key, hidden }) => ({ key, hidden }));
  const key = `list:${id}`;
  const without = cur.filter((x) => x.key !== key);
  if (!on) return without;
  // direkt hinter „Einkauf“ einsortieren
  const i = without.findIndex((x) => x.key === '/einkauf');
  without.splice(i < 0 ? without.length : i + 1, 0, { key, hidden: false });
  return without;
}
export const hasNavList = (prefs, id) => (prefs?.nav || []).some((x) => x.key === `list:${id}`);
export const hasTile = (prefs, id) => (prefs?.tiles || []).includes(`list:${id}`);
export const toggleTile = (prefs, id, on) => {
  const t = (prefs?.tiles || []).filter((x) => x !== `list:${id}`);
  return on ? [...t, `list:${id}`] : t;
};
