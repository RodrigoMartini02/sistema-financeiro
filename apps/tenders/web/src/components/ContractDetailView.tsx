import { useState, type ReactNode } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { FileSearch, Paperclip } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { EmptyState } from '@ui/components/EmptyState';
import { contractFilesPath, contractOriginFilesPath, fetchContract, fetchCurrentContractAmendments } from '../services/contractsService';
import { fetchNotice } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { isContractStoreUpdating, type TendersApiError } from '../services/tendersApiError';
import type { ContractDetail } from '../types';
import { contractHistoryEntries } from '../utils/contractHistory';
import { contractOriginView } from '../utils/contractOrigin';
import { formatIsoDate } from '../utils/dates';
import { formatCnpj } from '../utils/labels';
import { formatMoneyValue } from '../utils/money';
import { CnpjLink } from './CnpjLink';
import { ContractAttachmentsDialog, type ContractAttachmentSource } from './ContractAttachmentsDialog';
import { ContractsUpdating, LoadError, LoadingBlock } from './LoadStates';

const CONTRACTS_UPDATING_RETRY_MS = 15_000;
const DETAIL_STALE_MS = 5 * 60_000;
const SPHERE_LABELS: Record<string, string> = { F: 'Federal', E: 'Estadual', M: 'Municipal', D: 'Distrital' };

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

/** Preserva a máscara do documento de pessoa física recebida da API. */
function supplierDocumentLabel(contract: ContractDetail): string | null {
  if (!contract.supplierDocument) return null;
  return contract.supplierPersonType === 'PJ' ? `CNPJ ${formatCnpj(contract.supplierDocument)}` : contract.supplierDocument;
}

function ContractHeader({ contract }: { contract: ContractDetail }) {
  const city = [contract.cityName, contract.state].filter(Boolean).join('/');
  const sphere = contract.governmentSphere ? SPHERE_LABELS[contract.governmentSphere] : undefined;
  const agencyReference = [contract.agencyCnpj ? `CNPJ ${formatCnpj(contract.agencyCnpj)}` : null, city, sphere].filter(Boolean).join(' · ');
  const supplierDocument = supplierDocumentLabel(contract);
  const suffix = `/${contract.contractYear}`;
  const contractNumber = contract.contractNumber?.endsWith(suffix)
    ? contract.contractNumber
    : contract.contractNumber ? `${contract.contractNumber}${suffix}` : `de ${contract.contractYear}`;
  const origin = contractOriginView(contract);

  return (
    <header className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/35">
      <h2 className="mb-3 break-words text-lg font-semibold text-slate-900 dark:text-slate-100">Contrato {contractNumber}</h2>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <dl className="min-w-0 space-y-2">
          <InfoItem label="Órgão">
            <CnpjLink cnpj={contract.agencyCnpj}>{contract.agencyName ?? 'Não informado'}</CnpjLink>
            {agencyReference && <span className="block text-xs text-slate-500 dark:text-slate-400">{agencyReference}</span>}
          </InfoItem>
          {contract.unitName && contract.unitName !== contract.agencyName && <InfoItem label="Unidade">{contract.unitName}</InfoItem>}
          <InfoItem label="Fornecedor">
            <CnpjLink cnpj={contract.supplierDocument}>{contract.supplierName ?? 'Não informado'}</CnpjLink>
            {supplierDocument && <span className="block text-xs text-slate-500 dark:text-slate-400">{supplierDocument}</span>}
          </InfoItem>
        </dl>
        <dl className="grid min-w-0 grid-cols-2 content-start gap-x-4 gap-y-2">
          <InfoItem label="Assinatura">{formatIsoDate(contract.signedAt)}</InfoItem>
          {contract.publishedAt && <InfoItem label="Publicação">{formatIsoDate(contract.publishedAt.slice(0, 10))}</InfoItem>}
          {contract.sourceDate && !contract.signedAt && <InfoItem label="Data na fonte oficial">{formatIsoDate(contract.sourceDate)}</InfoItem>}
          <InfoItem label="Valor inicial">{formatMoneyValue(contract.initialValue)}</InfoItem>
          <InfoItem label="Valor global">{formatMoneyValue(contract.globalValue)}</InfoItem>
        </dl>
        <dl className="min-w-0 space-y-2">
          <InfoItem label="Processo">{contract.processNumber ?? 'Não informado'}</InfoItem>
          {origin.showControlNumber && <InfoItem label="Número de controle">{contract.pncpControlNumber}</InfoItem>}
          {contract.purchaseControlNumber && <InfoItem label="Compra de origem">{contract.purchaseControlNumber}</InfoItem>}
          {(contract.contractTypeName || contract.categoryName) && <div className="grid grid-cols-2 gap-2">
            {contract.contractTypeName && <InfoItem label="Tipo">{contract.contractTypeName}</InfoItem>}
            {contract.categoryName && <InfoItem label="Categoria">{contract.categoryName}</InfoItem>}
          </div>}
        </dl>
      </div>
      {contract.additionalInformation?.trim() && <dl className="mt-3 border-t border-slate-200 pt-2 dark:border-slate-700">
        <InfoItem label="Informação complementar">
          <span className="whitespace-pre-line">{contract.additionalInformation.trim()}</span>
        </InfoItem>
      </dl>}
    </header>
  );
}

