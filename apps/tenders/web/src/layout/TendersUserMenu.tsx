import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronDown, FileCheck2, LogOut, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Z_DROPDOWN } from '@ui/components/zIndex';
import { Dialog } from '@ui/components/dialog';
import { UserAvatar } from '../components/settings/UserAvatar';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { useCompanyLogo } from '../hooks/useCompanyProfile';
import { useOwnerProfile } from '../hooks/useOwnerProfile';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { getUser, logout } from '../services/session';
import { PENDING_DOCUMENTS_PATH } from '../utils/documentGate';
import { TENDERS_PUBLIC_ADDRESS } from '../utils/loginAddress';

const OwnerProfileDialog = lazy(() => import('../components/settings/OwnerProfileDialog').then(({ OwnerProfileDialog }) => ({ default: OwnerProfileDialog })));

// Menu do usuário: nome, conta e sair. Licitações não leva ao FINGERENCE: são
// soluções separadas (plano .plans/site-novo.md).

interface TendersUserMenuProps {
  userName: string;
  access: TenderAccess;
}

export function TendersUserMenu({ userName, access }: TendersUserMenuProps) {
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const profile = useOwnerProfile(profileOpen);
  const logo = useCompanyLogo(access.account.id);
  const email = getUser()?.email;
  const companyName = access.account.legalName?.trim() || 'Empresa';
  const navigate = useNavigate();
  const documentsPending = access.documentsPending ?? 0;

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
    'tenders-menu-item flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-slate-700 transition hover:bg-slate-50 focus-visible:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800';

  return (
    <div ref={containerRef} className="relative h-full shrink-0 sm:min-w-44 sm:shrink">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Menu de ${userName}`}
        className="relative flex h-full w-full items-center gap-2.5 rounded-xl px-1 text-left transition hover:bg-[rgba(14,196,216,0.08)] aria-expanded:bg-[rgba(14,196,216,0.08)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0EC4D8] sm:pl-3 sm:pr-4"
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
          <span className="max-w-[180px] truncate text-xs font-medium text-cyan-200">{userName}</span>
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
          {/* Os obrigatórios de quem entrou: o titular, os da empresa, os dele e os das fichas sem login; o dependente, os dele. */}
          <button role="menuitem" type="button" onClick={() => {
            setOpen(false);
            navigate(PENDING_DOCUMENTS_PATH);
          }} className={itemClass}>
            <FileCheck2 size={16} aria-hidden="true" />
            <span className="flex-1">Documentos obrigatórios</span>
            {documentsPending > 0 && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                {documentsPending} {documentsPending === 1 ? 'pendente' : 'pendentes'}
              </span>
            )}
          </button>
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
