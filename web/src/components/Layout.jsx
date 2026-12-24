import { Wordmark } from './Brand.jsx';
import { LOGO } from '../lib/brand.js';
import { useEffect, useRef, useState } from 'react';
import { useNoAutofill } from '../lib/noAutofill.js';
import { useTheme } from '../lib/theme.js';
import InstallBanner from './InstallBanner.jsx';
import AppUpdateBanner from './AppUpdateBanner.jsx';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarClock, Check, ChefHat, ChevronDown, LogOut, Menu, Search, Server,
  Settings, ShoppingCart, Users, Wallet, X,
} from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { MAIN, BOTTOM_COUNT } from '../lib/nav.js';
import { UiPrefsProvider, orderedNav, useUiPrefsState } from '../lib/uiPrefs.jsx';
import { ItemIcon } from '../lib/icons.jsx';
import { get, post } from '../lib/api.js';
import { notifyLocal } from '../lib/live.js';
import { Avatar, Spinner } from './ui.jsx';
import { Popover, MenuItem } from './QuickAdd.jsx';
import { AssistantProvider } from './Assistant.jsx';

/** Eintrag der Navigation: Bereich oder verknüpfte Einkaufsliste */
function entryProps(n) {
  if (n.list) return { to: `/einkauf?liste=${n.list.id}`, label: n.list.name, short: n.list.name, listId: n.list.id, icon: (p) => <ItemIcon value={n.list.emoji} fallback="cart" {...p} /> };
  return n;
}

function adminNav(user) {
  return [
    { to: '/systeme', label: 'Systeme', icon: Server },
    ...(user.role === 'admin' ? [{ to: '/mitglieder', label: 'Mitglieder', icon: Users }] : []),
    { to: '/einstellungen', label: 'Einstellungen', icon: Settings },
  ];
}

/** aktiv: Liste nur bei passendem ?liste=, „Einkauf“ nicht, wenn gerade eine verknüpfte Liste offen ist */
function useIsActive(linkedIds) {
  const loc = useLocation();
  const liste = new URLSearchParams(loc.search).get('liste');
  return ({ to, end, listId }) => {
    if (listId) return loc.pathname === '/einkauf' && liste === listId;
    if (to === '/einkauf' && liste && linkedIds.includes(liste)) return false;
    return end ? loc.pathname === to : loc.pathname.startsWith(to);
  };
}

function NavItem({ to, label, icon: Icon, onClick, active }) {
  return (
    <Link to={to} onClick={onClick} className={`flex items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition ${active ? 'bg-accent-soft text-accent' : 'text-ink/80 hover:bg-sunken hover:text-ink'}`}>
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} /> <span className="truncate">{label}</span>
    </Link>
  );
}

const TYPE_ICON = { task: Check, shopping: ShoppingCart, recipe: ChefHat, event: CalendarClock, budget: Wallet, system: Server };
const TYPE_LABEL = { task: 'Aufgaben', shopping: 'Einkauf', recipe: 'Rezepte', event: 'Termine', budget: 'Budget', system: 'Systeme' };

