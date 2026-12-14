import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { AssistantChat, useAiStatus } from '../components/Assistant.jsx';
import { useAuth } from '../lib/auth.jsx';
import { PageHeader, Spinner } from '../components/ui.jsx';

/** Höhe so setzen, dass der Chat genau bis zum unteren Bildschirmrand (bzw. bis über die Navigation) reicht */
function useFitHeight(active) {
  const ref = useRef(null);
  const [height, setHeight] = useState(null);
  useLayoutEffect(() => {
    if (!active) return undefined;
    const calc = () => {
      const el = ref.current;
      if (!el) return;
      const vh = window.visualViewport?.height || window.innerHeight;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Alles, was unter dem Chat noch kommt: Innenabstand von <main> (deckt am Handy die Navigation ab) + Rahmen des Layouts
      const main = el.closest('main');
      let below = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16;
      const frame = main?.parentElement?.parentElement?.parentElement;
      if (frame) below += (parseFloat(getComputedStyle(frame).paddingBottom) || 0) + 2;
      setHeight(Math.max(320, Math.floor(vh - top - below)));
    };
    calc();
    window.addEventListener('resize', calc);
    window.visualViewport?.addEventListener('resize', calc);
    return () => { window.removeEventListener('resize', calc); window.visualViewport?.removeEventListener('resize', calc); };
  }, [active]);
  return [ref, height];
}

export default function AssistantPage() {
  const status = useAiStatus();
  const [boxRef, height] = useFitHeight(!!status?.enabled);
  const { user } = useAuth();
  if (!status) return <Spinner className="h-6 w-6" />;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="KI-Assistent" subtitle="Einkauf, Aufgaben, Termine, Rezepte und Budget – einfach sagen" />
      {!status.enabled ? (
        <div className="card p-8 text-center">
          <Sparkles className="mx-auto h-10 w-10 text-accent" />
          <p className="mt-3 font-semibold">Noch keine KI eingerichtet</p>
          <p className="mt-1 text-sm text-muted">Wähle Claude, ChatGPT, Gemini, Mistral oder ein lokales Modell (Ollama).</p>
          {user.role === 'admin' ? <Link to="/einstellungen" className="btn-primary mt-4">Zu den Einstellungen</Link> : <p className="mt-3 text-sm text-muted">Ein Admin kann das in den Einstellungen tun.</p>}
        </div>
      ) : (
        <div ref={boxRef} className="card flex flex-col p-4 sm:p-5" style={height ? { height } : undefined}>
          <AssistantChat full module="start" examples={['Plane das Abendessen für die Woche und schreib die Einkaufsliste', 'Wir haben Besuch am Samstag – was muss vorher erledigt werden?', 'Fasse die nächsten Termine zusammen']} />
        </div>
      )}
    </div>
  );
}
