import type { ProposalLine } from '../../../api/src/services/proposalPricing';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

export interface ProposalSummary {
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
}

export interface ProposalDraft extends ProposalSummary {
  items: ProposalLine[];
}

export function fetchProposalDrafts(signal: AbortSignal) {
  return tendersSummaryRequest<ProposalSummary[]>('/proposal-drafts', signal);
}

export function fetchProposalDraft(id: string, signal?: AbortSignal) {
  return tendersSummaryRequest<ProposalDraft>('/proposal-drafts/' + id, signal);
}

export function saveProposalDraft({ id, title, revision, items }: Omit<ProposalDraft, 'updatedAt'>) {
  return tendersRequest<ProposalDraft>('/proposal-drafts/' + id, {
    method: 'PUT', body: JSON.stringify({ title, revision, items }),
  });
}
