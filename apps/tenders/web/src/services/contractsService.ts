import type { ContractAmendment, ContractDetail, ContractFavoriteView, ContractSearchResult, DeferredTotal, ListPart, TenderDocument } from '../types';
import { tendersListRequest, tendersRequest } from './tendersApi';
import { withListRead } from '../utils/infiniteList';

// Contratos a vencer: busca, detalhe e favoritos da pessoa logada.

/** `apiQuery`: parâmetros da API já montados (utils/contractFilters → `toContractApiQuery`). */
export function fetchContracts(apiQuery: string, signal?: AbortSignal): Promise<ContractSearchResult>;
export function fetchContracts(apiQuery: string, signal: AbortSignal, read: ListPart): Promise<DeferredTotal<ContractSearchResult>>;
export function fetchContracts(apiQuery: string, signal?: AbortSignal, read?: ListPart): Promise<DeferredTotal<ContractSearchResult>> {
  const query = withListRead(apiQuery, read);
  // O leitor do servidor tem 20 s para concluir. Inclui tempo para autenticação e resposta.
  return tendersListRequest<DeferredTotal<ContractSearchResult>>('/contracts', query, signal, 24_000);
}

/** `key`: a chave do contrato (número de controle do PNCP), com a barra codificada no caminho. */
export function fetchContract(key: string, live = false): Promise<ContractDetail> {
  return tendersRequest<ContractDetail>(`/contracts/${encodeURIComponent(key)}${live ? '?source=pncp' : ''}`);
}

export function contractFilesPath(key: string, term?: number | string): string {
  const context = typeof term === 'string' ? `/municipal-terms/${encodeURIComponent(term)}`
    : term === undefined ? '' : `/amendments/${term}`;
  return `/contracts/${encodeURIComponent(key)}${context}/files`;
}

export function contractOriginFilesPath(key: string): string {
  return `/contracts/${encodeURIComponent(key)}/origin-notice/files`;
}

export function fetchContractFiles(path: string): Promise<TenderDocument[]> {
  return tendersRequest<TenderDocument[]>(path);
}

export function fetchCurrentContractAmendments(key: string): Promise<ContractAmendment[]> {
  return tendersRequest<ContractAmendment[]>(`/contracts/${encodeURIComponent(key)}/amendments`);
}

/** Favorita para a pessoa logada; favoritar de novo não muda nada. */
export function addContractFavorite(key: string): Promise<ContractFavoriteView> {
  return tendersRequest<ContractFavoriteView>(`/contracts/${encodeURIComponent(key)}/favorite`, { method: 'PUT' });
}

export function removeContractFavorite(key: string): Promise<ContractFavoriteView> {
  return tendersRequest<ContractFavoriteView>(`/contracts/${encodeURIComponent(key)}/favorite`, { method: 'DELETE' });
}
