import type { Ref } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DocumentGroup } from '../../../../api/src/domains';
import type { ProposalNoticeOption } from '../../../../api/src/services/proposalAnalysisTypes';
import { fetchProposalDrafts } from '../../services/proposalDraftService';
import { formatIsoDateTime } from '../../utils/dates';
import { LegacyProposals } from '../LegacyProposals';
import { ProposalDraftsTab, type ProposalGuard } from '../ProposalDraftsTab';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { NoticeSelect } from './DocumentsToolbar';
import { RequirementsPanel } from './RequirementsPanel';

/** O que o edital traz para a aba: as exigências em Habilitação e Declarações; em Proposta, a escolha dele e a proposta. */
export function DocumentContext({ group, account, notices, noticeId, choose, guard, canConfigureAi, openProposal }: {
  group: DocumentGroup;
  account: number;
  notices: ProposalNoticeOption[];
  noticeId?: number;
  choose: (id: string, draft?: string) => void;
  guard?: Ref<ProposalGuard>;
  canConfigureAi: boolean;
  openProposal: () => void;
}) {
  if (group !== 'proposta') {
    return noticeId ? <RequirementsPanel key={noticeId} account={account} noticeId={noticeId} group={group}
      canConfigure={canConfigureAi} onOpenProposal={openProposal} /> : null;
  }
  return <>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 flex-auto basis-72 text-sm font-medium">
        Edital
        <NoticeSelect className="mt-1 w-full" notices={notices} noticeId={noticeId} onChange={choose} />
      </label>
      {!noticeId && <LegacyProposals />}
    </div>
    {noticeId
      ? <ProposalDraftsTab key={noticeId} accountId={account} noticeId={noticeId} inline guard={guard}
          choice={notices.find(n => n.id === noticeId)} />
      : <ProposalList account={account} notices={notices} choose={choose} />}
  </>;
}

function ProposalList({ account, notices, choose }: {
  account: number;
  notices: ProposalNoticeOption[];
  choose: (id: string, draft: string) => void;
}) {
  const drafts = useQuery({
    queryKey: ['tenders', 'proposal-drafts', account],
    queryFn: ({ signal }) => fetchProposalDrafts(signal),
  });
  if (drafts.isPending) return <LoadingBlock label="Carregando propostas…" />;
  if (drafts.isError) return <LoadError message={drafts.error.message} onRetry={() => void drafts.refetch()} />;
  const rows = drafts.data.filter(draft => draft.noticeId);
  if (!rows.length) return <p className="text-sm text-slate-600 dark:text-slate-300">
    {notices.length
      ? 'Selecione um edital para preparar a proposta.' : 'Nenhum edital em Vou participar.'}
  </p>;
  return <CompactTable label="Propostas de preços" items={rows} getKey={row => row.id}
    rowAction={{ label: row => 'Abrir ' + row.title, run: row =>
      choose(String(row.noticeId), row.id) }}
    columns={[
      { key: 'name', label: 'Proposta', render: row => row.title },
      { key: 'notice', label: 'Edital', render: row => notices.find(n => n.id === row.noticeId)?.number ?? row.noticeId },
      { key: 'version', label: 'Versão', render: row => row.adaptationId
        ? <button type="button" className="text-brand-700 underline dark:text-cyan-300"
            onClick={() => choose(String(row.noticeId), row.adaptationId!)}>Abrir readequada</button>
        : 'Original' },
      { key: 'updated', label: 'Atualizado', render: row => formatIsoDateTime(row.updatedAt) },
    ]} />;
}
