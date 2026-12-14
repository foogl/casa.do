import {
  Apple, Baby, Banknote, Bath, Bed, Beef, Beer, Bike, BookOpen, Briefcase, BrushCleaning, Bus, Cake, Candy, Car, Carrot, Cat, ClipboardList, Coffee, Crown,
  CookingPot, Croissant, CupSoda, Dog, Droplets, Dumbbell, Egg, Film, Fish, Flower2, Fuel, Gamepad2, Gift, GraduationCap, Hammer,
  HandCoins, HandHelping, Heart, HeartPulse, House, IceCreamCone, Landmark, Leaf, Lightbulb, Milk, Moon, Music, Package, PartyPopper, PawPrint,
  PiggyBank, Pill, Pizza, Plane, Receipt, Recycle, Refrigerator, Salad, Sandwich, Scissors, ShieldCheck, Shirt, ShoppingCart, ShowerHead, Smartphone,
  Snowflake, Sofa, Sparkles, SprayCan, Sprout, Star, Store, Ticket, Toilet, Trash2, TreePine, Trophy, Tv, Utensils, Wallet,
  WashingMachine, Wheat, Wine, Wrench, Zap,
} from 'lucide-react';

/** Gespeichert wird der Schlüssel (z. B. "bath"), angezeigt ein Icon. */
export const ICONS = {
  clean: BrushCleaning, spray: SprayCan, sparkle: Sparkles, trash: Trash2, recycle: Recycle, laundry: WashingMachine, shirt: Shirt,
  bath: Bath, shower: ShowerHead, toilet: Toilet, bed: Bed, sofa: Sofa, plant: Flower2, garden: Sprout, tree: TreePine, dog: Dog,
  cat: Cat, pet: PawPrint, cart: ShoppingCart, fridge: Refrigerator, cook: CookingPot, dishes: Utensils, car: Car, bike: Bike,
  package: Package, tools: Wrench, hammer: Hammer, baby: Baby, water: Droplets, light: Lightbulb, home: House, scissors: Scissors,
  store: Store, pharmacy: Pill, wine: Wine, gift: Gift, film: Film, pizza: Pizza, icecream: IceCreamCone, game: Gamepad2, sleep: Moon,
  coffee: Coffee, music: Music, party: PartyPopper, cake: Cake, trophy: Trophy, heart: Heart, star: Star,
  produce: Carrot, apple: Apple, bread: Croissant, milk: Milk, meat: Beef, fish: Fish, frozen: Snowflake, drinks: CupSoda, beer: Beer,
  sweets: Candy, egg: Egg, salad: Salad, sandwich: Sandwich, grain: Wheat, leaf: Leaf,
  wallet: Wallet, money: Banknote, coins: HandCoins, savings: PiggyBank, receipt: Receipt, fuel: Fuel, health: HeartPulse,
  school: GraduationCap, travel: Plane, power: Zap, phone: Smartphone, tv: Tv, bank: Landmark, work: Briefcase, ticket: Ticket,
  sport: Dumbbell, book: BookOpen, bus: Bus,
  hand: HandHelping, clipboard: ClipboardList, shield: ShieldCheck, crown: Crown,
};

/** Auswahl je Bereich (Reihenfolge = Anzeige im Auswahlfeld) */
export const ICON_SETS = {
  chores: ['clean', 'spray', 'dishes', 'trash', 'recycle', 'laundry', 'bath', 'toilet', 'shower', 'bed', 'sofa', 'plant', 'garden', 'dog', 'cat', 'cart', 'fridge', 'cook', 'car', 'tools', 'package', 'baby', 'light', 'home'],
  lists: ['cart', 'store', 'pharmacy', 'hammer', 'gift', 'pet', 'wine', 'baby', 'home', 'leaf'],
  rewards: ['film', 'pizza', 'icecream', 'game', 'sleep', 'coffee', 'music', 'party', 'cake', 'gift', 'trophy', 'star', 'heart', 'ticket'],
  budget: ['cart', 'home', 'power', 'car', 'fuel', 'health', 'school', 'travel', 'party', 'shirt', 'phone', 'tv', 'pet', 'baby', 'gift', 'sport', 'bank', 'work', 'savings', 'money', 'receipt', 'wallet'],
};

