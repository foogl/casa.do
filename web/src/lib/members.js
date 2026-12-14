import { useEffect, useState } from 'react';
import { get } from './api.js';

let cache = null;
export function useMembers() {
  const [m, setM] = useState(cache || []);
  useEffect(() => {
    get('/api/members').then((d) => { cache = d; setM(d); }).catch(() => {});
  }, []);
  return m;
}

export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const euro = (n) => Number(n || 0).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
