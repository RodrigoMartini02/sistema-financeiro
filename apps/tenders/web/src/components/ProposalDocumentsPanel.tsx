import { useId, useState } from 'react';
import { Button } from '@ui/components/button';
import { Field, Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { findDocumentType } from '../../../api/src/domains';
import { useDomainLists } from '../hooks/useDomainLists';
import { useOpenVaultDocument, useVaultDocuments } from '../hooks/useVault';
import type { ProposalDocument, ProposalRequirement } from '../services/proposalDraftService';
import { formatIsoDate } from '../utils/dates';
import { proposalDocumentIssue, proposalRequirementIssue } from '../utils/proposalDocuments';
import { documentTypeName } from '../utils/vault';
import { LoadingBlock, LoadError } from './LoadStates';
import { FilePreviewButton } from './AttachmentPreviewDialog';
import { DocumentDateField } from './DocumentDateField';

interface Props {
  noticeId:number|null;
  disabled: boolean;
  referenceDate: string;
  noticeDeadline: string | null;
  currentDeadline: string | null;
  requirements: ProposalRequirement[];
  selected: ProposalDocument[];
  onReferenceDate: (value: string) => void;
  onConfirmDeadline: () => void;
  onRequirements: (value: ProposalRequirement[]) => void;
  onSelection: (value: ProposalDocument[]) => void;
}

export function ProposalDocumentsPanel({
  noticeId,disabled, referenceDate, noticeDeadline, currentDeadline, requirements, selected,
  onReferenceDate, onConfirmDeadline, onRequirements, onSelection,
}: Props) {
  const documents = useVaultDocuments();
  const lists = useDomainLists();
  const opener = useOpenVaultDocument();
  const idPrefix = useId();
  const [newType, setNewType] = useState('');
  const types = lists.data?.documentTypes;
  const available = (documents.data?.items ?? []).filter((item) => (!item.originNoticeId||item.originNoticeId===noticeId)&&item.current && !item.supersededAt && item.version);
  const recordsById = new Map(documents.data?.items.map((item) => [item.id, item]));
  const selectedIds = new Set(selected.map(({ id }) => id));
  const savedIds = new Set(available.map(({ id }) => id));
  const rows = [...selected.filter(({ id }) => !savedIds.has(id)), ...available];
  const deadlineChanged = noticeDeadline !== currentDeadline;
  const needsReferenceDate = !referenceDate && rows.length > 0;

  return (
    <fieldset disabled={disabled} aria-labelledby={idPrefix + '-heading'}
      className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 id={idPrefix + '-heading'} className="text-sm font-medium">Documentos da proposta</h2>
        {selectedIds.size > 0 && <span className="text-xs tabular-nums text-slate-500">
          {selectedIds.size} {selectedIds.size === 1 ? 'selecionado' : 'selecionados'}
        </span>}
      </div>
      {deadlineChanged && <InfoBanner variant="warn">O encerramento publicado mudou. Confira a data usada para os documentos.</InfoBanner>}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 basis-36">
          <Field label="Data de conferência" htmlFor={idPrefix + '-date'}>
            <DocumentDateField id={idPrefix + '-date'} label="Data de conferência" value={referenceDate} onChange={onReferenceDate}
              aria-describedby={needsReferenceDate ? idPrefix + '-date-hint' : undefined} />
          </Field>
        </div>
        {(currentDeadline || deadlineChanged) && <Button type="button" size="sm" variant="secondary" onClick={onConfirmDeadline}>
          {currentDeadline ? 'Usar data de encerramento' : 'Confirmar alteração de prazo'}
        </Button>}
      </div>
      {needsReferenceDate && <p id={idPrefix + '-date-hint'} className="text-xs text-slate-500">Informe a data para conferir as validades.</p>}
      <div className="grid min-w-0 gap-2">
        {requirements.map((requirement, index) => {
          const issue = proposalRequirementIssue(requirement, selected, referenceDate);
          const label = documentTypeName(types, requirement.type);
          return <div key={requirement.type} className="flex flex-wrap items-end gap-2 border-b border-slate-100 pb-2 text-sm dark:border-slate-700">
            <div className="mr-auto min-w-0 basis-full break-words">
              <div>{label}</div>
              <div className={issue ? 'text-xs text-amber-800 dark:text-amber-300' : 'text-xs text-slate-500'}>
                {issue ?? 'Prazo conferido'}
              </div>
            </div>
            <div className="min-w-0 basis-36">
              <Field label="Dias desde a emissão" htmlFor={idPrefix + index}>
                <Input id={idPrefix + index} aria-label={'Dias desde a emissão de ' + label} type="number" min={1} max={3650}
                  value={requirement.maxAgeDays ?? ''} placeholder="Sem limite"
                  onChange={(event) => {
                    const value = event.target.value;
                    onRequirements(requirements.map((item) => item.type === requirement.type
                      ? { ...item, maxAgeDays: value === '' ? null : Number(value) } : item));
                  }} />
              </Field>
            </div>
            <Button type="button" size="sm" variant="ghost"
              onClick={() => onRequirements(requirements.filter((item) => item.type !== requirement.type))}>Remover exigência</Button>
          </div>;
        })}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <Field label="Tipo exigido" htmlFor={idPrefix + '-type'}>
            <Select id={idPrefix + '-type'} className="min-w-0 text-ellipsis" value={newType} onChange={(event) => setNewType(event.target.value)}>
              <option value="">Selecione um tipo</option>
              {(types ?? []).filter(({ id, legacy }) => !legacy && !requirements.some((item) => item.type === id)).map(({ id, name }) =>
                <option key={id} value={id}>{name}</option>)}
            </Select>
          </Field>
          <Button type="button" size="sm" variant="secondary" disabled={!newType} onClick={() => {
            onRequirements([...requirements, { type: newType, maxAgeDays: null }]);
            setNewType('');
          }}>Adicionar exigência</Button>
        </div>
      </div>
      {lists.isError && <LoadError message={lists.error.message} onRetry={() => void lists.refetch()} retrying={lists.isFetching} />}
      {documents.isPending && <LoadingBlock label="Carregando os arquivos da conta…" />}
      {documents.isError && <LoadError message={documents.error.message} onRetry={() => void documents.refetch()} retrying={documents.isFetching} />}
      {documents.isSuccess && rows.length === 0 && <p className="text-sm text-slate-500">Nenhum arquivo disponível em Documentos da empresa.</p>}
      {rows.length > 0 && <ul aria-label="Arquivos da conta" className="max-h-[min(48vh,24rem)] divide-y divide-slate-100 overflow-y-auto border-t border-slate-100 pr-1 dark:divide-slate-700 dark:border-slate-700">
        {rows.map((row) => {
          const saved = selected.find(({ id }) => id === row.id);
          const document = saved ?? row;
          const older = document.supersededAt || recordsById.get(document.id)?.current === false;
          const requirement = requirements.find(({ type }) => type === document.type);
          const issue = proposalDocumentIssue(document, referenceDate, requirement?.maxAgeDays ?? null);
          const visibleIssue = needsReferenceDate && issue === 'Informe a data de conferência' ? null : issue;
          const canRenew = saved && older && findDocumentType(document.type)?.latestOnly;
          const replacement = canRenew && available.find((candidate) => candidate.type === document.type
            && candidate.personId === document.personId && !selectedIds.has(candidate.id)
            && !proposalDocumentIssue(candidate, referenceDate, requirement?.maxAgeDays ?? null));
          return <li key={document.id} className="flex items-center gap-2 py-2 text-sm">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={selectedIds.has(document.id)} onChange={(event) =>
                onSelection(event.target.checked ? [...selected, document] : selected.filter(({ id }) => id !== document.id))} />
              <span className="min-w-0 break-words">
                <span className="block">{document.fileName}</span>
                <span className="block text-xs text-slate-500">
                  {documentTypeName(types, document.type)}
                  {document.validUntil ? ' · Válido até ' + formatIsoDate(document.validUntil) : ''}
                  {document.reviewOn ? ' · Revisar em ' + formatIsoDate(document.reviewOn) : ''}
                  {older ? ' · Via anterior' : ''}
                  {visibleIssue ? ' · ' + visibleIssue : ''}
                </span>
              </span>
            </label>
            {replacement && <Button type="button" size="sm" variant="secondary" title={replacement.fileName}
              onClick={() => onSelection(selected.map((item) => item.id === document.id ? replacement : item))}>
              Usar via atual
            </Button>}
            <FilePreviewButton filename={document.fileName} compact disabled={documents.data?.storageAvailable === false}
              onClick={() => opener.open(document)} />
          </li>;
        })}
      </ul>}
      {opener.preview}
    </fieldset>
  );
}
