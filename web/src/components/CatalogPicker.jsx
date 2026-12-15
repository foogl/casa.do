import { useState } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import { CATALOG, targetFor } from '../lib/catalog.js';
import { iconUrl } from '../lib/api.js';
import { Field } from './ui.jsx';

/** Auswahl aus bekannten Diensten; fragt nur noch nach IP/Hostname. */
export default function CatalogPicker({ onPick, onCustom, baseDomain }) {
  const [search, setSearch] = useState('');
  const [entry, setEntry] = useState(null);
  const [host, setHost] = useState('');
  const [port, setPort] = useState('');

  if (entry) {
    return (
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        const p = Number(port) || entry.port;
        onPick({ name: entry.name, icon: entry.icon, subdomain: entry.subdomain, description: entry.description, access: entry.access, targetUrl: targetFor({ ...entry, port: p }, host.trim()), tlsInsecure: true, showTile: true });
      }}>
        <button type="button" className="flex items-center gap-2 text-sm text-muted" onClick={() => setEntry(null)}><ArrowLeft className="h-4 w-4" /> <img src={iconUrl(entry.icon)} alt="" className="h-5 w-5" /> {entry.name}</button>
        <div className="grid grid-cols-[1fr_100px] gap-3">
          <Field label="IP-Adresse oder Hostname im Heimnetz"><input className="input" required autoFocus placeholder="192.168.1.10" value={host} onChange={(e) => setHost(e.target.value)} /></Field>
          <Field label="Port"><input className="input" inputMode="numeric" placeholder={String(entry.port)} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} /></Field>
        </div>
        <p className="text-xs text-muted">Wird erreichbar unter https://{entry.subdomain}.{baseDomain || 'deine-domain'} – Adresse und Zugriff kannst du danach noch ändern.</p>
        <button className="btn-primary w-full">Übernehmen</button>
      </form>
    );
  }

  const s = search.toLowerCase();
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-full border border-line bg-surface-2 px-4"><Search className="h-4 w-4 text-muted" /><input className="w-full bg-transparent py-2.5 outline-none" placeholder="Dienst suchen …" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <div className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
        {CATALOG.filter((c) => !s || c.name.toLowerCase().includes(s)).map((c) => (
          <button type="button" key={c.name} onClick={() => setEntry(c)} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line p-3 text-xs font-medium hover:bg-sunken">
            <img src={iconUrl(c.icon)} alt="" className="h-8 w-8" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} />
            <span className="text-center leading-tight">{c.name}</span>
          </button>
        ))}
      </div>
      {onCustom && <button type="button" className="btn-ghost w-full" onClick={onCustom}>Anderer Dienst (eigene Angaben)</button>}
    </div>
  );
}
