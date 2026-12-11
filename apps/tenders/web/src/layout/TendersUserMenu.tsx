import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Building2, ChevronDown, LogOut, Settings, UserRound } from 'lucide-react';
import { Z_DROPDOWN } from '@ui/components/zIndex';
import { Dialog } from '@ui/components/dialog';
import { OwnerProfileDialog } from '../components/settings/OwnerProfileDialog';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { useOwnerProfile } from '../hooks/useOwnerProfile';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { getUser, logout, selectTenderAccount } from '../services/session';
import { tendersRequest } from '../services/tendersApi';
import { TENDERS_PUBLIC_ADDRESS } from '../utils/loginAddress';
import { TENDERS_APP_BASE } from '../utils/modulePaths';
import { initials } from '../utils/teamMembers';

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
  const [accountsOpen, setAccountsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const profile = useOwnerProfile(profileOpen && access.permissions.manageTeam);
  const email = getUser()?.email;
  const switchAccount = useMutation({
    mutationFn: (accountId: number) => tendersRequest<TenderAccess>(`/access?compact=1&accountId=${accountId}`),
    onSuccess: ({ account }) => {
      selectTenderAccount(account.id);
      // Recarregar desmonta todas as queries e descarta os dados privados do contexto anterior.
      window.location.replace(`${TENDERS_APP_BASE}/`);
    },
  });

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
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Menu de ${userName}`}
        className="flex h-11 min-w-11 items-center justify-center gap-2.5 rounded-xl px-1 transition hover:bg-[rgba(14,196,216,0.08)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0EC4D8] sm:px-2"
      >
        <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[9px] bg-[#0EC4D8] text-[12px] font-bold text-[#04222b]">
          {initials(userName)}
        </span>
        <span className="hidden min-w-0 flex-col items-start sm:flex">
          <span className="max-w-[180px] truncate text-[12.5px] font-bold text-[#E8F4F5]">{userName}</span>
          <span className="max-w-[180px] truncate text-[10.5px] font-medium text-[rgba(14,196,216,0.68)]">{access.account.name}</span>
        </span>
        <ChevronDown size={14} className="hidden text-[rgba(14,196,216,0.4)] sm:block" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900 ${Z_DROPDOWN}`}
        >
          <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{userName}</p>
            {email && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{email}</p>}
          </div>
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setProfileOpen(true); }} className={itemClass}>
            <UserRound size={16} aria-hidden="true" /> Meus dados
          </button>
          {openSettings && <button role="menuitem" type="button" onClick={() => { setOpen(false); openSettings(); }} className={itemClass}>
            <Settings size={16} aria-hidden="true" /> Configurações
          </button>}
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setAccountsOpen(true); }} className={itemClass}>
            <Building2 size={16} aria-hidden="true" /> Trocar de conta
          </button>
          <button role="menuitem" type="button" onClick={signOut} className={itemClass}>
            <LogOut size={16} aria-hidden="true" />
            Sair
          </button>
        </div>
      )}
      <OwnerProfileDialog profile={profileOpen && profile.data ? profile.data.profile : null} onClose={() => setProfileOpen(false)} />
      <Dialog title="Meus dados" open={profileOpen && !profile.data} onClose={() => setProfileOpen(false)} size="sm">
        {access.permissions.manageTeam
          ? profile.isError ? <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} /> : <LoadingBlock />
          : <div className="space-y-2 text-sm"><p>{userName}</p>{email && <p>{email}</p>}</div>}
      </Dialog>
      <Dialog title="Trocar de conta" open={accountsOpen} onClose={() => { setAccountsOpen(false); switchAccount.reset(); }} size="sm">
        <ul className="space-y-2">
          {access.accounts.map(({ id, name }) => (
            <li key={id}><button type="button" disabled={id === access.account.id || switchAccount.isPending} onClick={() => switchAccount.mutate(id)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800">
              {name}{id === access.account.id ? ' (conta atual)' : ''}
            </button></li>
          ))}
        </ul>
        {switchAccount.isError && <LoadError message={switchAccount.error.message} />}
      </Dialog>
    </div>
  );
}
