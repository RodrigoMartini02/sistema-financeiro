import { useEffect, type ReactNode } from 'react';
import { Menu, Moon, Search, Sun } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAppContext } from '@ui/context/AppContext';
import { Button } from '@ui/components/button';
import { NotificationsBell } from './NotificationsBell';
import { TendersUserMenu } from './TendersUserMenu';
import type { TenderAccess } from '../hooks/useTenderAccess';

interface TendersTopBarProps {
  title: string;
  userName: string;
  access: TenderAccess;
  sphereControl: ReactNode;
  onToggleDesktopMenu: () => void;
  desktopMenuOpen: boolean;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
}

const iconButton = 'tenders-header-action';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function focusLocalSearch() {
  document.getElementById('tenders-local-search')?.focus();
}

export function TendersTopBar({ title, userName, access, sphereControl, onToggleDesktopMenu, desktopMenuOpen,
  onToggleMobileMenu, mobileMenuOpen }: TendersTopBarProps) {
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
      <div className="flex h-16 items-center gap-1 pl-2 sm:gap-3 sm:pl-3">
        <Button type="button" variant="ghost" size="icon" onClick={onToggleMobileMenu} aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
          title={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-expanded={mobileMenuOpen} aria-controls={mobileMenuOpen ? 'tenders-mobile-menu' : undefined}
          className={`${iconButton} md:hidden`} icon={<Menu size={21} aria-hidden="true" />} />
        <Button type="button" variant="ghost" size="icon" onClick={onToggleDesktopMenu} aria-label={desktopMenuOpen ? 'Recolher menu' : 'Expandir menu'}
          title={desktopMenuOpen ? 'Recolher menu' : 'Expandir menu'}
          aria-expanded={desktopMenuOpen} aria-controls="tenders-desktop-menu" className={`${iconButton} max-md:hidden`}
          icon={<Menu size={21} aria-hidden="true" />} />

        <p className="hidden min-w-0 truncate text-sm font-semibold text-[#E8F4F5] lg:block">Fin-Gerence <span className="font-normal text-slate-300">· {title}</span></p>
        <div className="min-w-0">{sphereControl}</div>

        <div className="flex-1" />

        {isLocalSearch && (
          <Button type="button" variant="ghost" size="icon" onClick={focusLocalSearch} aria-label="Ir para a busca da página"
            title="Ir para a busca (/)" aria-keyshortcuts="/" className={iconButton} icon={<Search size={17} aria-hidden="true" />} />
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Usar tema escuro' : 'Usar tema claro'}
          title={theme === 'light' ? 'Usar tema escuro' : 'Usar tema claro'}
          className={iconButton}
          icon={theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
        />

        <NotificationsBell buttonClassName={iconButton} />

        <TendersUserMenu userName={userName} access={access} />
      </div>
    </header>
  );
}
