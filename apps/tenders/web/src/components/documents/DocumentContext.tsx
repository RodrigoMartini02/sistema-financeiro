import type { Ref } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Select } from '@ui/components/form';
import type { DocumentGroup } from '../../../../api/src/domains';
import type { ProposalNoticeOption } from '../../../../api/src/services/proposalAnalysisTypes';
import { fetchProposalDrafts } from '../../services/proposalDraftService';
import { preparationLink } from '../../utils/documentTabs';
import { formatIsoDateTime } from '../../utils/dates';
import { LegacyProposals } from '../LegacyProposals';
import { ProposalDraftsTab, type ProposalGuard } from '../ProposalDraftsTab';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';

export function DocumentContext({ group, account, notices, noticeId, choose, create, guard }: {
  group: DocumentGroup;
  account: number;
  notices: ProposalNoticeOption[];
  noticeId?: number;
  choose: (id: string, draft?: string) => void;
  guard?: Ref<ProposalGuard>;
  create: () => void;
}) {
  const location = useLocation();
  const current = notices.find(n => n.id === noticeId);
  return <>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 flex-auto basis-72 text-sm font-medium">
        Edital
        <Select className="mt-1 w-full" aria-label="Edital" value={noticeId ?? ''} onChange={e => choose(e.target.value)}>
          <option value="">Todos os editais</option>
          {noticeId && !current && <option value={noticeId}>Edital {noticeId}</option>}
          {notices.map(n => <option key={n.id} value={n.id}>{n.number ?? n.id} · {n.agency}</option>)}
        </Select>
      </label>
      {group === 'proposta' && !noticeId && <LegacyProposals />}
      {group === 'declaracoes' && <Button icon={<Plus size={16} />} onClick={create}>Nova declaração</Button>}
      {group !== 'proposta' && noticeId && <Link className="ui-button tenders-primary-link inline-flex items-center justify-center rounded-xl px-4 text-sm font-semibold"
        state={{ documentList: location.state?.documentList }} to={preparationLink(noticeId, group)}>
        Preparar licitação
      </Link>}
    </div>
    {group === 'proposta' && (noticeId
      ? <ProposalDraftsTab key={noticeId} accountId={account} noticeId={noticeId} inline choice={current} guard={guard} />
      : <ProposalList account={account} notices={notices} choose={choose} />)}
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
