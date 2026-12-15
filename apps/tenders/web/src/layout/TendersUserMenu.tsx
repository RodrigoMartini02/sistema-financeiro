import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, Settings, UserRound } from 'lucide-react';
import { Z_DROPDOWN } from '@ui/components/zIndex';
import { Dialog } from '@ui/components/dialog';
import { UserAvatar } from '../components/settings/UserAvatar';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { useCompanyLogo } from '../hooks/useCompanyProfile';
import { useOwnerProfile } from '../hooks/useOwnerProfile';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { getUser, logout } from '../services/session';
import { TENDERS_PUBLIC_ADDRESS } from '../utils/loginAddress';

const OwnerProfileDialog = lazy(() => import('../components/settings/OwnerProfileDialog').then(({ OwnerProfileDialog }) => ({ default: OwnerProfileDialog })));

// Menu do usuário: nome, conta e sair. Licitações não leva ao FINGERENCE: são
// soluções separadas (plano .plans/site-novo.md).

interface TendersUserMenuProps {
  userName: string;
  access: TenderAccess;
  openSettings?: () => void;
}

export function TendersUserMenu({ userName, access, openSettings }: TendersUserMenuProps) {
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const profile = useOwnerProfile(profileOpen);
  const logo = useCompanyLogo(access.account.id);
  const email = getUser()?.email;
  const companyName = access.account.legalName?.trim() || 'Empresa';

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const signOut = () => {
    logout();
    window.location.replace(TENDERS_PUBLIC_ADDRESS);
  };

  const itemClass =
    'flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-slate-700 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800';

  return (
    <div ref={containerRef} className="relative h-full shrink-0 sm:min-w-44 sm:shrink">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Menu de ${userName}`}
        className="relative flex h-full w-full items-center gap-2.5 px-1 text-left transition hover:bg-[rgba(14,196,216,0.08)] aria-expanded:bg-[rgba(14,196,216,0.08)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0EC4D8] sm:pl-3 sm:pr-4"
      >
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 my-auto hidden h-6 w-px bg-[rgba(14,196,216,0.15)] sm:block" />
        <UserAvatar
          key={access.account.id}
          name={companyName}
          photoUrl={logo.data?.url ?? null}
          size={44}
          desktopSize={48}
          variant="company"
        />
        <span className="hidden min-w-0 flex-1 flex-col sm:flex">
          <span title={companyName} className="max-w-[180px] truncate text-[12.5px] font-bold text-[#E8F4F5]">{companyName}</span>
          <span className="max-w-[180px] truncate text-[10.5px] font-medium text-[rgba(14,196,216,0.68)]">{userName}</span>
        </span>
        <ChevronDown size={14} className="hidden shrink-0 text-[rgba(14,196,216,0.4)] sm:block" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute right-2 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900 sm:right-4 ${Z_DROPDOWN}`}
        >
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <p className="truncate text-xs font-medium text-slate-500 dark:text-slate-400 sm:hidden">{companyName}</p>
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{userName}</p>
            {email && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{email}</p>}
          </div>
          <button role="menuitem" type="button" onClick={() => {
            triggerRef.current?.focus({ preventScroll: true });
            setOpen(false);
            setProfileOpen(true);
          }} className={itemClass}>
            <UserRound size={16} aria-hidden="true" /> Meus dados
          </button>
          {openSettings && <button role="menuitem" type="button" onClick={() => { setOpen(false); openSettings(); }} className={itemClass}>
            <Settings size={16} aria-hidden="true" /> Configurações
          </button>}
          <button role="menuitem" type="button" onClick={signOut} className={itemClass}>
            <LogOut size={16} aria-hidden="true" />
            Sair
          </button>
        </div>
      )}
      {profileOpen && profile.data && <Suspense fallback={
        <Dialog portal title="Meus dados" open onClose={() => setProfileOpen(false)} size="sm"><LoadingBlock /></Dialog>
      }>
        <OwnerProfileDialog profile={profile.data.profile} onClose={() => setProfileOpen(false)} />
      </Suspense>}
      <Dialog portal title="Meus dados" open={profileOpen && !profile.data} onClose={() => setProfileOpen(false)} size="sm">
        {profile.isError ? <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} /> : <LoadingBlock />}
      </Dialog>
    </div>
  );
}
