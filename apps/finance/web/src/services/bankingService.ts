import { apiRequest } from './apiClient';

export interface BankConnection {
  id: number;
  label: string;
  startDate: string;
  status: 'waiting' | 'active' | 'action_required' | 'error' | 'paused';
  autoReconcile: boolean;
  lastSyncAt: string | null;
  consentExpiresAt: string | null;
}

export interface BankMovement {
  id: number;
  description: string;
  date: string;
  amount: string;
  direction: 'credit' | 'debit';
  method: string | null;
  kind: 'ordinary' | 'own_transfer' | 'review';
  bankStatus: 'posted' | 'pending' | 'removed';
  resolution: 'review' | 'linked' | 'transfer' | 'ignored';
  needsRecheck: boolean;
  expenseId: number | null;
  incomeId: number | null;
}

export interface BankCandidate {
  id: number;
  description: string;
  date: string;
  amount: string | null;
  settled: boolean;
  eligible: boolean;
}

export type BankReviewInput =
  | { action: 'transfer' | 'ignore' | 'acknowledge' }
  | { action: 'link'; entryId: number }
  | { action: 'create'; categoryId: number; remember: boolean };

export type BankConnectionAction = { action: 'sync' | 'pause' } | { action: 'auto'; enabled: boolean };

function bankingPath(accountId: number) {
  return '/banking/' + accountId;
}

function connectionPath(accountId: number, connectionId: number) {
  return bankingPath(accountId) + '/connections/' + connectionId;
}

export function getBankingAvailability(accountId: number) {
  return apiRequest<{ enabled: boolean }>(bankingPath(accountId) + '/availability');
}

export function getBankConnections(accountId: number) {
  return apiRequest<BankConnection[]>(bankingPath(accountId) + '/connections');
}

export function previewBankConnection(accountId: number, itemId: string) {
  return apiRequest<{ id: string; label: string }[]>(bankingPath(accountId) + '/preview', {
    method: 'POST', body: JSON.stringify({ itemId }),
  });
}

export function addBankConnection(
  accountId: number, input: { itemId: string; bankAccountId: string; startDate: string; reconnectId?: number },
) {
  return apiRequest<{ id: number }>(bankingPath(accountId) + '/connections', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function updateBankConnection(accountId: number, connectionId: number, input: BankConnectionAction) {
  return apiRequest<void>(connectionPath(accountId, connectionId), { method: 'PATCH', body: JSON.stringify(input) });
}

export function getBankMovements(accountId: number, connectionId: number, page: number, reviewOnly: boolean) {
  const query = new URLSearchParams({ page: String(page), review: String(reviewOnly) });
  return apiRequest<{ rows: BankMovement[]; hasMore: boolean }>(
    connectionPath(accountId, connectionId) + '/transactions?' + query,
  );
}

export function getBankCandidates(accountId: number, connectionId: number, movementId: number) {
  return apiRequest<BankCandidate[]>(connectionPath(accountId, connectionId) + '/transactions/' + movementId + '/candidates');
}

export function reviewBankMovement(accountId: number, connectionId: number, movementId: number, input: BankReviewInput) {
  return apiRequest<void>(connectionPath(accountId, connectionId) + '/transactions/' + movementId + '/review', {
    method: 'POST', body: JSON.stringify(input),
  });
}

export function getBankRules(accountId: number, connectionId: number) {
  return apiRequest<{ id: number; description: string; direction: BankMovement['direction'] }[]>(
    connectionPath(accountId, connectionId) + '/rules',
  );
}

export function deleteBankRule(accountId: number, connectionId: number, ruleId: number) {
  return apiRequest<void>(connectionPath(accountId, connectionId) + '/rules/' + ruleId, { method: 'DELETE' });
}
