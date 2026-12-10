import { useEffect, type ReactNode } from 'react';
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAppContext } from '@ui/context/AppContext';
import { NotificationsBell } from './NotificationsBell';
import { TendersUserMenu } from './TendersUserMenu';
import type { TenderAccess } from '../hooks/useTenderAccess';

interface TendersTopBarProps {
  title: string;
  unreadCount: number;
  userName: string;
  access: TenderAccess;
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

function focusLocalSearch() {
  document.getElementById('tenders-local-search')?.focus();
}

export function TendersTopBar({ title, unreadCount, userName, access, sphereControl, openSettings, onTogglePin, pinned, onOpenMenu }: TendersTopBarProps) {
  const { theme, toggleTheme } = useAppContext();
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, '');
  const isLocalSearch = ['/buscar', '/contratos'].includes(path) ||
    (path.startsWith('/concorrentes/') && new URLSearchParams(location.search).get('aba') === 'contratos');

  useEffect(() => {
    if (!isLocalSearch) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isTypingTarget(event.target)) return;
      event.preventDefault();
      focusLocalSearch();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isLocalSearch]);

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

        {isLocalSearch && (
          <button type="button" onClick={focusLocalSearch} aria-label="Ir para a busca da página" aria-keyshortcuts="/" className={iconButton}>
            <Search size={17} aria-hidden="true" />
          </button>
        )}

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
