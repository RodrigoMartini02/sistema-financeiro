import { Clock, FileWarning, Lock } from 'lucide-react';
import { Button } from '@ui/components/button';
import { BillingPanel } from '../components/BillingPanel';
import { RequiredDocumentsList } from '../components/RequiredDocumentsList';
import { logout } from '../services/session';
import type { ExpiredSubscriptionInfo } from '../types';
import { TENDERS_PUBLIC_ADDRESS } from '../utils/loginAddress';

// Telas de entrada: dependente sem acesso, assinatura vencida, documentos obrigatórios pendentes e falha na conferência.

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

function GateActions() {
  return (
    <div className="mt-5 flex justify-center">
      <Button type="button" variant="secondary" onClick={signOut}>
        Sair
      </Button>
    </div>
  );
}

/** Dependente sem acesso liberado (403): pedir ao titular da empresa. */
export function NoAccessScreen() {
  return (
    <GateCard>
      <Lock size={28} className="mx-auto text-slate-400" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-100">Sua conta não tem acesso a Licitações</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        O titular da conta ainda não liberou o seu acesso ao módulo. Peça a ele em Configurações → Dependentes.
      </p>
      <GateActions />
    </GateCard>
  );
}

/** Documento obrigatório faltando ou vencido (task F): anexar aqui mesmo libera o app. */
export function PendingDocumentsScreen({ accountId, accountName, titular, onComplete }: {
  accountId: number;
  accountName: string;
  titular: boolean;
  onComplete: () => void;
}) {
  return (
    <GateCard wide>
      <FileWarning size={28} className="mx-auto text-amber-500" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-slate-100">Documentos obrigatórios</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {titular
          ? <>Para usar Licitações na conta <strong>{accountName}</strong>, anexe os documentos da empresa e das pessoas sem login. Os vencidos precisam de um arquivo novo.</>
          : <>Para usar Licitações na conta <strong>{accountName}</strong>, anexe os seus documentos. Os vencidos precisam de um arquivo novo.</>}
      </p>
      <div className="mt-5 text-left">
        <RequiredDocumentsList accountId={accountId} canManageTeam={titular} onComplete={onComplete} />
      </div>
      <GateActions />
    </GateCard>
  );
}

/** Assinatura vencida (402): o titular assina aqui mesmo; o dependente pede ao titular. */
export function ExpiredScreen({ info, message }: { info: ExpiredSubscriptionInfo | null; message: string }) {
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
      <GateActions />
    </GateCard>
  );
}
