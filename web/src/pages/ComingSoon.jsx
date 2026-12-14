import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { MODULES } from '../lib/modules.js';

export default function ComingSoon() {
  const { module } = useParams();
  const m = MODULES.find((x) => x.id === module);
  if (!m) return <Navigate to="/" replace />;
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <div className="mb-6 grid h-20 w-20 place-items-center rounded-3xl" style={{ background: `${m.color}1f`, color: m.color }}>
        <m.icon className="h-10 w-10" />
      </div>
      <h1 className="text-2xl font-bold">{m.title}</h1>
      <p className="mt-2 max-w-sm text-muted">Dieser Bereich wird gerade gebaut und kommt mit einem der nächsten Updates.</p>
      <Link to="/" className="btn-ghost mt-6"><ArrowLeft className="h-4 w-4" /> Zur Startseite</Link>
    </div>
  );
}
