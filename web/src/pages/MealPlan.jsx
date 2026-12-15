import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PageHeader } from '../components/ui.jsx';
import { MealWeek, addDays, todayYmd } from '../components/Meals.jsx';

/** Essensplan: sieben Tage ab heute, mit den Pfeilen wochenweise weiter oder zurück */
export default function MealPlan() {
  const [week, setWeek] = useState(0);
  const start = addDays(todayYmd(), week * 7);
  const short = (d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  return (
    <div>
      <PageHeader title="Essensplan" subtitle={`${short(start)} bis ${short(addDays(start, 6))}`} action={
        <>
          {week !== 0 && <button type="button" className="btn-ghost !px-3 !py-2" onClick={() => setWeek(0)}>Heute</button>}
          <button type="button" className="icon-btn" onClick={() => setWeek(week - 1)} aria-label="Woche zurück"><ChevronLeft className="h-4 w-4" /></button>
          <button type="button" className="icon-btn" onClick={() => setWeek(week + 1)} aria-label="Woche vor"><ChevronRight className="h-4 w-4" /></button>
        </>
      } />
      <MealWeek start={start} />
    </div>
  );
}
