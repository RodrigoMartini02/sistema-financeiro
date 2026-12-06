// Query keys do app de Licitações, centralizadas como as do app de Finanças (apps/finance/web/src/services/queryKeys.ts).
// Itens e arquivos do PNCP ficam fora de `notices`: mudar o acompanhamento
// invalida a busca, o edital e o histórico, mas não busca o PNCP de novo.
//
// As listas com rolagem infinita (editais e contratos) guardam os dados em outro formato
// (`pages`), por isso têm chaves próprias, com `infinite` no terceiro lugar, dentro dos mesmos grupos.
import type { CatalogSphere } from '../utils/catalogSphere';

const INFINITE_LIST = 'infinite';

/** A chave é de uma lista com rolagem infinita? */
export function isInfiniteListKey(queryKey: readonly unknown[]): boolean {
  return queryKey[2] === INFINITE_LIST;
}

export const tendersQueryKeys = {
  // Prefixo de todas as chaves do módulo: trocar a conta em uso invalida tudo.
  all: ['tenders'] as const,
  access: ['tenders', 'access'] as const,
  globalSearch: (term: string, sphere: CatalogSphere, dataset: 'notices' | 'contracts' | 'agencies') =>
    ['tenders', 'global-search', sphere, dataset, term] as const,
  unreadNotificationsCount: ['tenders', 'notifications', 'count'] as const,
  notices: ['tenders', 'notices'] as const,
  noticeSearch: (apiQuery: string) => ['tenders', 'notices', 'search', apiQuery] as const,
  noticeInfiniteLists: ['tenders', 'notices', INFINITE_LIST] as const,
  noticeInfiniteList: (apiQuery: string) => ['tenders', 'notices', INFINITE_LIST, apiQuery] as const,
  notice: (id: number) => ['tenders', 'notices', 'detail', id] as const,
  noticeHistory: (id: number) => ['tenders', 'notices', 'history', id] as const,
  noticeItems: (id: number) => ['tenders', 'notice-items', id] as const,
  noticeFiles: (id: number) => ['tenders', 'notice-files', id] as const,
  savedSearches: ['tenders', 'saved-searches'] as const,
  savedSearchesBySphere: (sphere: CatalogSphere) => ['tenders', 'saved-searches', sphere] as const,
  savedSearchPreview: (body: string) => ['tenders', 'saved-search-preview', body] as const,
  /** Prefixo dos contratos: favoritar ou mudar uma busca salva invalida a busca e o detalhe. */
  contracts: ['tenders', 'contracts'] as const,
  contractSearch: (apiQuery: string) => ['tenders', 'contracts', 'search', apiQuery] as const,
  contractInfiniteLists: ['tenders', 'contracts', INFINITE_LIST] as const,
  contractInfiniteList: (apiQuery: string) => ['tenders', 'contracts', INFINITE_LIST, apiQuery] as const,
  contract: (key: string) => ['tenders', 'contracts', 'detail', key] as const,
  contractSavedSearches: ['tenders', 'contract-searches'] as const,
  contractSearchPreview: (body: string) => ['tenders', 'contract-search-preview', body] as const,
  /** Página do CNPJ: o resumo e as licitações vencidas, em lista infinita (as listas curtas usam as chaves de contratos e editais). */
  cnpj: (cnpj: string, sphere?: CatalogSphere) => ['tenders', 'cnpj', cnpj, 'summary', sphere] as const,
  cnpjPartners: (cnpj: string, role: string, sphere?: CatalogSphere) => ['tenders', 'cnpj', cnpj, 'partners', role, sphere] as const,
  cnpjWinners: (cnpj: string) => ['tenders', 'cnpj', cnpj, 'winners'] as const,
  /** Concorrentes monitorados da pessoa: a lista (só Postgres) e os números do armazém, sob o mesmo prefixo. */
  competitors: ['tenders', 'competitors'] as const,
  competitorList: ['tenders', 'competitors', 'list'] as const,
  competitorSummary: (sphere: CatalogSphere) => ['tenders', 'competitors', 'summary', sphere] as const,
  competitorTrends: (cnpj: string, sphere: CatalogSphere) => ['tenders', 'competitors', 'trends', cnpj, sphere] as const,
  competitorSuppliers: (name: string, sphere: CatalogSphere) => ['tenders', 'competitors', 'suppliers', name, sphere] as const,
  competitorSuggestions: (sphere: CatalogSphere) => ['tenders', 'competitors', 'suggestions', sphere] as const,
  /** Cofre de documentos: os documentos (os da empresa e, para o titular, os de pessoa) e as pessoas, sob o mesmo prefixo. */
  vault: ['tenders', 'vault'] as const,
  vaultDocuments: ['tenders', 'vault', 'documents'] as const,
  vaultPeople: ['tenders', 'vault', 'people'] as const,
  /** Sanções: a empresa e, para o titular, as pessoas do cofre, numa leitura só (a consulta atualiza esta chave). */
  sanctions: ['tenders', 'sanctions'] as const,
  dashboard: ['tenders', 'dashboard'] as const,
  dashboardView: (sphere: CatalogSphere) => ['tenders', 'dashboard', 'view', sphere] as const,
  /** Contratos que vencem, do Dashboard: lê o armazém, então tem consulta própria. */
  dashboardContracts: (sphere: CatalogSphere) => ['tenders', 'dashboard', 'contracts', sphere] as const,
  domains: ['tenders', 'domains'] as const,
  /** Prefixo das notificações: listas e contador do sino. */
  notifications: ['tenders', 'notifications'] as const,
  /** A lista curta do painel do sino. */
  notificationList: (apiQuery: string) => ['tenders', 'notifications', 'list', apiQuery] as const,
  notificationGroup: (id: number | null) => ['tenders', 'notifications', 'group', id] as const,
  notificationPreferences: ['tenders', 'notifications', 'preferences'] as const,
  team: ['tenders', 'team'] as const,
  /** Perfil do titular (nome, telefone e foto): só ele o lê e o edita. */
  ownerProfile: ['tenders', 'profile'] as const,
  /** Perfil da empresa (dados cadastrais da conta): só o titular o lê e o edita. */
  company: ['tenders', 'company'] as const,
  /** Prefixo das assinaturas: mudar usuários ou pagar invalida todas. */
  billingAll: ['tenders', 'billing'] as const,
  /** Assinatura de uma conta (fora da trava: vale também para a conta vencida). */
  billing: (accountId: number) => ['tenders', 'billing', accountId] as const,
  /** Histórico de cobrança da conta: fica sob `billingAll`, então pagar ou cancelar o atualiza. */
  billingHistory: (accountId: number) => ['tenders', 'billing', accountId, 'history'] as const,
  collectionStatus: ['tenders', 'collection', 'status'] as const,
  collectionAlert: ['tenders', 'collection', 'alert'] as const,
  searchCoverage: (query: string) => ['tenders', 'collection', 'search-coverage', query] as const,
  collectionRuns: ['tenders', 'collection', 'runs'] as const,
  // Tela "Contas habilitadas" (admin da plataforma).
  adminAccounts: ['tenders', 'admin', 'accounts'] as const,
};
