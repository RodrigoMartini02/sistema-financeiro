import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FileSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@ui/components/EmptyState';
import { getLocalTodayIso } from '@ui/utils/date';
import { contractFilesPath, fetchContract, fetchContractFiles, fetchCurrentContractAmendments } from '../services/contractsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating, type TendersApiError } from '../services/tendersApiError';
import type { ContractAmendment, ContractDetail } from '../types';
import { sentenceText } from '../utils/sentenceText';
import { contractOriginView } from '../utils/contractOrigin';
import { formatIsoDate } from '../utils/dates';
import { formatCnpj } from '../utils/labels';
import { formatMoneyValue } from '../utils/money';
import { CnpjLink } from './CnpjLink';
import { ContractBadges, ExpiryBadge } from './ContractBadges';
import { ContractFavoriteButton } from './FavoriteButton';
import { ContractsUpdating, LoadError, LoadingBlock } from './LoadStates';
import { TenderDocumentList } from './TenderDocumentList';

// Detalhe do contrato (plano .plans/licitacoes-contratos-a-vencer.md, Parte B):
// no painel lateral de "Contratos a vencer" (?contrato=) e na rota /contratos/:chave.

const linkClass =
  'inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-brand-300';

/** De quanto em quanto tempo a tela tenta de novo enquanto os contratos estão sendo atualizados. */
const CONTRACTS_UPDATING_RETRY_MS = 15_000;

const SPHERE_LABELS: Record<string, string> = { F: 'Federal', E: 'Estadual', M: 'Municipal', D: 'Distrital' };

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-3">
      <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

/** "CNPJ 00.000.000/0000-00" ou, na pessoa física, o CPF mascarado como veio. */
function supplierDocumentLabel(contract: ContractDetail): string | null {
  if (!contract.supplierDocument) return null;
  return contract.supplierPersonType === 'PJ' ? `CNPJ ${formatCnpj(contract.supplierDocument)}` : contract.supplierDocument;
}

function ContractFiles({ path, portalUrl }: { path: string; portalUrl?: string | null }) {
  const files = useQuery({
    queryKey: tendersQueryKeys.contractFiles(path),
    queryFn: () => fetchContractFiles(path),
    staleTime: 5 * 60_000,
  });
  if (files.isPending) return <LoadingBlock label="Buscando os arquivos…" />;
  if (files.isError) {
    return <LoadError title="Não foi possível carregar os arquivos" message={files.error.message}
      onRetry={() => void files.refetch()} retrying={files.isFetching} />;
  }
  return <TenderDocumentList files={files.data} path={path} portalUrl={portalUrl} />;
}

function AmendmentFiles({ path, portalUrl }: { path: string; portalUrl: string | null }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="mt-2 grid gap-2" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer text-xs font-semibold text-brand-700 dark:text-brand-300">Arquivos do termo</summary>
      {expanded && <div className="mt-2"><ContractFiles path={path} portalUrl={portalUrl} /></div>}
    </details>
  );
}

function AmendmentsList({
  amendments,
  contractKey,
  portalUrl,
  notice,
}: {
  amendments: ContractAmendment[];
  contractKey: string;
  portalUrl: string | null;
  /** Texto no lugar da lista, quando a origem do contrato não informa aditivos. */
  notice: string | null;
}) {
  if (notice !== null) {
    return <p className="text-sm text-slate-600 dark:text-slate-300">{notice}</p>;
  }
  if (amendments.length === 0) {
    return <p className="text-sm text-slate-600 dark:text-slate-300">Nenhum aditivo ou rescisão publicado.</p>;
  }
  return (
    <ol className="grid grid-cols-1 gap-2">
      {[...amendments].reverse().map((term, index) => (
        <li
          key={`${term.sequence ?? 'sem'}-${index}`}
          className={`rounded-xl border px-3 py-2 ${
            term.changesTerm ? 'border-brand-200 bg-brand-50/60 dark:border-brand-500/30 dark:bg-brand-500/10' : 'border-slate-200 dark:border-slate-700'
          }`}
        >
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {term.type ?? 'Termo'}
            {term.number ? ` ${term.number}` : ''}
          </p>
          <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <div>
              <dt className="inline">Assinatura: </dt>
              <dd className="inline font-semibold tabular-nums">{formatIsoDate(term.signedAt)}</dd>
            </div>
            {term.changesTerm && (
              <div>
                <dt className="inline">Nova vigência até: </dt>
                <dd className="inline font-semibold tabular-nums">{term.endDate ? formatIsoDate(term.endDate) : 'não informada'}</dd>
              </div>
            )}
            {term.addedValue !== null && (
              <div>
                <dt className="inline">Valor acrescido: </dt>
                <dd className="inline font-semibold">{formatMoneyValue(term.addedValue)}</dd>
              </div>
            )}
          </dl>
          {term.sequence !== null && term.sequence > 0
            && <AmendmentFiles path={contractFilesPath(contractKey, term.sequence)} portalUrl={portalUrl} />}
        </li>
      ))}
    </ol>
  );
}

