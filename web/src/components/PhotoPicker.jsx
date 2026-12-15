import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { api, del } from '../lib/api.js';
import { Avatar, Spinner, squarePhoto } from './ui.jsx';

/** Profilfoto antippen -> Foto wählen/aufnehmen; wird quadratisch verkleinert und verschlüsselt gespeichert */
export default function PhotoPicker({ person, size = 'h-14 w-14 text-lg', onChange, showRemove = true }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function pick(file) {
    setBusy(true); setError('');
    try {
      const image = await squarePhoto(file);
      const r = await api(`/api/users/${person.id}/avatar`, { method: 'PUT', body: { image } });
      onChange?.(r.photo);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => ref.current?.click()} className="group relative shrink-0 rounded-full" title="Foto ändern">
        <Avatar name={person.name} color={person.color} photo={person.photo} size={size} />
        <span className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full bg-accent text-white shadow ring-2 ring-surface">{busy ? <Spinner className="h-3 w-3" /> : <Camera className="h-3.5 w-3.5" />}</span>
      </button>
      <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
      {showRemove && person.photo && <button type="button" className="rounded-full p-1.5 text-muted hover:text-danger" title="Foto entfernen" onClick={async () => { await del(`/api/users/${person.id}/avatar`); onChange?.(null); }}><Trash2 className="h-4 w-4" /></button>}
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
}
