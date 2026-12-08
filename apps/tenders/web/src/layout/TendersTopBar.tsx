import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAppContext } from '@ui/context/AppContext';
import { quickSearchPath } from '../utils/navigation';
import { NotificationsBell } from './NotificationsBell';
import { TendersUserMenu } from './TendersUserMenu';
import { useGlobalTenderSearch } from '../hooks/useGlobalTenderSearch';
import type { TenderAccess } from '../hooks/useTenderAccess';
import type { CatalogSphere } from '../utils/catalogSphere';

// Barra superior do módulo (escopo, seção 9.3): título da página, busca
// rápida (atalho "/"), tema, sino com o painel das notificações e menu do usuário.

interface TendersTopBarProps {
  title: string;
  unreadCount: number;
  userName: string;
  access: TenderAccess;
  sphere: CatalogSphere;
  sphereControl: ReactNode;
  openSettings?: () => void;
  onTogglePin: () => void;
  pinned: boolean;
  onOpenMenu: () => void;
}

const iconButton =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[rgba(14,196,216,0.55)] transition hover:bg-[rgba(14,196,216,0.08)] hover:text-[#0EC4D8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0EC4D8]';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function TendersTopBar({ title, unreadCount, userName, access, sphere, sphereControl, openSettings, onTogglePin, pinned, onOpenMenu }: TendersTopBarProps) {
  const { theme, toggleTheme } = useAppContext();
  const navigate = useNavigate();
  const location = useLocation();
  const isLocalSearch = ['/buscar', '/contratos'].includes(location.pathname) ||
    (location.pathname.startsWith('/concorrentes/') && new URLSearchParams(location.search).get('aba') === 'contratos');
  const focusLocalSearch = () => document.getElementById('tenders-local-search')?.focus();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const results = useGlobalTenderSearch(query, sphere, searchOpen && !isLocalSearch);

  // Atalho "/": foca a busca rápida (fora de campos de texto); no celular, sem o campo, abre Editais.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
      event.preventDefault();
      if (isLocalSearch) {
        focusLocalSearch();
        return;
      }
      const input = searchRef.current;
      if (input && input.offsetParent !== null) {
        input.focus();
        return;
      }
      setMobileSearch(true);
      setSearchOpen(true);
      requestAnimationFrame(() => searchRef.current?.focus());
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isLocalSearch]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const path = quickSearchPath(query);
    if (!path) return;
    navigate(path);
    setSearchOpen(false);
    setMobileSearch(false);
    setQuery('');
    searchRef.current?.blur();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[rgba(14,196,216,0.18)] bg-[#0D2E3C]/95 backdrop-blur">
      <div className="flex h-16 items-center gap-1 px-2 sm:gap-3 sm:px-6">
        <button type="button" onClick={onOpenMenu} aria-label="Abrir menu" className={`${iconButton} md:hidden`}>
          <Menu size={18} aria-hidden="true" />
        </button>
        <button type="button" onClick={onTogglePin} onMouseDown={(event) => event.preventDefault()}
          aria-label={pinned ? 'Recolher menu' : 'Fixar menu aberto'} aria-pressed={pinned} className={`${iconButton} hidden md:flex`}>
          {pinned ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
        </button>

        <p className="hidden min-w-0 truncate text-sm font-semibold text-[#E8F4F5] lg:block">Fin-Gerence <span className="font-normal text-slate-300">· {title}</span></p>
        {sphereControl}

        <div className="flex-1" />

        {!isLocalSearch && <form role="search" onSubmit={submitSearch}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false); }}
          onKeyDown={(event) => { if (event.key === 'Escape') { setSearchOpen(false); setMobileSearch(false); searchRef.current?.blur(); } }}
          className={`w-full max-w-xs items-center sm:relative sm:flex ${mobileSearch ? 'absolute inset-x-3 top-full mt-1 flex rounded-lg bg-[#0D2E3C] p-2 sm:p-0' : 'hidden'}`}>
          <label className="relative flex w-full items-center">
            <span className="sr-only">Busca global</span>
            <Search size={15} className="pointer-events-none absolute left-3 text-[rgba(14,196,216,0.55)]" aria-hidden="true" />
            <input
              ref={searchRef}
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }}
              placeholder="Buscar no Rastreador"
              aria-keyshortcuts="/"
              className="ui-field ui-field-with-prefix ui-field-with-action h-9 w-full rounded-lg border border-[rgba(14,196,216,0.25)] bg-[rgba(4,14,18,0.35)] pl-9 pr-8 text-sm text-[#E8F4F5] placeholder:text-[rgba(232,244,245,0.45)] focus:border-[#0EC4D8] focus:outline-none"
            />
            <kbd className="pointer-events-none absolute right-2 rounded border border-[rgba(14,196,216,0.3)] px-1.5 text-[10px] text-[rgba(14,196,216,0.6)]">
              /
            </kbd>
          </label>
          {searchOpen && (results.loading || results.groups.length > 0) && (
            <div className="absolute inset-x-0 top-full z-40 mt-2 max-h-[55vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              {results.loading && <p role="status" className="px-2 text-sm text-slate-500">Buscando…</p>}
              {results.groups.map(({ title: group, entries }) => (
                <section key={group} className="py-1">
                  <h2 className="px-2 text-xs font-semibold text-slate-500 dark:text-slate-300">{group}</h2>
                  {entries.map(({ label, to }) => <Link key={to} to={to} title={label} onClick={() => { setQuery(''); setSearchOpen(false); setMobileSearch(false); }} className="block truncate rounded px-2 py-1.5 text-sm hover:bg-slate-100 focus-visible:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800">{label}</Link>)}
                </section>
              ))}
            </div>
          )}
        </form>}

        <button type="button" onClick={() => {
          if (isLocalSearch) focusLocalSearch();
          else {
            setMobileSearch(true);
            setSearchOpen(true);
            requestAnimationFrame(() => searchRef.current?.focus());
          }
        }} aria-label={isLocalSearch ? 'Ir para a busca da página' : 'Busca global'} className={`${iconButton} ${isLocalSearch ? '' : 'sm:hidden'}`}>
          <Search size={17} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Usar tema escuro' : 'Usar tema claro'}
          className={iconButton}
        >
          {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
        </button>

        <NotificationsBell unreadCount={unreadCount} buttonClassName={iconButton} />

        <span className="hidden h-6 w-px shrink-0 bg-[rgba(14,196,216,0.15)] sm:block" aria-hidden="true" />

        <TendersUserMenu userName={userName} access={access} openSettings={openSettings} />
      </div>
    </header>
  );
}
