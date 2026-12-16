import type { ProposalLine } from '../../../api/src/services/proposalPricing';
import type { ProposalAnalysis, ProposalAiSettings, ProposalNoticeOption, ProposalProvider } from '../../../api/src/services/proposalAnalysisTypes';
import type { VaultDocument } from '../types';
import { tendersRequest, tendersSummaryRequest } from './tendersApi';

export interface ProposalSummary {
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
  noticeId?: number | null;
  adaptationId?: string | null;
}

export type ProposalDocument = Pick<VaultDocument, 'id' | 'type' | 'personId' | 'fileName' | 'issuedOn' | 'validUntil'
  | 'reviewOn' | 'signatureConfirmedAt' | 'supersededAt' | 'version'>;

export interface ProposalRequirement {
  type: string;
  maxAgeDays: number | null;
}

export interface ProposalDraft extends ProposalSummary {
  originalId?: string | null;
  items: ProposalLine[];
  referenceDate?: string | null;
  representativeId?: number | null;
  noticeDeadline?: string | null;
  currentDeadline?: string | null;
  requirements?: ProposalRequirement[];
  selectedDocuments?: ProposalDocument[];
}

type ProposalSaveInput = Omit<ProposalDraft, 'updatedAt' | 'currentDeadline' | 'selectedDocuments' | 'originalId' | 'adaptationId'> & {
  selectedDocuments?: Array<{ id: number; version: string }>;
};

export function fetchProposalDrafts(signal: AbortSignal) {
  return tendersSummaryRequest<ProposalSummary[]>('/proposal-drafts', signal);
}

export function fetchProposalNotices(signal: AbortSignal) {
  return tendersSummaryRequest<ProposalNoticeOption[]>('/proposal-drafts/notices', signal);
}

export const proposalAiSettingsKey = (accountId: number) => ['tenders', 'proposal-ai-settings', accountId] as const;

export function fetchProposalAiSettings(signal: AbortSignal) {
  return tendersSummaryRequest<ProposalAiSettings>('/proposal-ai/settings', signal);
}

export function saveProposalAiKey(provider: ProposalProvider, apiKey: string | null) {
  return tendersRequest<ProposalAiSettings>(`/proposal-ai/settings/${provider}/key`, apiKey === null ? { method: 'DELETE' } : {
    method: 'PUT', body: JSON.stringify({ apiKey }),
  });
}

export function savePreferredProposalProvider(provider: ProposalProvider) {
  return tendersRequest<ProposalAiSettings>('/proposal-ai/settings/preferred', { method: 'PUT', body: JSON.stringify({ provider }) });
}

export function testProposalAiKey(provider: ProposalProvider) {
  return tendersSummaryRequest<{ connected: true }>(`/proposal-ai/settings/${provider}/test`, undefined, 18_000, { method: 'POST' });
}

export function fetchProposalAnalysis(noticeId: number, provider: ProposalProvider, signal: AbortSignal) {
  return tendersSummaryRequest<ProposalAnalysis>(`/proposal-ai/notices/${noticeId}/${provider}`, signal);
}

export function startProposalAnalysis(noticeId: number, provider: ProposalProvider) {
  return tendersSummaryRequest<ProposalAnalysis>(`/proposal-ai/notices/${noticeId}/${provider}`, undefined, 15_000, { method: 'POST' });
}

export function fetchProposalDraft(id: string, signal?: AbortSignal) {
  return tendersSummaryRequest<ProposalDraft>('/proposal-drafts/' + id, signal);
}

export function saveProposalDraft({ id, ...draft }: ProposalSaveInput) {
  return tendersRequest<ProposalDraft>('/proposal-drafts/' + id, {
    method: 'PUT', body: JSON.stringify(draft),
  });
}

export function createProposalAdaptation({ id, revision }: { id: string; revision: number }) {
  return tendersRequest<ProposalDraft>(`/proposal-drafts/${id}/adaptation`, {
    method: 'POST', body: JSON.stringify({ revision }),
  });
}
