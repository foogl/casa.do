import { CalendarDays, CheckSquare, ChefHat, PiggyBank, Server, ShoppingCart, Sparkles, CalendarClock, UtensilsCrossed } from 'lucide-react';

/** Kacheln der Haushalts-Bereiche (color = zarter Farbton der Kachel). ready=false -> „bald“ */
export const MODULES = [
  { id: 'aufgaben', title: 'Aufgaben', subtitle: 'Putzplan & To-dos', icon: CheckSquare, color: '#6366f1', ready: true },
  { id: 'einkauf', title: 'Einkauf', subtitle: 'Gemeinsame Liste', icon: ShoppingCart, color: '#10b981', ready: true },
  { id: 'kalender', title: 'Kalender', subtitle: 'Alle Kalender an einem Ort', icon: CalendarDays, color: '#0ea5e9', ready: true },
  { id: 'termine', title: 'Termine', subtitle: 'Arzt, Handwerker & Co.', icon: CalendarClock, color: '#06b6d4', ready: true },
  { id: 'rezepte', title: 'Rezepte', subtitle: 'Mit KI-Import', icon: ChefHat, color: '#f97316', ready: true },
  { id: 'essensplan', title: 'Essensplan', subtitle: 'Die Woche im Voraus', icon: UtensilsCrossed, color: '#f43f5e', ready: true },
  { id: 'budget', title: 'Budget', subtitle: 'Haushaltskasse', icon: PiggyBank, color: '#f59e0b', ready: true },
  { id: 'assistent', title: 'KI-Assistent', subtitle: 'Frag einfach', icon: Sparkles, color: '#d946ef', ready: true },
];

export const SYSTEMS_MODULE = { id: 'systeme', title: 'Systeme', icon: Server };
