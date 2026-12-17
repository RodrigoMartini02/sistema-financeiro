import type { ContractAmendment, ContractDetail, NoticeDetail } from '../types';

type HistoryEntry = { key: string; date: string | null } & (
  { kind: 'notice' | 'contract' } | { kind: 'amendment'; term: ContractAmendment }
);

type ContractDates = Pick<ContractDetail, 'signedAt' | 'publishedAt' | 'sourceDate' | 'originNoticeId' | 'originPncpLink' | 'archivedOriginFiles'>;
const stageOrder = { notice: 0, contract: 1, amendment: 2 };

export function contractHistoryEntries(
  contract: ContractDates,
  notice: Pick<NoticeDetail, 'publishedAt' | 'sourceDate'> | undefined,
  amendments: readonly ContractAmendment[],
): HistoryEntry[] {
  const entries: HistoryEntry[] = [{
    kind: 'contract',
    key: 'contract',
    date: (contract.signedAt ?? contract.publishedAt ?? contract.sourceDate)?.slice(0, 10) ?? null,
  }];
  if (contract.originNoticeId !== null || contract.originPncpLink || contract.archivedOriginFiles) {
    entries.push({ kind: 'notice', key: 'notice', date: (notice?.publishedAt ?? notice?.sourceDate)?.slice(0, 10) ?? null });
  }
  for (const [index, term] of amendments.entries()) {
    entries.push({ kind: 'amendment', key: `amendment-${term.id ?? index}`,
      date: (term.signedAt ?? term.publishedAt)?.slice(0, 10) ?? null, term });
  }

  return entries.sort((left, right) => {
    const dateOrder = (right.date ?? '').localeCompare(left.date ?? '');
    if (dateOrder !== 0) return dateOrder;
    if (left.kind === 'amendment' && right.kind === 'amendment') {
      return (right.term.sequence ?? 0) - (left.term.sequence ?? 0);
    }
    return stageOrder[right.kind] - stageOrder[left.kind];
  });
}
