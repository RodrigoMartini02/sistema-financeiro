import { Clock, Lock } from 'lucide-react';
import { Button } from '@ui/components/button';
import { BillingPanel } from '../components/BillingPanel';
import { logout } from '../services/session';
import type { ExpiredSubscriptionInfo } from '../types';
import { TENDERS_PUBLIC_ADDRESS } from '../utils/loginAddress';

// Telas de entrada: dependente sem acesso e assinatura vencida. "Conferir de novo" relê o acesso sem sair: o titular pode
// liberar o acesso ou renovar enquanto a tela está aberta (o app também confere ao voltar para a aba).

function GateCard({ wide = false, children }: { wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 p-4 dark:bg-slate-950">
      <div
        className={`w-full ${wide ? 'max-w-lg' : 'max-w-md'} rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900`}
      >
        {children}
      </div>
    </div>
  );
}
function signOut() {
  logout();
  window.location.replace(TENDERS_PUBLIC_ADDRESS);
}

/** Conferir o acesso de novo, sem sair. */
export interface GateRetry {
  onRetry: () => void;
  retrying: boolean;
}

function GateActions({ retry }: { retry?: GateRetry }) {
  return (
    <div className="mt-5 flex justify-center gap-2">
      {retry && (
        <Button type="button" onClick={retry.onRetry} disabled={retry.retrying}>
          {retry.retrying ? 'Conferindo…' : 'Conferir de novo'}
        </Button>
      )}
      <Button type="button" variant="secondary" onClick={signOut}>
        Sair
      </Button>
    </div>
  );
}

/** Dependente sem acesso liberado (403): pedir ao titular da empresa. */
export function NoAccessScreen({ retry }: { retry?: GateRetry }) {
  return (
    <GateCard>
      <Lock size={28} className="mx-auto text-slate-400" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-100">Sua conta não tem acesso a Licitações</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        O titular da conta ainda não liberou o seu acesso ao módulo. Peça a ele em Configurações → Dependentes.
      </p>
      <GateActions retry={retry} />
    </GateCard>
  );
}

/** Assinatura vencida (402): o titular assina aqui mesmo; o dependente pede ao titular. */
export function ExpiredScreen({ info, message, retry }: { info: ExpiredSubscriptionInfo | null; message: string; retry?: GateRetry }) {
  if (info?.role === 'TITULAR') {
    return (
      <GateCard wide>
        <Clock size={28} className="mx-auto text-amber-500" aria-hidden="true" />
        <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-100">A assinatura de Licitações venceu</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Conta <strong>{info.account.name}</strong>. Assine para voltar a ver os editais e a receber os avisos. As suas buscas e o acompanhamento continuam guardados.
        </p>
        <div className="mt-5 text-left">
          <BillingPanel accountId={info.account.id} />
        </div>
        <GateActions />
      </GateCard>
    );
  }

  return (
    <GateCard>
      <Clock size={28} className="mx-auto text-amber-500" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-100">A assinatura de Licitações venceu</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{message}</p>
      <GateActions retry={retry} />
    </GateCard>
  );
}