/** Einkaufs-Kategorien (aus der Lebensmittel-Datenbank) */
export const CATEGORY_ICONS = {
  'Obst & Gemüse': 'produce', 'Brot & Backwaren': 'bread', 'Milch & Käse': 'milk', 'Fleisch & Fisch': 'meat', Vorrat: 'grain',
  Tiefkühl: 'frozen', Getränke: 'drinks', 'Süßes & Snacks': 'sweets', Drogerie: 'pharmacy', Haushalt: 'spray', Tier: 'pet', Sonstiges: 'package',
};

const isKey = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(ICONS, v);

/** Icon zu einem gespeicherten Wert; ältere Einträge mit Emoji werden weiter angezeigt */
export function ItemIcon({ value, fallback = 'package', className = 'h-[18px] w-[18px]' }) {
  if (isKey(value)) { const I = ICONS[value]; return <I className={className} strokeWidth={1.8} />; }
  if (value) return <span className="text-base leading-none">{value}</span>;
  const F = ICONS[fallback] || Package;
  return <F className={className} strokeWidth={1.8} />;
}

/** Quadratisches Icon-Feld wie in Listen und Karten */
export function IconTile({ value, fallback, color, size = 'h-10 w-10', className = '' }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl ${size} ${className}`} style={color ? { background: color.startsWith('#') ? `${color}22` : `color-mix(in srgb, ${color} 14%, transparent)`, color } : undefined}>
      <ItemIcon value={value} fallback={fallback} />
    </span>
  );
}

export function IconPicker({ set = 'chores', value, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {ICON_SETS[set].map((k) => {
        const I = ICONS[k];
        const on = value === k;
        return (
          <button type="button" key={k} onClick={() => onChange(k)} aria-label={k}
            className={`grid h-10 w-10 place-items-center rounded-xl border transition ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface-2 text-muted hover:text-ink'}`}>
            <I className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        );
      })}
    </div>
  );
}

/** Passendes Icon aus dem Text erraten (nur Vorauswahl, frei änderbar) */
const GUESS = {
  chores: [[/bad\b|badewanne|waschbecken/, 'bath'], [/müll|abfall|tonne/, 'trash'], [/gelber sack|altpapier|glas weg|pfand/, 'recycle'], [/geschirr|spül|abwasch/, 'dishes'],
    [/wäsche|waschmaschine|bügeln/, 'laundry'], [/klo|toilette|wc/, 'toilet'], [/dusche/, 'shower'], [/bett|bezieh/, 'bed'], [/sofa|couch/, 'sofa'],
    [/gieß|pflanze|blumen/, 'plant'], [/garten|rasen|unkraut|hecke/, 'garden'], [/hund|gassi/, 'dog'], [/katze|katzenklo/, 'cat'], [/einkauf|besorgen/, 'cart'],
    [/kühlschrank/, 'fridge'], [/koch|essen machen/, 'cook'], [/auto|reifen|tank/, 'car'], [/reparier|werkzeug|schrauben/, 'tools'], [/paket|post/, 'package'],
    [/baby|windel/, 'baby'], [/lampe|glühbirne/, 'light'], [/fenster|wisch|putz/, 'spray'], [/saug|staub|fegen|aufräum/, 'clean']],
  budget: [[/lebensmittel|einkauf|supermarkt/, 'cart'], [/miete|wohnen|nebenkosten/, 'home'], [/strom|energie|gas/, 'power'], [/auto|kfz|werkstatt/, 'car'],
    [/tank|sprit/, 'fuel'], [/arzt|apotheke|gesundheit/, 'health'], [/schule|kita|bildung/, 'school'], [/urlaub|reise/, 'travel'], [/freizeit|ausgehen/, 'party'],
    [/kleidung/, 'shirt'], [/handy|internet/, 'phone'], [/streaming|tv|abo/, 'tv'], [/tier/, 'pet'], [/kind/, 'baby'], [/geschenk/, 'gift'], [/sport|fitness/, 'sport'],
    [/bank|kredit|versicherung/, 'bank'], [/gehalt|lohn|arbeit/, 'work'], [/spar/, 'savings']],
  lists: [[/drogerie|apotheke/, 'pharmacy'], [/baumarkt/, 'hammer'], [/geschenk/, 'gift'], [/tier/, 'pet'], [/getränk|wein/, 'wine'], [/baby/, 'baby'], [/haushalt/, 'home']],
};
export function guessIcon(text, set = 'chores', fallback = '') {
  const t = String(text || '').toLowerCase();
  for (const [re, k] of GUESS[set] || []) if (re.test(t)) return k;
  return fallback;
}
