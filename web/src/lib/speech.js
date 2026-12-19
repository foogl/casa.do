import { useEffect, useRef, useState } from 'react';

const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const speechSupported = !!SR;

/** Sprache ins Eingabefeld diktieren (Web Speech API). Der Text wird live an den bisherigen Inhalt angehängt. */
export function useSpeech(value, onChange) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const rec = useRef(null);
  const base = useRef('');
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => () => rec.current?.abort?.(), []);

  function stop() { rec.current?.stop?.(); }

  function start() {
    if (!SR) return;
    setError('');
    const r = new SR();
    r.lang = navigator.language?.startsWith('de') ? navigator.language : 'de-DE';
    r.interimResults = true;
    r.continuous = false;
    const cur = latest.current.value.trim();
    base.current = cur ? `${cur} ` : '';
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      latest.current.onChange(base.current + text.trim());
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setError('Mikrofon nicht erlaubt');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') setError('Spracheingabe fehlgeschlagen');
    };
    r.onend = () => { setListening(false); rec.current = null; };
    rec.current = r;
    try { r.start(); setListening(true); } catch { setListening(false); }
  }

  return { supported: speechSupported, listening, error, toggle: () => (listening ? stop() : start()) };
}
