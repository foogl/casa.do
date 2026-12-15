import AiIcon from '../components/AiIcon.jsx';
import { CalendarDays, Check, ChefHat, PiggyBank, Server, ShoppingCart, CalendarClock, UtensilsCrossed } from 'lucide-react';

/** Kacheln der Haushalts-Bereiche (color = zarter Farbton der Kachel). ready=false -> „bald“ */
export const MODULES = [
  { id: 'aufgaben', title: 'Aufgaben', icon: Check, color: '#6366f1', ready: true },
  { id: 'einkauf', title: 'Einkauf', icon: ShoppingCart, color: '#10b981', ready: true },
  { id: 'kalender', title: 'Kalender', icon: CalendarDays, color: '#0ea5e9', ready: true },
  { id: 'termine', title: 'Termine', icon: CalendarClock, color: '#06b6d4', ready: true },
  { id: 'rezepte', title: 'Rezepte', icon: ChefHat, color: '#f97316', ready: true },
  { id: 'essensplan', title: 'Essensplan', icon: UtensilsCrossed, color: '#f43f5e', ready: true },
  { id: 'budget', title: 'Budget', icon: PiggyBank, color: '#f59e0b', ready: true },
  { id: 'assistent', title: 'KI-Assistent', icon: AiIcon, color: '#9a78d6', ready: true },
];

export const SYSTEMS_MODULE = { id: 'systeme', title: 'Systeme', icon: Server };
