import AiIcon from '../components/AiIcon.jsx';
import { CalendarClock, CalendarDays, Check, ChefHat, LayoutGrid, PiggyBank, ShoppingCart, UtensilsCrossed } from 'lucide-react';

/** Bereiche der Navigation (Reihenfolge/Sichtbarkeit pro Person anpassbar, siehe lib/uiPrefs.jsx) */
export const MAIN = [
  { to: '/', label: 'Dashboard', short: 'Start', icon: LayoutGrid, end: true },
  { to: '/aufgaben', label: 'Aufgaben', icon: Check },
  { to: '/einkauf', label: 'Einkauf', icon: ShoppingCart },
  { to: '/kalender', label: 'Kalender', icon: CalendarDays },
  { to: '/termine', label: 'Termine', icon: CalendarClock },
  { to: '/rezepte', label: 'Rezepte', icon: ChefHat },
  { to: '/essensplan', label: 'Essensplan', icon: UtensilsCrossed },
  { to: '/budget', label: 'Budget', icon: PiggyBank },
  { to: '/assistent', label: 'KI-Assistent', icon: AiIcon },
];
/** so viele sichtbare Einträge stehen am Handy unten in der Leiste, der Rest unter „Mehr“ */
export const BOTTOM_COUNT = 4;
