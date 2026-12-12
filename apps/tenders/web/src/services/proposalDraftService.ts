import type { ProposalLine } from '../../../api/src/services/proposalPricing';
import type { VaultDocument } from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

export interface ProposalSummary {
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
  noticeId?: number | null;
}

export type ProposalDocument = Pick<VaultDocument, 'id' | 'type' | 'personId' | 'fileName' | 'issuedOn' | 'validUntil'
  | 'reviewOn' | 'signatureConfirmedAt' | 'supersededAt' | 'version'>;

export interface ProposalRequirement {
  type: string;
  maxAgeDays: number | null;
}

export interface ProposalDraft extends ProposalSummary {
  items: ProposalLine[];
  referenceDate?: string | null;
  noticeDeadline?: string | null;
  currentDeadline?: string | null;
  requirements?: ProposalRequirement[];
  selectedDocuments?: ProposalDocument[];
}

type ProposalSaveInput = Omit<ProposalDraft, 'updatedAt' | 'currentDeadline' | 'selectedDocuments'> & {
  selectedDocuments?: Array<{ id: number; version: string }>;
};

export function fetchProposalDrafts(signal: AbortSignal) {
  return tendersSummaryRequest<ProposalSummary[]>('/proposal-drafts', signal);
}

export function fetchProposalDraft(id: string, signal?: AbortSignal) {
  return tendersSummaryRequest<ProposalDraft>('/proposal-drafts/' + id, signal);
}

export function saveProposalDraft({ id, ...draft }: ProposalSaveInput) {
  return tendersRequest<ProposalDraft>('/proposal-drafts/' + id, {
    method: 'PUT', body: JSON.stringify(draft),
  });
}
