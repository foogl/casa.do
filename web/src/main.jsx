import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './index.css';
import './lib/install.js'; // Installations-Angebot des Browsers früh abfangen
import './lib/outbox.js'; // Offline-Warteschlange (Abhaken) früh starten
import { registerSW } from 'virtual:pwa-register';

// Neue Versionen sofort übernehmen: Service Worker regelmäßig und beim Zurückkehren in die App prüfen,
// bei einem Update lädt die Seite automatisch neu (registerType: autoUpdate)
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
    setInterval(check, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
