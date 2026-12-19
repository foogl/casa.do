import { useEffect, useRef, useState } from 'react';
import { isNativeApp } from './install.js';

const LANG = 'de-DE';
const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

// In der Android-App kann die eingebettete Ansicht keine Web-Spracherkennung: dort hilft die App selbst (ab App 1.1.9)
const native = () => (isNativeApp() && window.Capacitor?.isNativePlatform?.() && window.Capacitor?.isPluginAvailable?.('CasaduSpeech')
  ? window.Capacitor.Plugins.CasaduSpeech : null);

export const speechSupported = () => (isNativeApp() ? !!native() : !!SR);

function errorText(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'Mikrofon nicht erlaubt';
  if (code === 'network') return 'Spracheingabe braucht Internet';
  if (code === 'no-speech' || code === 'aborted') return '';
  return 'Spracheingabe fehlgeschlagen';
}

/** Sprache ins Eingabefeld diktieren. Der Text wird live an den bisherigen Inhalt angehängt; erneutes toggle beendet. */
export function useSpeech(value, onChange) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [supported] = useState(speechSupported);
  const rec = useRef(null);
  const base = useRef('');
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  useEffect(() => () => rec.current?.abort?.(), []);

  const write = (text) => latest.current.onChange(base.current + text.trim());

  function begin() {
    setError('');
    const cur = (latest.current.value || '').trim();
    base.current = cur ? `${cur} ` : '';
  }

  async function startNative(plugin) {
    begin();
    const handles = [];
    const me = {};
    const cleanup = () => {
      handles.forEach((h) => h.remove?.());
      if (rec.current === me) { rec.current = null; setListening(false); }
    };
    me.stop = () => { plugin.stop().catch(() => {}); setTimeout(cleanup, 4000); };
    me.abort = () => { me.stop(); cleanup(); };
    rec.current = me;
    setListening(true);
    try {
      const on = async (ev, fn) => handles.push(await plugin.addListener(ev, fn));
      await on('partial', (e) => write(e.text || ''));
      await on('final', (e) => write(e.text || ''));
      await on('error', (e) => setError(errorText(e.error)));
      await on('end', cleanup);
      await plugin.start({ lang: LANG });
    } catch (e) {
      setError(errorText(e?.code || 'failed') || 'Spracheingabe fehlgeschlagen');
      cleanup();
    }
  }

  function startWeb() {
    begin();
    const r = new SR();
    r.lang = LANG;
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      write(text);
    };
    r.onerror = (e) => setError(errorText(e.error));
    r.onend = () => { if (rec.current === r) { rec.current = null; setListening(false); } };
    rec.current = r;
    try { r.start(); setListening(true); } catch { rec.current = null; setListening(false); }
  }

  function toggle() {
    if (rec.current) { rec.current.stop(); return; }
    const plugin = native();
    if (plugin) startNative(plugin);
    else if (SR && !isNativeApp()) startWeb();
  }

  return { supported, listening, error, toggle };
}
