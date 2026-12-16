import { useEffect, useState } from 'react';
import { Link2, Mic, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api.js';
import { Alert, CopyButton, Field, Spinner } from './ui.jsx';
import { askDelete } from './Dialog.jsx';

const fmt = (d) => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });

/** Alexa: Skill eintragen (Admin) und das eigene Alexa-Konto per Code verbinden */
export default function AlexaSettings({ admin }) {
  const [data, setData] = useState(null);
  const [skillId, setSkillId] = useState('');
  const [model, setModel] = useState('');
  const [code, setCode] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => get('/api/alexa').then((d) => { setData(d); setSkillId(d.skillId || ''); }).catch((e) => setError(e.message));
  useEffect(() => { load(); if (admin) get('/api/alexa/model').then((m) => setModel(JSON.stringify(m, null, 2))).catch(() => {}); }, [admin]);

  async function run(fn) {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const save = (e) => { e.preventDefault(); run(async () => { await put('/api/alexa', { skillId: skillId.trim() }); await load(); }); };
  const endpoint = `${window.location.origin}/alexa`;

  if (!data) return error ? <Alert>{error}</Alert> : <Spinner className="h-5 w-5 text-muted" />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Sprich mit casadu: „Alexa, sag unser casadu, setz Milch auf die Einkaufsliste“ oder „Alexa, frag unser casadu, was heute ansteht“.
        Wer mit einem verbundenen Echo spricht, handelt mit deinen Rechten und hört auch deine Termine und To-dos.
      </p>
      <Alert>{error}</Alert>
      {admin && (
        <form className="space-y-3" onSubmit={save}>
          <Field label="Skill-ID" hint="Aus der Alexa Developer Console, beginnt mit amzn1.ask.skill."><input className="input" value={skillId} onChange={(e) => setSkillId(e.target.value)} placeholder="amzn1.ask.skill.…" autoComplete="off" spellCheck={false} /></Field>
          <button className="btn-primary" disabled={busy || skillId.trim() === (data.skillId || '')}>Speichern</button>
          <div>
            <span className="label">Adresse für „Endpoint“</span>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 p-3"><code className="min-w-0 flex-1 break-all text-xs">{endpoint}</code><CopyButton text={endpoint} /></div>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 p-3">
            <span className="min-w-0 flex-1 text-sm">Sprachmodell für den „JSON Editor“</span>{model && <CopyButton text={model} />}
          </div>
        </form>
      )}
      {!data.ready ? (!admin && <p className="text-sm text-muted">Alexa ist noch nicht eingerichtet. Das kann ein Admin hier erledigen.</p>) : (
        <>
          {data.links.length > 0 && (
            <div className="card rows overflow-hidden">
              {data.links.map((l) => (
                <div key={l.id} className="flex items-center gap-3 p-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Mic className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">Alexa-Konto</div>
                    <div className="text-xs text-muted">verbunden am {fmt(l.createdAt)}{l.lastUsed ? ` · zuletzt genutzt ${fmt(l.lastUsed)}` : ''}</div>
                  </div>
                  <button type="button" className="rounded-full p-2 text-muted hover:bg-danger/10 hover:text-danger" title="Trennen" onClick={async () => { if (await askDelete('Alexa-Konto trennen?', 'Alexa kann dann nicht mehr auf casadu zugreifen.', 'Trennen')) run(async () => { await del(`/api/alexa/links/${l.id}`); await load(); }); }}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
          {code ? (
            <div className="rounded-xl border border-line bg-surface-2 p-4 text-center">
              <div className="text-sm text-muted">Sag „Alexa, öffne unser casadu“ und dann:</div>
              <div className="mt-2 text-sm">„Verbinde mit Code“</div>
              <div className="my-1 font-mono text-3xl font-semibold tracking-[0.25em]">{code.code}</div>
              <div className="text-xs text-muted">Ziffern einzeln sprechen. Der Code gilt {code.minutes} Minuten und nur einmal.</div>
              <button type="button" className="btn-ghost mt-3" onClick={() => { setCode(null); load(); }}>Fertig</button>
            </div>
          ) : (
            <button type="button" className="btn-add" disabled={busy} onClick={() => run(async () => setCode(await post('/api/alexa/code')))}><Link2 className="h-4 w-4" /> Alexa verbinden</button>
          )}
        </>
      )}
    </div>
  );
}