function HistoryField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 break-words">
      <dt className="inline">{label}{' '}</dt>
      <dd className="inline tabular-nums text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

function HistoryCard({ title, onAttachments, highlighted = false, note, children }: {
  title: string;
  onAttachments: () => void;
  highlighted?: boolean;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <li className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border px-3 py-2.5 ${
      highlighted ? 'border-brand-200 bg-brand-50/60 dark:border-brand-500/30 dark:bg-brand-500/10'
        : 'border-slate-200 dark:border-slate-700'
    }`}>
      <div className="min-w-0 flex-1 basis-52">
        <h4 className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h4>
        <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">{children}</dl>
        {note && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{note}</p>}
      </div>
      <Button type="button" size="sm" variant="secondary" className="ml-auto shrink-0"
        aria-label={`Anexos · ${title}`} icon={<Paperclip size={14} aria-hidden="true" />} onClick={onAttachments}>
        Anexos
      </Button>
    </li>
  );
}

function ContractDetailContent({ contract }: { contract: ContractDetail }) {
  const [attachments, setAttachments] = useState<{ title: string; source: ContractAttachmentSource } | null>(null);
  const origin = contractOriginView(contract);
  const key = contract.pncpControlNumber;
  const noticeId = contract.originNoticeId;
  const notice = useQuery({
    queryKey: tendersQueryKeys.notice(noticeId ?? 0),
    queryFn: noticeId === null ? skipToken : () => fetchNotice(noticeId),
    staleTime: DETAIL_STALE_MS,
  });
  const needsTerms = contract.origin === 'NATIONAL' && (contract.refreshAmendments ?? contract.amendments === null);
  const terms = useQuery({
    queryKey: tendersQueryKeys.contractAmendments(key),
    queryFn: needsTerms ? () => fetchCurrentContractAmendments(key) : skipToken,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const entries = contractHistoryEntries(contract, notice.data, terms.data ?? contract.amendments ?? []);
  const openAttachments = (title: string, source: ContractAttachmentSource) => setAttachments({ title, source });

  return (
    <article className="grid gap-5">
      <ContractHeader contract={contract} />
      <section aria-label="Histórico do contrato" className="grid gap-3">
        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Histórico do contrato</h3>
        {needsTerms && terms.isPending && <LoadingBlock label="Buscando os aditivos…" />}
        {needsTerms && terms.isError && <LoadError title="Não foi possível carregar os aditivos" message={terms.error.message}
          onRetry={() => void terms.refetch()} retrying={terms.isFetching} />}
        {origin.amendmentsNotice && <p className="text-xs text-slate-600 dark:text-slate-400">{origin.amendmentsNotice}</p>}
        <ol className="grid gap-2">
          {entries.map((entry) => {
            if (entry.kind === 'notice') {
              const title = 'Edital de origem';
              const portalUrl = notice.data?.pncpLink ?? notice.data?.sourceSystemLink ?? contract.originPncpLink;
              return (
                <HistoryCard key={entry.key} title={title} onAttachments={() => openAttachments(title,
                  noticeId === null || contract.archivedOriginFiles
                    ? { kind: 'contract', path: contractOriginFilesPath(key), portalUrl }
                    : { kind: 'notice', noticeId, portalUrl })}>
                  <HistoryField label={notice.data?.publishedAt || !notice.data?.sourceDate ? 'Publicação' : 'Data na fonte oficial'}>
                    {entry.date ? formatIsoDate(entry.date) : 'Não informada'}
                  </HistoryField>
                  {notice.data?.purchaseNumber && <HistoryField label="Número do edital">{notice.data.purchaseNumber}</HistoryField>}
                </HistoryCard>
              );
            }
            if (entry.kind === 'amendment') {
              const { term } = entry;
              const title = [term.type ?? 'Termo', term.number].filter(Boolean).join(' ');
              const attachmentTerm = term.id ?? term.sequence;
              const valueSuffix = term.valueBasis === 'mensal' ? ' mensal' : term.valueBasis === 'periodo' ? ' no período' : '';
              const signedDate = term.signedAt?.slice(0, 10);
              const publicationDate = term.publishedAt?.slice(0, 10);
              const publishedOnSignature = Boolean(publicationDate && publicationDate === signedDate);
              return (
                <HistoryCard key={entry.key} title={title} highlighted={term.changesTerm} onAttachments={() => openAttachments(title,
                  attachmentTerm
                    ? { kind: 'contract', path: contractFilesPath(key, attachmentTerm), portalUrl: origin.documentLink }
                    : { kind: 'portal', portalUrl: origin.documentLink })}>
                  {(signedDate || !publicationDate) && <HistoryField label={publishedOnSignature ? 'Assinatura e publicação' : 'Assinatura'}>
                    {signedDate ? formatIsoDate(signedDate) : 'Não informada'}
                  </HistoryField>}
                  {publicationDate && !publishedOnSignature && <HistoryField label="Publicação">
                    {formatIsoDate(publicationDate)}
                  </HistoryField>}
                  {term.effectiveFrom && <HistoryField label="Início da vigência">{formatIsoDate(term.effectiveFrom)}</HistoryField>}
                  {(term.changesTerm || term.endDate) && <HistoryField label="Nova vigência até">
                    {term.endDate ? formatIsoDate(term.endDate) : 'Não informada'}
                  </HistoryField>}
                  {term.addedValue !== null && <HistoryField label={`Acréscimo${valueSuffix}`}>{formatMoneyValue(term.addedValue)}</HistoryField>}
                  {term.reduction !== undefined && <HistoryField label={`Redução${valueSuffix}`}>{formatMoneyValue(term.reduction)}</HistoryField>}
                  {term.periodValue !== undefined && <HistoryField label="Valor do período">{formatMoneyValue(term.periodValue)}</HistoryField>}
                  {term.updatedTotal !== undefined && <HistoryField label="Total atualizado">{formatMoneyValue(term.updatedTotal)}</HistoryField>}
                </HistoryCard>
              );
            }
            const title = ['Contrato original', contract.contractNumber].filter(Boolean).join(' · ');
            return (
              <HistoryCard key={entry.key} title={title} note={origin.expiryNotice} onAttachments={() => openAttachments(title,
                { kind: 'contract', path: contractFilesPath(key), portalUrl: origin.documentLink })}>
                <HistoryField label={contract.signedAt || !entry.date ? 'Assinatura' : contract.publishedAt ? 'Publicação' : 'Data na fonte oficial'}>
                  {entry.date ? formatIsoDate(entry.date) : 'Não informada'}
                </HistoryField>
                <HistoryField label="Início da vigência">{formatIsoDate(contract.termStart)}</HistoryField>
                <HistoryField label="Fim original">{contract.originalTermEnd ? formatIsoDate(contract.originalTermEnd) : 'Sem data de fim'}</HistoryField>
                {contract.expiresOn !== contract.originalTermEnd && <HistoryField label="Vencimento atual">
                  {contract.expiresOn ? formatIsoDate(contract.expiresOn) : 'Sem data de fim'}
                </HistoryField>}
              </HistoryCard>
            );
          })}
        </ol>
      </section>
      {attachments && <ContractAttachmentsDialog title={attachments.title} source={attachments.source} onClose={() => setAttachments(null)} />}
    </article>
  );
}

/** Contrato pela API, com carregando, não encontrado e erro. */
export function ContractDetailView({ contractKey, live = false }: { contractKey: string; live?: boolean }) {
  const detail = useQuery<ContractDetail, TendersApiError>({
    queryKey: live ? [...tendersQueryKeys.contract(contractKey), 'pncp'] : tendersQueryKeys.contract(contractKey),
    queryFn: () => fetchContract(contractKey, live),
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
  return <ContractDetailContent key={contractKey} contract={detail.data} />;
}