function ContractAmendments({ contract, portalUrl, notice }: {
  contract: ContractDetail;
  portalUrl: string | null;
  notice: string | null;
}) {
  const key = contract.pncpControlNumber;
  const needsLookup = contract.origin === 'NATIONAL' && contract.amendments === null;
  const terms = useQuery({
    queryKey: tendersQueryKeys.contractAmendments(key),
    queryFn: () => fetchCurrentContractAmendments(key),
    enabled: needsLookup,
    staleTime: 5 * 60_000,
  });
  if (needsLookup && terms.isPending) return <LoadingBlock label="Buscando os aditivos…" />;
  if (needsLookup && terms.isError) {
    return <LoadError title="Não foi possível carregar os aditivos" message={terms.error.message}
      onRetry={() => void terms.refetch()} retrying={terms.isFetching} />;
  }
  return <AmendmentsList amendments={contract.amendments ?? terms.data ?? []} contractKey={key} portalUrl={portalUrl} notice={notice} />;
}

interface ContractDetailContentProps {
  contract: ContractDetail;
  /** No painel lateral: mostra o atalho para a página do contrato. */
  inDrawer: boolean;
}

export function ContractDetailContent({ contract }: ContractDetailContentProps) {
  const todayIso = getLocalTodayIso();
  const city = [contract.cityName, contract.state].filter(Boolean).join('/');
  const sphere = contract.governmentSphere ? SPHERE_LABELS[contract.governmentSphere] : undefined;
  const supplierDocument = supplierDocumentLabel(contract);
  const origin = contractOriginView(contract);

  return (
    <article className="grid grid-cols-1 gap-6">
      <header className="grid grid-cols-1 gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <ContractBadges contract={contract} />
          <ExpiryBadge expiresOn={contract.expiresOn} todayIso={todayIso} />
        </div>
        <h2 className="text-base font-semibold leading-snug text-slate-900 dark:text-slate-100 sm:text-lg">{sentenceText(contract.contractObject)}</h2>
        <div className="flex flex-wrap items-start gap-2">
          <ContractFavoriteButton contract={contract} variant="labeled" />
          {contract.originNoticeId !== null ? (
            <Link to={`/editais/${contract.originNoticeId}`} className={linkClass}>
              <FileSearch size={14} aria-hidden="true" />
              Edital de origem
            </Link>
          ) : (
            contract.originPncpLink && (
              <a href={contract.originPncpLink} target="_blank" rel="noopener noreferrer" className={linkClass}>
                <ExternalLink size={14} aria-hidden="true" />
                Ver edital de origem
              </a>
            )
          )}
        </div>
      </header>

      <Section title="Vigência">
        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <InfoItem label="Início">{formatIsoDate(contract.termStart)}</InfoItem>
          <InfoItem label="Fim original">{contract.originalTermEnd ? formatIsoDate(contract.originalTermEnd) : 'Sem data de fim'}</InfoItem>
          <InfoItem label="Vencimento atual">
            <span className="font-semibold">{contract.expiresOn ? formatIsoDate(contract.expiresOn) : 'Sem data de fim'}</span>
          </InfoItem>
        </dl>
        {origin.expiryNotice && <p className="text-xs text-slate-500 dark:text-slate-400">{origin.expiryNotice}</p>}
      </Section>

      <Section title="Arquivos do contrato">
        {contract.origin === 'FEDERAL'
          ? <TenderDocumentList files={[]} path={contractFilesPath(contract.pncpControlNumber)} portalUrl={origin.documentLink} />
          : <ContractFiles path={contractFilesPath(contract.pncpControlNumber)} portalUrl={origin.documentLink} />}
      </Section>

      <Section title="Aditivos e rescisões">
        <ContractAmendments contract={contract} portalUrl={origin.documentLink} notice={origin.amendmentsNotice} />
      </Section>

      <Section title="Contrato">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <InfoItem label="Órgão">
            {contract.agencyName ? <CnpjLink cnpj={contract.agencyCnpj}>{contract.agencyName}</CnpjLink> : 'Não informado'}
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {[contract.agencyCnpj ? `CNPJ ${formatCnpj(contract.agencyCnpj)}` : null, sphere].filter(Boolean).join(' · ')}
            </span>
          </InfoItem>
          {contract.unitName && contract.unitName !== contract.agencyName && <InfoItem label="Unidade">{contract.unitName}</InfoItem>}
          <InfoItem label="Município/UF">{city || 'Não informado'}</InfoItem>
          <InfoItem label="Tipo">{contract.contractTypeName ?? 'Não informado'}</InfoItem>
          <InfoItem label="Categoria">{contract.categoryName ?? 'Não informada'}</InfoItem>
          <InfoItem label="Número do contrato">{contract.contractNumber ?? 'Não informado'}</InfoItem>
          <InfoItem label="Processo">{contract.processNumber ?? 'Não informado'}</InfoItem>
          <InfoItem label="Ano">{contract.contractYear}</InfoItem>
          <InfoItem label="Assinatura">{formatIsoDate(contract.signedAt)}</InfoItem>
          {contract.publishedAt && <InfoItem label="Publicação">{formatIsoDate(contract.publishedAt.slice(0, 10))}</InfoItem>}
          {contract.sourceDate && !contract.signedAt && <InfoItem label="Data na fonte oficial">{formatIsoDate(contract.sourceDate)}</InfoItem>}
          {origin.showControlNumber && <InfoItem label="Número de controle">{contract.pncpControlNumber}</InfoItem>}
          {contract.purchaseControlNumber && <InfoItem label="Compra de origem">{contract.purchaseControlNumber}</InfoItem>}
        </dl>
      </Section>

      <Section title="Fornecedor e valores">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <InfoItem label="Fornecedor">
            <CnpjLink cnpj={contract.supplierDocument}>{contract.supplierName ?? 'Não informado'}</CnpjLink>
            {supplierDocument && <span className="block text-xs text-slate-500 dark:text-slate-400">{supplierDocument}</span>}
          </InfoItem>
          <InfoItem label="Valor inicial">{formatMoneyValue(contract.initialValue)}</InfoItem>
          <InfoItem label="Valor global">{formatMoneyValue(contract.globalValue)}</InfoItem>
          <div className="sm:col-span-2">
            <InfoItem label="Informação complementar">
              <span className="whitespace-pre-line">{contract.additionalInformation?.trim() || 'Não informada'}</span>
            </InfoItem>
          </div>
        </dl>
      </Section>
    </article>
  );
}

