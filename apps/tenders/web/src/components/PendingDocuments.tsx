import { FileWarning } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { PENDING_DOCUMENTS_PATH } from '../utils/documentGate';
import { PageHeader } from './PageHeader';
import { RequiredDocumentsList } from './RequiredDocumentsList';

// Documento obrigatório pendente (task F, revisto em 26/12): a faixa avisa em todas as telas e a lista abre na página de
// pendências e no lugar das telas de preparar a licitação e do Comercial, que esperam os documentos.

function pendingText(pending: number): string {
  return pending === 1 ? 'Há 1 documento obrigatório pendente.' : `Há ${pending} documentos obrigatórios pendentes.`;
}

/** Faixa fixa no topo enquanto faltar ou vencer um documento obrigatório de quem entrou. */
export function PendingDocumentsBanner({ pending }: { pending: number }) {
  return (
    <div role="status" className="mb-4 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
      <FileWarning size={18} className="shrink-0 text-amber-500" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {pendingText(pending)} A consulta segue liberada; preparar licitações e o Comercial esperam os documentos.
      </span>
      <Link to={PENDING_DOCUMENTS_PATH} className="font-semibold text-amber-900 underline underline-offset-2 hover:no-underline dark:text-amber-100">
        Anexar agora
      </Link>
    </div>
  );
}

/**
 * A lista dos documentos obrigatórios de quem entrou: o titular responde pela empresa, por ele e pelas fichas sem login;
 * o dependente, pelos dele. Ao zerar as pendências, `onComplete` confere o acesso de novo e a tela presa abre.
 */
export function PendingDocumentsPanel({ access, onComplete, gated = false }: {
  access: Pick<TenderAccess, 'account' | 'role'>;
  onComplete: () => void;
  /** Aberta no lugar de uma tela que espera os documentos. */
  gated?: boolean;
}) {
  const titular = access.role === 'TITULAR';
  const subject = titular
    ? 'os documentos da empresa, os seus e os das pessoas sem login'
    : 'os seus documentos';
  return (
    <section className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Documentos obrigatórios"
        subtitle={gated
          ? `Esta área usa os documentos da conta ${access.account.name}. Anexe ${subject} para continuar; os vencidos precisam de um arquivo novo.`
          : `Anexe ${subject} da conta ${access.account.name}. Os vencidos precisam de um arquivo novo. Enquanto isso, a consulta de editais e contratos segue liberada.`}
      />
      <RequiredDocumentsList accountId={access.account.id} canManageTeam={titular} onComplete={onComplete} />
    </section>
  );
}