function SearchBox({ autoFocus, onDone }) {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const input = useRef(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return undefined; }
    setBusy(true);
    const t = setTimeout(() => get(`/api/search?q=${encodeURIComponent(q.trim())}`).then(setRes).catch(() => setRes([])).finally(() => setBusy(false)), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e) => { if (ref.current?.contains(e.target)) return; setOpen(false); if (!input.current?.value) done.current?.(); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  const go = (r) => {
    setOpen(false); setQ(''); onDone?.();
    if (/^https?:/.test(r.url)) window.open(r.url, '_blank', 'noopener'); else nav(r.url);
  };
  return (
    <div ref={ref} className="relative w-full">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <input ref={input} autoFocus={autoFocus} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === 'Enter' && res?.[0]) go(res[0]); if (e.key === 'Escape') { setOpen(false); onDone?.(); } }}
        placeholder="Suchen …" className="h-10 w-full rounded-full bg-ink/[.05] pl-10 pr-10 text-sm outline-none transition-colors placeholder:text-muted focus:bg-ink/[.08]" />
      {(onDone || q) && (
        <button type="button" onClick={() => { setQ(''); setOpen(false); if (onDone) onDone(); else input.current?.focus(); }} aria-label={onDone ? 'Suche schließen' : 'Suche leeren'}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted transition hover:text-ink"><X className="h-4 w-4" /></button>
      )}
      {open && q.trim().length >= 2 && (
        <div className="absolute inset-x-0 top-12 z-50 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          {busy && !res && <div className="p-3"><Spinner className="h-4 w-4 text-muted" /></div>}
          {res?.length === 0 && <div className="p-3 text-sm text-muted">Nichts gefunden.</div>}
          {res?.map((r) => {
            const I = TYPE_ICON[r.type] || Search;
            return (
              <button key={`${r.type}${r.id}`} onClick={() => go(r)} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-sunken">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-sunken text-muted"><I className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.title}</span><span className="block truncate text-xs text-muted">{TYPE_LABEL[r.type]}{r.sub ? ` · ${r.sub}` : ''}</span></span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  return (
    <Popover align="right" width="w-60" trigger={({ toggle }) => (
      <button onClick={toggle} className="flex items-center gap-1.5 rounded-full p-0.5 pr-1 hover:bg-sunken" aria-label="Konto">
        <Avatar name={user.name} color={user.color} photo={user.photo} size="h-8 w-8 text-xs" />
        <ChevronDown className="hidden h-4 w-4 text-muted sm:block" />
      </button>
    )}>
      {({ close }) => (
        <>
          <div className="px-2.5 pb-2 pt-1.5"><div className="truncate text-sm font-semibold">{user.name}</div><div className="truncate text-xs text-muted">{user.email}</div></div>
          <div className="mb-1 border-t border-line" />
          <MenuItem icon={Settings} onClick={() => { close(); nav('/einstellungen'); }}>Profil & Einstellungen</MenuItem>
          {user.role === 'admin' && <MenuItem icon={Users} onClick={() => { close(); nav('/mitglieder'); }}>Mitglieder</MenuItem>}
          <MenuItem icon={LogOut} onClick={async () => { close(); await logout(); nav('/login'); }}>Abmelden</MenuItem>
        </>
      )}
    </Popover>
  );
}

export default function Layout() {
  const { user, household } = useAuth();
  const loc = useLocation();
  const [more, setMore] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const mainRef = useRef(null);
  useNoAutofill();
  useTheme(); // Hell/Dunkel anwenden und bei „Wie Gerät“ dem System folgen (Umschalter jetzt im Profil)
  // Beim Öffnen und wenn die App wieder in den Vordergrund kommt: Google-Kalender und -Tasks gleich abgleichen
  useEffect(() => {
    // danach selbst neu laden: die Live-Verbindung ist nach dem Aufwecken am Handy oft noch nicht wieder da
    const now = () => {
      if (document.visibilityState !== 'visible') return;
      post('/api/sync/now').then((r) => { if (r?.ok || r?.pending) notifyLocal('calendar', 'todos'); }).catch(() => {});
    };
    now();
    document.addEventListener('visibilitychange', now);
    return () => document.removeEventListener('visibilitychange', now);
  }, []);
  useEffect(() => { setMore(false); setMobileSearch(false); window.scrollTo(0, 0); mainRef.current?.scrollTo(0, 0); }, [loc.pathname]);
  const extra = adminNav(user);
  const ui = useUiPrefsState();
  const items = orderedNav(MAIN, ui.lists, ui.prefs).filter((n) => !n.hidden).map(entryProps);
  const linkedIds = items.filter((n) => n.listId).map((n) => n.listId);
  const isActive = useIsActive(linkedIds);
  const bottom = items.slice(0, BOTTOM_COUNT);
  const rest = items.slice(BOTTOM_COUNT);
  const current = [...items, ...extra].find((n) => isActive(n)) || [...MAIN, ...extra].find((n) => (n.end ? loc.pathname === n.to : loc.pathname.startsWith(n.to)));

  return (
    <UiPrefsProvider value={ui}>
    <AssistantProvider>
      {/* overflow-x-clip: ragt je etwas seitlich heraus, würde Chrome am Handy sonst alles Feststehende (Navigation, Einträge) breiter und höher als den Bildschirm machen */}
      <div className="min-h-dvh overflow-x-clip lg:h-dvh lg:overflow-hidden lg:p-4">
        <div className="mx-auto flex min-h-dvh max-w-[1440px] flex-col lg:h-full lg:min-h-0 lg:overflow-hidden lg:rounded-2xl lg:border lg:border-line lg:bg-canvas">
          {/* Kopfleiste */}
          <header className="safe-top-bar sticky top-0 z-30 shrink-0 border-b border-line bg-surface/95 backdrop-blur-xl lg:static lg:bg-surface lg:backdrop-blur-none">
            <div className="flex h-14 items-center gap-3 px-4 lg:h-16 lg:px-5">
              <Link to="/" aria-label={!current || current.to === '/' ? 'casa.do' : `casa.do, ${current.label}`} className="flex min-w-0 items-center gap-2 lg:w-[236px]">
                <img src={LOGO} alt="" className="h-8 w-8 shrink-0" />
                <Wordmark className={`text-xl leading-none ${!current || current.to === '/' ? (mobileSearch ? 'max-md:hidden' : '') : 'max-lg:hidden'}`} />
                {current && current.to !== '/' && <span className={`truncate font-semibold lg:hidden ${mobileSearch ? 'max-md:hidden' : ''}`}>{current.label}</span>}
              </Link>
              <div className="mx-auto hidden w-full max-w-md md:block"><SearchBox /></div>
              {/* Handy: Suche bleibt in der Leiste und klappt vom Knopf aus nach links auf */}
              <div className="flex flex-1 items-center justify-end gap-1.5 sm:gap-3 md:flex-none">
                <div className={`h-10 transition-[width] duration-200 ease-out md:hidden ${mobileSearch ? 'w-full' : 'w-10'}`}>
                  {mobileSearch ? <SearchBox autoFocus onDone={() => setMobileSearch(false)} />
                    : <button className="icon-btn" onClick={() => setMobileSearch(true)} aria-label="Suchen"><Search className="h-[18px] w-[18px]" /></button>}
                </div>
                <AccountMenu />
              </div>
            </div>
          </header>

          <div className="flex flex-1 lg:min-h-0">
            {/* Seitenleiste */}
            <aside className="hidden w-[260px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line bg-surface p-3 lg:flex">
              <div className="px-3 pb-2 pt-3 text-sm text-muted">{household?.name || 'Haushalt'}</div>
              {items.map((n) => <NavItem key={n.to} {...n} active={isActive(n)} />)}
              <div className="px-3 pb-2 pt-5 text-sm text-muted">Verwaltung</div>
              {extra.map((n) => <NavItem key={n.to} {...n} active={isActive(n)} />)}
            </aside>

            <div className="relative flex min-w-0 flex-1">
            <main ref={mainRef} className="min-w-0 flex-1 px-4 lg:overflow-y-auto pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-7">
              <InstallBanner />
              <AppUpdateBanner />
              <Outlet />
            </main>
            {/* Hier öffnen sich einzelne Einträge als volle Seite (EntryPage) */}
            <div id="entry-slot" />
            </div>
          </div>
        </div>

        {/* Navigation unten (Handy/Tablet) */}
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl safe-bottom lg:hidden">
          <div className="mx-auto flex max-w-lg justify-around pt-1.5">
            {bottom.map((n) => { const Icon = n.icon; const on = isActive(n); return (
              <Link key={n.to} to={n.to} className={`flex w-16 min-w-0 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-medium ${on ? 'text-accent' : 'text-muted'}`}>
                <Icon className="h-[22px] w-[22px]" strokeWidth={1.8} /> <span className="w-full truncate text-center">{n.short || n.label}</span>
              </Link>
            ); })}
            <button onClick={() => setMore(true)} className={`flex w-16 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-medium ${more ? 'text-accent' : 'text-muted'}`}>
              <Menu className="h-[22px] w-[22px]" strokeWidth={1.8} /> Mehr
            </button>
          </div>
        </nav>

        {more && (
          <div className="fixed inset-0 z-50 flex items-end bg-black/50 lg:hidden" onClick={() => setMore(false)}>
            <div className="safe-bottom w-full rounded-t-2xl border-t border-line bg-surface p-3" onClick={(e) => e.stopPropagation()}>
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
              <div className="grid grid-cols-1 gap-0.5">
                {[...rest, ...extra].map((n) => <NavItem key={n.to} {...n} active={isActive(n)} onClick={() => setMore(false)} />)}
              </div>
            </div>
          </div>
        )}
      </div>
    </AssistantProvider>
    </UiPrefsProvider>
  );
}
