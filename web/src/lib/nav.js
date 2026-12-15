import { CalendarClock, CalendarDays, CheckSquare, ChefHat, LayoutGrid, PiggyBank, ShoppingCart, Sparkles, UtensilsCrossed } from 'lucide-react';

/** Bereiche der Navigation (Reihenfolge/Sichtbarkeit pro Person anpassbar, siehe lib/uiPrefs.jsx) */
export const MAIN = [
  { to: '/', label: 'Dashboard', short: 'Start', icon: LayoutGrid, end: true },
  { to: '/aufgaben', label: 'Aufgaben', icon: CheckSquare },
  { to: '/einkauf', label: 'Einkauf', icon: ShoppingCart },
  { to: '/kalender', label: 'Kalender', icon: CalendarDays },
  { to: '/termine', label: 'Termine', icon: CalendarClock },
  { to: '/rezepte', label: 'Rezepte', icon: ChefHat },
  { to: '/essensplan', label: 'Essensplan', icon: UtensilsCrossed },
  { to: '/budget', label: 'Budget', icon: PiggyBank },
  { to: '/assistent', label: 'KI-Assistent', icon: Sparkles },
];
/** so viele sichtbare Einträge stehen am Handy unten in der Leiste, der Rest unter „Mehr“ */
export const BOTTOM_COUNT = 4;