/** Contrato pela API, com carregando, não encontrado e erro. */
export function ContractDetailView({ contractKey, inDrawer }: { contractKey: string; inDrawer: boolean }) {
  const detail = useQuery<ContractDetail, TendersApiError>({
    queryKey: tendersQueryKeys.contract(contractKey),
    queryFn: () => fetchContract(contractKey),
    // Contratos sendo atualizados: não é falha, e a tela tenta de novo sozinha.
    refetchInterval: (query) => (isContractStoreUpdating(query.state.error) ? CONTRACTS_UPDATING_RETRY_MS : false),
  });

  if (detail.isPending) return <LoadingBlock label="Abrindo o contrato…" />;
  if (detail.isError) {
    if (detail.error.status === 404) {
      return (
        <EmptyState
          icon={FileSearch}
          title="Contrato não encontrado."
          description="Confira o link ou procure o contrato pelo número em Contratos a vencer."
          action={
            <Link to="/contratos" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
              Ir para Contratos a vencer
            </Link>
          }
        />
      );
    }
    if (isContractStoreUpdating(detail.error)) {
      return <ContractsUpdating message={detail.error.message} onRetry={() => void detail.refetch()} retrying={detail.isFetching} />;
    }
    return <LoadError title="Não foi possível abrir o contrato" message={detail.error.message} onRetry={() => void detail.refetch()} retrying={detail.isFetching} />;
  }
  return <ContractDetailContent contract={detail.data} inDrawer={inDrawer} />;
}
