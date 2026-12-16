// Respostas e corpos da API do módulo (/api/tenders), escritos a partir dos
// serviços da Fase 2 (backend/src/modules/tenders/services). Datas e horas vêm
// em ISO com o fuso de Brasília (-03:00); valores em reais, como número.

export const TRACKING_STATUSES = ['INTERESSE', 'ANALISAR', 'PARTICIPAR', 'PARTICIPEI', 'DESCARTADO'] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

/** Filtro de acompanhamento da busca: os status e "sem acompanhamento" (SEM). */
export const TRACKING_FILTER_NONE = 'SEM';
export const TRACKING_FILTERS = [...TRACKING_STATUSES, TRACKING_FILTER_NONE] as const;
export type TrackingFilter = (typeof TRACKING_FILTERS)[number];

/** Status gravado no histórico quando o acompanhamento é removido. */
export const TRACKING_REMOVED = 'REMOVIDO';
export type TrackingHistoryStatus = TrackingStatus | typeof TRACKING_REMOVED;

export const SEARCH_TERMS_MODES = ['E', 'OU'] as const;
export type SearchTermsMode = (typeof SEARCH_TERMS_MODES)[number];

/** Ordenações da busca; `relevance` só com termos. */
export const NOTICE_SORTS = ['closingAsc', 'publishedDesc', 'valueDesc', 'valueAsc', 'relevance'] as const;
export type NoticeSort = (typeof NOTICE_SORTS)[number];

/** Ordenações da busca de contratos; o padrão é o vencimento mais próximo, e `relevance` só vale com termos. */
export const CONTRACT_SORTS = ['expiryAsc', 'publishedDesc', 'valueDesc', 'valueAsc', 'relevance'] as const;
export type ContractSort = (typeof CONTRACT_SORTS)[number];

/** Situação "Divulgada no PNCP": o card só mostra as outras. */
export const SITUATION_PUBLISHED_ID = 1;

/** Situações do PNCP que o filtro de Editais aceita (a API valida; os nomes vêm de `DomainLists.situations`). */
export const TENDER_SITUATION_IDS = [1, 2, 3, 4] as const;

/** Esfera do órgão: F federal, E estadual, M municipal e D distrital (a API valida; os nomes vêm de `DomainLists.spheres`). */
export const GOVERNMENT_SPHERE_IDS = ['F', 'E', 'M', 'D'] as const;

/** Observação do acompanhamento: até 2.000 caracteres (API). */
export const MAX_TRACKING_NOTE_LENGTH = 2000;

export interface Paginated<T> {
  items: T[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export type ListPart = 'page' | 'total';
export type DeferredTotal<T> = Omit<T, 'total' | 'totalPages'> & {
  total?: number;
  totalPages?: number;
  hasNext?: boolean;
};

export interface NoticeTracking {
  status: TrackingStatus;
  updatedAt: string | null;
}

export interface NoticeListItem {
  id: number;
  pncpControlNumber: string | null;
  procurementObject: string;
  agencyCnpj: string | null;
  agencyName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  modalityId: number | null;
  modalityName: string | null;
  situationId: number | null;
  situationName: string | null;
  isPriceRegistration: boolean | null;
  estimatedTotalValue: number | null;
  publishedAt: string | null;
  proposalOpensAt: string | null;
  proposalClosesAt: string | null;
  pncpLink: string | null;
  sourceSystemLink: string | null;
  tracking: NoticeTracking | null;
  /** Favorito da pessoa logada (cada pessoa tem os seus). */
  isFavorite: boolean;
  /** Trecho do objeto com os termos entre << e >>; null sem termos de busca. */
  highlightedExcerpt: string | null;
}

/** Como a API entendeu o texto da busca (`q`). */
export interface ParsedQuery {
  terms: string[];
  excludedTerms: string[];
  termsMode: SearchTermsMode;
}

export interface NoticeSearchResult extends Paginated<NoticeListItem> {
  parsedQuery: ParsedQuery;
}

export type SearchNoticeItem = Omit<NoticeListItem, 'id'> & { id: number | null };

export type OfficialSearchRequirement = 'location' | 'agency' | 'publication';

export interface InteractiveNoticeSearchResult extends Paginated<SearchNoticeItem> {
  parsedQuery: ParsedQuery;
  source?: 'pncp';
  partial?: boolean;
  officialRequirements?: OfficialSearchRequirement[];
}

export interface NoticeInterests {
  terms: string[];
  updatedAt: string | null;
}

export interface TrackingView extends NoticeTracking {
  note: string | null;
}

export interface NoticeDetail {
  id: number;
  pncpControlNumber: string | null;
  procurementObject: string;
  additionalInformation: string | null;
  agencyCnpj: string | null;
  agencyName: string | null;
  governmentSphere: string | null;
  unitCode: string | null;
  unitName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  modalityId: number | null;
  modalityName: string | null;
  disputeModeId: number | null;
  disputeModeName: string | null;
  situationId: number | null;
  situationName: string | null;
  purchaseYear: number | null;
  purchaseSequence: number | null;
  purchaseNumber: string | null;
  processNumber: string | null;
  isPriceRegistration: boolean | null;
  estimatedTotalValue: number | null;
  publishedAt: string | null;
  proposalOpensAt: string | null;
  proposalClosesAt: string | null;
  pncpUpdatedAt: string | null;
  pncpLink: string | null;
  sourceSystemLink: string | null;
  sourceDate?: string;
  firstCollectedAt: string | null;
  lastCollectedAt: string | null;
  tracking: TrackingView | null;
  isFavorite: boolean;
}

/** Resposta de favoritar e de tirar dos favoritos. */
export interface FavoriteView {
  noticeId: number;
  isFavorite: boolean;
}

export interface TrackingHistoryEntry {
  id: number;
  previousStatus: TrackingHistoryStatus | null;
  newStatus: TrackingHistoryStatus;
  note: string | null;
  userId: number | null;
  userName: string | null;
  createdAt: string | null;
}

export interface TrackingInput {
  status: TrackingStatus;
  note: string | null;
}

export interface TenderDocument {
  sequence: number;
  title: string | null;
  typeName: string | null;
  publishedAt: string | null;
  downloadId: string | null;
}

export interface NoticeFile extends TenderDocument {
  url: string;
}

/** Arquivos oficiais do edital retornados pela API. */
export interface NoticeItem {
  number: number;
  description: string | null;
  unit: string | null;
  quantity: number | null;
}

export interface NoticeDetailList<T> {
  records: T[];
  /** false: o PNCP ainda não tem esta compra. */
  foundOnPncp: boolean;
  foundInSource?: boolean;
  /** Há mais registros no PNCP do que a API trouxe. */
  hasMore: boolean;
  /** Cópia guardada, servida porque o PNCP falhou agora. */
  stale: boolean;
  fetchedAt: string | null;
  pncpLink: string | null;
}

/** Critérios de uma busca salva no corpo da API. Valores em decimal com ponto ("150000.50"). */
export interface SavedSearchCriteriaBody {
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  modalities: number[];
  minValue: string | null;
  maxValue: string | null;
  includeWithoutValue: boolean;
  /** null = SRP indiferente. */
  priceRegistration: boolean | null;
}

export interface SavedSearchBody extends SavedSearchCriteriaBody {
  name: string;
  notify?: boolean;
  active?: boolean;
}

export interface SavedSearch {
  id: number;
  name: string;
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  modalities: number[];
  minValue: number | null;
  maxValue: number | null;
  includeWithoutValue: boolean;
  priceRegistration: boolean | null;
  notify: boolean;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  /** Editais abertos que batem com a busca agora. */
  openCount: number;
  newCount?: number;
}

export interface SavedSearchPreview {
  count: number;
  items: NoticeListItem[];
}

/** Contrato da busca "Contratos a vencer". Datas de vigência em AAAA-MM-DD. */
export interface ContractListItem {
  /** Número de controle do PNCP: a chave do contrato nas rotas, nos favoritos e nas notificações. */
  pncpControlNumber: string;
  contractObject: string;
  agencyCnpj: string | null;
  agencyName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  categoryId: number | null;
  categoryName: string | null;
  /** Tipo do PNCP (contrato, empenho, carta contrato...); null em registro sem tipo. */
  contractTypeId: number | null;
  contractTypeName: string | null;
  supplierName: string | null;
  /** CNPJ (14 dígitos) ou, na pessoa física, o CPF mascarado. */
  supplierDocument: string | null;
  globalValue: number | null;
  termStart: string | null;
  /** null: sem data de fim, ou com uma fora do normal. */
  originalTermEnd: string | null;
  /** Vencimento atual: o fim original ou o do aditivo mais recente que muda a vigência; null = sem vencimento. */
  expiresOn: string | null;
  publishedAt: string | null;
  /** O vencimento atual é diferente do fim original (aditivo de prazo ou rescisão). */
  isExtended: boolean;
  isFavorite: boolean;
  /** Trecho do objeto com os termos entre << e >>; null sem termos de busca. */
  highlightedExcerpt: string | null;
  /** Página do documento original; null nos contratos federais do sistema do governo, que não têm. */
  pncpLink: string | null;
}

export interface ContractSearchResult extends Paginated<ContractListItem> {
  parsedQuery: ParsedQuery;
  source?: 'pncp';
  partial?: boolean;
  officialRequirements?: OfficialSearchRequirement[];
  termDates?: 'original';
  expiryCounts?: Array<{ days: number; count: number }>;
}

/** Aditivo ou rescisão do contrato, como o PNCP informa (sem os apostilamentos). */
export interface ContractAmendment {
  type: string | null;
  number: string | null;
  sequence: number | null;
  signedAt: string | null;
  endDate: string | null;
  addedValue: number | null;
  changesTerm: boolean;
  id?: string;
  effectiveFrom?: string;
  reduction?: number;
  periodValue?: number;
  updatedTotal?: number;
  valueBasis?: 'global' | 'mensal' | 'periodo';
}

/** De onde vem o contrato: da base nacional de contratações ou, nos federais, do sistema de contratos do governo federal. */
export type ContractOrigin = 'NATIONAL' | 'FEDERAL' | 'MUNICIPAL';

export interface ContractDetail {
  /** Número de controle do PNCP: a chave do contrato. */
  pncpControlNumber: string;
  purchaseControlNumber: string | null;
  contractYear: number;
  contractSequence: number;
  contractNumber: string | null;
  processNumber: string | null;
  agencyCnpj: string | null;
  agencyName: string | null;
  governmentSphere: string | null;
  unitCode: string | null;
  unitName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  categoryId: number | null;
  categoryName: string | null;
  contractTypeId: number | null;
  contractTypeName: string | null;
  contractObject: string;
  additionalInformation: string | null;
  supplierPersonType: 'PJ' | 'PF' | 'PE' | null;
  supplierDocument: string | null;
  supplierName: string | null;
  initialValue: number | null;
  globalValue: number | null;
  signedAt: string | null;
  termStart: string | null;
  /** null: sem data de fim, ou com uma fora do normal. */
  originalTermEnd: string | null;
  /** null: sem vencimento. */
  expiresOn: string | null;
  isExtended: boolean;
  /** Termos conferidos no PNCP; null = sem sinal de alteração (termos não consultados). */
  amendments: ContractAmendment[] | null;
  refreshAmendments?: boolean;
  archivedOriginFiles?: boolean;
  publishedAt: string | null;
  pncpUpdatedAt: string | null;
  lastCollectedAt: string | null;
  /** Página do documento original; null nos contratos federais do sistema do governo, que não têm. */
  pncpLink: string | null;
  sourceLink?: string;
  sourceDate?: string;
  origin: ContractOrigin;
  /** Edital de origem na base, para abrir no app. */
  originNoticeId: number | null;
  /** Sem o edital na base: a página da compra no PNCP. */
  originPncpLink: string | null;
  isFavorite: boolean;
}

/** Resposta de favoritar e de tirar dos favoritos um contrato. */
export interface ContractFavoriteView {
  pncpControlNumber: string;
  isFavorite: boolean;
}

/** Critérios de uma busca salva de contratos no corpo da API. Valores em decimal com ponto ("150000.50"). */
export interface ContractSearchCriteriaBody {
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  categories: number[];
  supplierCnpjs: string[];
  minValue: string | null;
  maxValue: string | null;
  includeWithoutValue: boolean;
}

export interface ContractSearchBody extends ContractSearchCriteriaBody {
  name: string;
  notify?: boolean;
  active?: boolean;
}

export interface ContractSavedSearch {
  id: number;
  name: string;
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  categories: number[];
  supplierCnpjs: string[];
  minValue: number | null;
  maxValue: number | null;
  includeWithoutValue: boolean;
  notify: boolean;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  /** Contratos vigentes que batem com a busca na última contagem; null = ainda não contado. */
  activeCount: number | null;
  newCount?: number;
  /** Quando o total foi contado (ISO); null = ainda não contado. */
  countedAt: string | null;
}

export interface ContractSearchPreview {
  count: number;
  items: ContractListItem[];
}

/** Quantidade por modalidade, pelo id da modalidade (texto); a modalidade que não aparece tem zero. */
export type CountsByModality = Record<string, number>;

export interface DailyPublications {
  /** AAAA-MM-DD, dia de Brasília. */
  day: string;
  byModality: CountsByModality;
}

export interface MonthlyPublications {
  /** AAAA-MM. */
  month: string;
  /** O mês corrente, que só tem os dias até ontem. */
  partial: boolean;
  byModality: CountsByModality;
}

export interface ModalityCard {
  id: number;
  name: string;
  /** Publicados nos últimos 30 dias, até ontem. */
  published30Days: number;
  open: number;
  analyzing: number;
  participating: number;
  /** Vou participar com o prazo de proposta já vencido. */
  participated: number;
  /** Publicados por dia: 30 valores, do mais antigo ao mais novo (ontem). */
  daily: number[];
}

/** Quantidades do Dashboard: a base de editais inteira, os acompanhamentos da conta e as buscas salvas da pessoa. */
export interface DashboardView {
  cards: {
    publishedYesterday: number;
    published7Days: number;
    published30Days: number;
    openNow: number;
    newToday: number;
    analyzing: number;
    participating: number;
    closingIn7Days: number;
    participated: number;
  };
  /** As modalidades que a base tem (publicadas, abertas ou acompanhadas), por id. */
  modalities: ModalityCard[];
  publications: {
    /** Os últimos 30 dias, até ontem, do mais antigo ao mais novo, sem dia faltando. */
    daily: DailyPublications[];
    /** Os últimos 12 meses, até o corrente, sem mês faltando. */
    monthly: MonthlyPublications[];
    /** Quando a base começou a receber editais (AAAA-MM-DD); antes disso as séries subestimam. */
    coverageSince: string | null;
  };
  /** Editais com entrada em Analisar ou Vou participar nos últimos 30 dias, e quantos deles estão em Vou participar e em Participei. */
  funnel: { tracked: number; participating: number; participated: number };
  /** Acompanhados abertos por semana de encerramento, a partir de hoje: 4 semanas. */
  deadlineLoad: Array<{ startDay: string; count: number }>;
  openByState: Array<{ state: string; count: number }>;
  /** Esfera do PNCP (F, E, M, D) dos editais abertos; null: não informada. */
  openBySphere: Array<{ sphere: string | null; count: number }>;
  /** Órgãos com mais editais publicados nos últimos 30 dias. */
  topAgencies: Array<{ cnpj: string; name: string | null; count: number }>;
  lastUpdateAt: string | null;
  lastRunFailed: boolean;
}

/** Dados usados na tela inicial de Licitações. */
export type DashboardMainView = Pick<DashboardView, 'publications' | 'funnel' | 'lastUpdateAt' | 'lastRunFailed'> & {
  cards: Pick<DashboardView['cards'], 'publishedYesterday' | 'openNow' | 'newToday' | 'closingIn7Days'>;
  modalities: Array<Pick<ModalityCard, 'id' | 'name' | 'published30Days'>>;
};

export type DashboardActivityView = Pick<DashboardMainView, 'lastUpdateAt' | 'lastRunFailed'> & {
  cards: Pick<DashboardMainView['cards'], 'closingIn7Days'>;
};

export type DashboardInsightsView = Pick<DashboardMainView, 'publications' | 'modalities' | 'funnel'> & {
  cards: Omit<DashboardMainView['cards'], 'closingIn7Days'>;
};

export interface Municipality {
  code: string;
  name: string;
  state: string;
}

export interface DomainLists {
  modalities: Array<{ id: number; name: string }>;
  situations: Array<{ id: number; name: string }>;
  /** Esfera do órgão (filtro de Editais e de Contratos); o `id` é o código (F, E, M, D). */
  spheres: Array<{ id: string; name: string }>;
  states: string[];
  trackingStatuses: TrackingStatus[];
  /** Categorias dos contratos do PNCP. */
  contractCategories: Array<{ id: number; name: string }>;
  /** Tipos de contrato do PNCP, com nomes curtos (contrato, empenho, carta contrato...). */
  contractTypes: Array<{ id: number; name: string }>;
  /** Setores e cargos padrão do colaborador; o `id` é o código gravado e o `name`, o texto da tela. */
  memberSectors: Array<{ id: string; name: string }>;
  memberJobTitles: Array<{ id: string; name: string }>;
  /** Porte (MEI, ME, EPP, Demais) e tipo jurídico (Ltda., SLU, EIRELI, S.A., Outros) da empresa; o `id` é o código gravado. */
  companySizes: Array<{ id: string; name: string }>;
  legalTypes: Array<{ id: string; name: string }>;
  /** Tipos de documento do cofre (catálogo da API) e papéis das pessoas; o `id` é o código gravado. */
  documentTypes: DocumentTypeInfo[];
  personRoles: Array<{ id: string; name: string }>;
  municipalities: Municipality[];
}

/** Situação da conta no módulo (cortesia ou assinatura); só "vencida" e "desligada" ficam sem acesso. */
export type SubscriptionSituation = 'cortesia' | 'teste' | 'paga' | 'recorrente' | 'vencida' | 'desligada';

/** Conta na tela "Contas habilitadas" (GET /api/tenders/admin/accounts, só admin da plataforma). */
export interface AdminTenderAccount {
  accountId: number;
  accountName: string;
  accountType: 'empresa';
  ownerName: string;
  ownerEmail: string;
  /** Usa o módulo sem cobrança e sem limite de usuários. */
  courtesy: boolean;
  /** Situação no módulo; null para conta que nunca teve o módulo. */
  situation: SubscriptionSituation | null;
  trialUntil: string | null;
  paidUntil: string | null;
  /** Última mudança no módulo; null se a conta nunca teve o módulo. */
  changedAt: string | null;
}

/** Resposta de PUT /api/tenders/admin/accounts/:accountId. */
export interface CourtesyChange {
  accountId: number;
  accountName: string;
  courtesy: boolean;
  changedAt: string | null;
}

/** Assinatura da conta no módulo (GET /access e GET /billing). */
export interface TenderSubscription {
  accessType: 'cortesia' | 'assinatura';
  situation: SubscriptionSituation;
  trialUntil: string | null;
  paidUntil: string | null;
  recurring: boolean;
  /** O titular e quem tem acesso ao módulo. */
  usersCount: number;
  monthlyAmountCents: number;
}

/** Preço do módulo, vindo do servidor. */
export interface TenderPrice {
  baseCents: number;
  /** A base cobre o titular e mais (includedUsers - 1). */
  includedUsers: number;
  extraUserCents: number;
}

/** Resposta de GET /api/tenders/billing. */
export interface TenderBilling {
  account: { id: number; name: string; type: 'empresa' };
  subscription: TenderSubscription;
  price: TenderPrice;
}

// ---- Histórico de cobrança (item 1B, plano .plans/licitacoes-1b-assinatura-e-historico.md) ----

export type BillingEventType = 'PAGAMENTO' | 'ASSINATURA' | 'CANCELAMENTO';
export type BillingEventStatus = 'APROVADO' | 'RECUSADO' | 'ATIVADA' | 'CANCELADA';
/** Como o pagamento foi feito; RECORRENTE é a cobrança mensal da assinatura no cartão. */
export type BillingMethod = 'PIX' | 'CARTAO' | 'RECORRENTE';
/** Quem encerrou a assinatura recorrente. */
export type BillingCancelOrigin = 'TITULAR' | 'MERCADO_PAGO' | 'COBRANCA_RECUSADA';

/** Um evento da cobrança da conta. Pagamento tem método e valor; cancelamento tem origem. */
export interface BillingEvent {
  id: number;
  type: BillingEventType;
  status: BillingEventStatus;
  method: BillingMethod | null;
  origin: BillingCancelOrigin | null;
  amountCents: number | null;
  /** Usuários cobrados no pagamento ou na ativação. */
  users: number | null;
  /** ISO 8601 com o fuso de Brasília. */
  occurredAt: string;
}

/** Resposta de GET /api/tenders/billing/history: do mais recente ao mais antigo, até 200. */
export interface BillingHistory {
  events: BillingEvent[];
}

/** `data` do 402 (assinatura vencida). */
export interface ExpiredSubscriptionInfo {
  role: 'TITULAR' | 'COLABORADOR';
  account: { id: number; name: string; type: 'empresa' };
}

export const TENDER_NOTIFICATION_TYPES = [
  'NOVO_EDITAL',
  'EDITAL_ALTERADO',
  'PRAZO_3D',
  'PRAZO_1D',
  'CONTRATO_VENCE_90D',
  'CONTRATO_VENCE_30D',
  'CONTRATO_ALTERADO',
  'CONTRATO_NOVO_CONCORRENTE',
  'DOCUMENTO_VENCE_30D',
  'DOCUMENTO_VENCE_7D',
] as const;
export type TenderNotificationType = (typeof TENDER_NOTIFICATION_TYPES)[number];

export interface TenderNotification {
  id: number;
  type: TenderNotificationType;
  title: string;
  message: string | null;
  /** Caminho a partir do início do app do módulo (ex.: /editais/123 ou /contratos/<chave codificada>). */
  link: string;
  noticeId: number | null;
  /** Aviso de contrato (vencimento ou vencimento alterado): a chave do contrato. */
  contractKey: string | null;
  savedSearchId: number | null;
  groupCount?: number;
  context?: { supplierCnpj: string; supplierName: string; agencyName: string | null; state: string | null; value: number | null } | null;
  readAt: string | null;
  createdAt: string | null;
}

export const COLLECTION_RUN_TYPES = [
  'VARREDURA',
  'INCREMENTAL',
  'LEMBRETES',
  'LIMPEZA',
  'MANUAL',
  'CONTRATOS_DIARIA',
  'CONTRATOS_CARGA',
  'CONTRATOS_LIMPEZA',
  'CONTRATOS_AVISOS',
  'VENCEDORES_DIARIA',
  'VENCEDORES_CARGA',
  'FEDERAIS_CARGA',
  'FEDERAIS_CICLO',
] as const;
export type CollectionRunType = (typeof COLLECTION_RUN_TYPES)[number];
/** Execuções com horário na agenda (a manual não tem). */
export type ScheduledRunType = Exclude<CollectionRunType, 'MANUAL'>;

export const COLLECTION_RUN_STATUSES = ['EXECUTANDO', 'SUCESSO', 'PARCIAL', 'FALHA'] as const;
export type CollectionRunStatus = (typeof COLLECTION_RUN_STATUSES)[number];

/** Detalhes da execução: até 50 erros guardados e o total dos que ficaram de fora. */
export interface CollectionRunDetails {
  errors?: Array<Record<string, unknown>>;
  omittedErrors?: number;
  [key: string]: unknown;
}

export interface CollectionRun {
  id: number;
  type: CollectionRunType;
  status: CollectionRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  requestCount: number;
  recordsRead: number;
  newCount: number;
  updatedCount: number;
  notificationCount: number;
  errorCount: number;
  details: CollectionRunDetails;
}

/** Por que o bloco da carga (de contratos ou de vencedores) parou: tempo ou fonte fora do ar. */
export type BackfillStopReason = 'time' | 'pncp';

/** A última execução da carga de contratos ou de vencedores. */
export interface BackfillRun {
  from: string;
  to: string;
  totalDays: number;
  /** Dias da faixa ainda sem carga, ao fim da execução. */
  pendingDays: number;
  stoppedBy: BackfillStopReason | null;
  finished: boolean;
}

export interface ContractsCollection {
  /** Contratos na versão em uso do armazém; null = sem cópia pronta ou sem publicação ainda. */
  contracts: number | null;
  /** Com vencimento de hoje em diante, na data da contagem (`countedOn`); null como acima. */
  activeContracts: number | null;
  /** Dia (AAAA-MM-DD) em que a última publicação contou os vigentes. */
  countedOn: string | null;
  backfill: {
    completedDays: number;
    /** Dia de publicação mais antigo já carregado (AAAA-MM-DD). */
    oldestDay: string | null;
    /** null: a carga ainda não rodou, ou a última execução não terminou. */
    lastRun: BackfillRun | null;
  };
}

export interface WinnersCollection {
  /** Linhas (licitação e fornecedor) na versão em uso do armazém; null = sem cópia pronta ou sem vencedores publicados. */
  rows: number | null;
  backfill: ContractsCollection['backfill'];
}

/** Por que o bloco dos contratos federais parou antes de terminar: tempo ou fonte fora do ar. */
export type FederalStopReason = 'time' | 'source';
export type FederalSkipReason = 'withPncpNumber' | 'excluded' | 'recent' | 'agencyWithoutCnpj' | 'termEndsBeforeStart' | 'pncpTwin';

/** A última execução da carga ou do ciclo dos contratos federais. */
export interface FederalRun {
  stoppedBy: FederalStopReason | null;
  /** Órgãos que a carga concluiu ou que o ciclo leu nesta execução. */
  agencies: number | null;
  /** Linhas lidas que não viraram contrato, por motivo. */
  skipped: Record<FederalSkipReason, number> | null;
  /** Janelas que a fonte não entregou completas, mesmo depois das releituras. */
  incompleteWindows: number | null;
}

export interface FederalCollection {
  /** Órgãos federais da lista da fonte. */
  agencies: number;
  /** Órgãos com contrato na fonte (entram no ciclo semanal). */
  withData: number;
  withoutData: number;
  notMeasured: number;
  /** Órgãos que a carga já leu até o ano de início. */
  loaded: number;
  fromYear: number;
  /** A inclusão mais recente que a fonte tem, em ISO com o fuso de Brasília; null sem leitura. */
  sourceUntil: string | null;
  load: FederalRun | null;
  cycle: FederalRun | null;
}

export interface CollectionStatus {
  /** A execução mais recente de cada tipo. */
  latestRuns: CollectionRun[];
  /** Próxima execução prevista pela agenda, em ISO com o fuso de Brasília; null sem agenda (a incremental). */
  nextRuns: Record<ScheduledRunType, string | null>;
  totals: { notices: number; openNotices: number };
  contracts: ContractsCollection;
  winners: WinnersCollection;
  federal: FederalCollection;
}

export interface TeamMember {
  userId: number;
  isOwner?: true;
  name: string;
  lastName: string | null;
  email: string;
  /** Só os dígitos do CPF. */
  document: string | null;
  phone: string | null;
  /** Códigos das listas padrão (`DomainLists.memberSectors` e `memberJobTitles`). */
  sector: string | null;
  jobTitle: string | null;
  /** AAAA-MM-DD. */
  admissionDate: string | null;
  hasAccess: boolean;
  grantedAt: string | null;
  /** Link assinado de vida curta da foto; nulo sem foto. */
  photoUrl: string | null;
}

/** Resposta de POST /team e PUT /team/:userId: o usuário e o aviso, se o valor do recorrente não mudou. */
export interface TeamChange {
  member: TeamMember;
  warning: string | null;
}

/** Resposta de PATCH /team/:userId e das rotas da foto: só o usuário (nada muda na cobrança). */
export interface TeamMemberChange {
  member: TeamMember;
}

/** Perfil do titular (GET /api/tenders/profile): o que ele edita nas Configurações. */
export interface OwnerProfile {
  userId: number;
  name: string;
  lastName: string | null;
  email: string;
  phone: string | null;
  photoUrl: string | null;
  inlinePasswordChangeAvailable?: boolean;
}

/** Resposta das rotas do perfil. */
export interface OwnerProfileChange {
  profile: OwnerProfile;
}

export interface PendingProfileEmail {
  requestId: string;
  email: string;
  expiresAt: string;
}

/** Corpo de PATCH /api/tenders/profile; texto vazio limpa o sobrenome e o telefone. */
export interface OwnerProfileUpdate {
  name?: string;
  lastName?: string;
  phone?: string;
  newPassword?: string;
}

// ---- Perfil da empresa (item 1C, plano .plans/licitacoes-1c-perfil-da-empresa.md) ----

/** Um CNAE da empresa: o código de 7 dígitos e o nome da atividade. */
export interface CnaeEntry {
  code: string;
  description: string;
}

/** Situação cadastral da empresa na Receita. */
export type RegistrationStatus = 'ATIVA' | 'SUSPENSA' | 'INAPTA' | 'BAIXADA' | 'NULA';

/**
 * Perfil da empresa (GET /api/tenders/company): os dados cadastrais da conta, que é a própria empresa. Sem dado, o campo
 * vem `null` (e os CNAEs secundários, `[]`). Situação cadastral, natureza jurídica e CNAEs são fatos da Receita, só
 * leitura: só a consulta do CNPJ os grava.
 */
export interface CompanyProfile {
  accountId: number;
  /** Os 14 dígitos do CNPJ; não se edita. */
  document: string | null;
  legalName: string | null;
  tradeName: string | null;
  /** AAAA-MM-DD. */
  openingDate: string | null;
  /** Códigos das listas padrão (`DomainLists.companySizes` e `legalTypes`). */
  size: string | null;
  legalType: string | null;
  legalNature: { code: string | null; description: string | null } | null;
  registrationStatus: { code: RegistrationStatus; since: string | null } | null;
  mainCnae: CnaeEntry | null;
  secondaryCnaes: CnaeEntry[];
  /** Só os 8 dígitos do CEP. */
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
  /** Quando a consulta do CNPJ gravou os dados pela última vez (ISO com o fuso de Brasília); nulo se nunca consultou. */
  lookedUpAt: string | null;
}

/** Resposta das rotas da empresa. */
export interface CompanyChange {
  company: CompanyProfile;
}

/** Corpo de PATCH /api/tenders/company. Campo ausente mantém; texto vazio limpa tudo menos a razão social. */
export interface CompanyUpdate {
  legalName?: string;
  tradeName?: string;
  openingDate?: string;
  size?: string;
  legalType?: string;
  zipCode?: string;
  street?: string;
  number?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  phone?: string;
  email?: string;
}

// ---- Página do CNPJ (plano .plans/licitacoes-pagina-cnpj.md) ----

export interface CnpjContracts {
  total: number;
  /** Vigentes hoje. */
  active: number;
  /** Soma do valor global, em reais. */
  totalValue: number;
  /** Publicação mais antiga e mais recente, em ISO com o fuso de Brasília. */
  firstPublishedAt: string | null;
  lastPublishedAt: string | null;
}

export interface CnpjWinnersYear {
  year: number;
  purchases: number;
  items: number;
  totalValue: number;
}

export interface CnpjWinners {
  /** Licitações vencidas. */
  purchases: number;
  items: number;
  totalValue: number;
  /** AAAA-MM-DD. */
  firstResultDate: string | null;
  lastResultDate: string | null;
  /** Do ano mais recente para o mais antigo. */
  byYear: CnpjWinnersYear[];
}

/** O parceiro nos contratos: o órgão de um fornecedor, ou o fornecedor de um órgão. */
export interface CnpjPartner {
  cnpj: string;
  name: string | null;
  contracts: number;
  totalValue: number;
}

export interface CnpjCoverage {
  /** Dia (AAAA-MM-DD) da publicação mais antiga entre os contratos. */
  contractsFrom: string | null;
  /** Primeiro e último dia (AAAA-MM-DD) de resultado entre as licitações vencidas. */
  winnersFrom: string | null;
  winnersTo: string | null;
}

/** Concorrente monitorado da pessoa (API `/competitors`): o CNPJ, o apelido e o aviso de contrato novo. */
export interface Competitor {
  cnpj: string;
  nickname: string | null;
  /** Avisar no sino quando o concorrente tiver contrato novo. */
  notify: boolean;
  createdAt: string | null;
}

export interface CompetitorList {
  items: Competitor[];
  /** O limite por pessoa na conta (30). */
  limit: number;
}

/** Os números de um concorrente no armazém (API `/competitors/summary`); sem contrato, zeros e sem nome. */
export interface CompetitorSummary {
  cnpj: string;
  /** O nome no contrato mais recente. */
  name: string | null;
  total: number;
  /** Vigentes hoje. */
  active: number;
  expiring90Days?: number;
  activeValue?: number;
  /** Publicados nos últimos 30 dias. */
  last30Days: number;
  /** ISO 8601 com o fuso de Brasília. */
  lastPublishedAt: string | null;
  financialAmendments?: { count: number; complete: boolean };
}

export interface CompetitorSummaryList {
  items: CompetitorSummary[];
}

/** De quem é o documento do cofre: da empresa (a conta) ou de uma pessoa cadastrada. */
export type DocumentOwner = 'EMPRESA' | 'PESSOA';

/** Situação do documento no dia, calculada pela API (válido, vencendo em até 30 dias ou vencido). */
export type DocumentStatus = 'VALID' | 'EXPIRING' | 'EXPIRED';

/** Um tipo do catálogo de documentos (`GET /domains`, `documentTypes`). */
export interface DocumentTypeInfo {
  id: string;
  name: string;
  owner: DocumentOwner;
  category?: string | null;
  legacy?: boolean;
  holderOnly?: boolean;
  procuratorOnly?: boolean;
  /** Certidões e registros que vencem: a validade é obrigatória. */
  validityRequired: boolean;
  /** Dias de validade a partir da emissão, só para sugerir a data (o prazo real varia). */
  defaultValidityDays: number | null;
  /** O tipo é genérico ("Outro documento"): a descrição é obrigatória. */
  descriptionRequired: boolean;
  /** Um documento novo do mesmo tipo (e da mesma pessoa) substitui o anterior, que vai para o histórico. */
  latestOnly: boolean;
  /** O site oficial para emitir o documento, quando há um só para o país; senão nulo. */
  issuerUrl: string | null;
}

/** Documento do cofre (API `/vault/documents`); a chave do arquivo no R2 nunca vem. */
export interface VaultDocument {
  id: number;
  type: string;
  /** A pessoa do documento; nulo nos documentos da empresa. */
  personId: number | null;
  description: string | null;
  /** AAAA-MM-DD. */
  issuedOn: string | null;
  /** AAAA-MM-DD; o próprio dia ainda vale. */
  validUntil: string | null;
  reviewOn?: string | null;
  accountingYear?: number | null;
  fileName: string;
  /** application/pdf, image/jpeg ou image/png. */
  fileType: string;
  /** Bytes. */
  fileSize: number;
  status: DocumentStatus;
  /** Dias até vencer (0 no dia, negativo depois de vencer); nulo sem validade. */
  daysToExpire: number | null;
  /** O vigente do tipo (e da pessoa); falso: histórico de um documento mais novo do mesmo tipo. */
  current: boolean;
  createdAt: string | null;
  signatureConfirmedAt?: string | null;
  supersededAt?: string | null;
  updatedAt: string | null;
  version?: string;
}

export interface VaultDocumentList {
  items: VaultDocument[];
  technicalEvidence?: Array<{ certificateId: number; contractId: number }>;
  publicTechnicalEvidence?: Array<{ certificateId: number; contractKey: string }>;
  accountingYears?: number[];
  companyCnpj?: string | null;
  /** O limite por conta (300). */
  limit: number;
  /** Há R2 configurado: sem ele, enviar e abrir arquivo fica indisponível. */
  storageAvailable: boolean;
}

/** O que a API recebe para guardar um documento: o arquivo vai como data URL. */
export interface NewVaultDocument {
  type: string;
  personId?: number;
  uploadId?: string;
  description?: string;
  issuedOn?: string;
  validUntil?: string;
  reviewOn?: string;
  accountingYear?: number;
  file: { name: string; data: string };
}

/** Na alteração, campo ausente mantém e vazio limpa; o arquivo só vai quando troca. */
export interface VaultDocumentChanges {
  description?: string | null;
  issuedOn?: string | null;
  validUntil?: string | null;
  reviewOn?: string | null;
  accountingYear?: number | null;
  file?: { name: string; data: string };
}

export interface VaultPersonDetails {
  rg?: string | null;
  rgIssuer?: string | null;
  rgState?: string | null;
  nationality?: string | null;
  maritalStatus?: string | null;
  occupation?: string | null;
  zipCode?: string | null;
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
}

/** Pessoa ligada à empresa (API `/vault/people`, só o titular). */
export interface VaultPerson extends VaultPersonDetails {
  id: number;
  userId?: number | null;
  name: string;
  /** Só os 11 dígitos. */
  cpf: string;
  roles: string[];
  jobTitle: string | null;
  email: string | null;
  phone: string | null;
  /** Documentos da pessoa no cofre. */
  documentCount: number;
  createdAt: string | null;
  powerOfAttorneyValidUntil?: string | null;
}

export interface VaultPersonList {
  items: VaultPerson[];
  /** O limite por conta (50). */
  limit: number;
}

export interface NewVaultPerson extends VaultPersonDetails {
  userId?: number;
  name: string;
  cpf: string;
  roles: string[];
  jobTitle?: string;
  email?: string;
  phone?: string;
}

/** Na alteração, campo ausente mantém e vazio limpa (o que pode ficar vazio). */
export type VaultPersonChanges = Partial<NewVaultPerson> & { partnerRole?: 'SOCIO' | 'SOCIO_ADMINISTRADOR' | null };

/** O link de abertura do arquivo, de vida curta, direto do R2. */
export interface VaultDocumentLink {
  url: string;
  expiresInSeconds: number;
  fileName: string;
}

/** Os cadastros federais de sanções consultados na aba Sanções (API `/sanctions`). */
export type SanctionBase = 'CEIS' | 'CNEP' | 'CEPIM';

/** Situação de uma base no dia, calculada pela API: o app só mostra. `NAO_CONSULTADO`: nunca consultada. */
export type SanctionStatus = 'NAO_CONSULTADO' | 'SEM_REGISTRO' | 'EM_VIGOR' | 'ENCERRADA';

export interface SanctionRecord {
  /** O tipo da sanção (CEIS e CNEP) ou o motivo do impedimento (CEPIM). */
  category: string | null;
  organ: string | null;
  /** AAAA-MM-DD. */
  startDate: string | null;
  /** AAAA-MM-DD; nulo: sem data final. */
  endDate: string | null;
  legalBasis: string | null;
  process: string | null;
  note: string | null;
  /** Ainda vale no dia de referência (sem data final, vale; no CEPIM, sempre). */
  inForce: boolean;
}

export interface SanctionBaseResult {
  base: SanctionBase;
  status: SanctionStatus;
  /** Quando foi consultada (ISO de Brasília); nulo: nunca. */
  checkedAt: string | null;
  /** A consulta tem mais de 7 dias. */
  stale: boolean;
  /** A fonte tinha mais registros do que os guardados. */
  truncated: boolean;
  records: SanctionRecord[];
}

export interface SanctionCompany {
  name: string | null;
  /** Os 14 dígitos; nulo: a conta não tem CNPJ e a empresa não pode ser consultada. */
  cnpj: string | null;
  /** A situação cadastral que o Perfil guarda (Receita), só leitura; nulo: nunca consultada. */
  registration: { code: RegistrationStatus; since: string | null; lookedUpAt: string | null } | null;
  bases: SanctionBaseResult[];
}

export interface SanctionPerson {
  id: number;
  name: string;
  roles: string[];
  bases: SanctionBaseResult[];
}

export interface SanctionOverview {
  /** Há chave do portal configurada: sem ela, a consulta fica indisponível. */
  available: boolean;
  /** O dia da situação (hoje em Brasília), AAAA-MM-DD. */
  referenceDate: string;
  /** Uma consulta de menos de tantos minutos vale: a API não chama a fonte de novo. */
  reuseMinutes: number;
  staleDays: number;
  company: SanctionCompany;
  /** As pessoas do cofre, só para o titular; nulo para o colaborador. */
  people: SanctionPerson[] | null;
}

export interface SanctionCheckResult {
  /** O assunto consultado, atualizado; o outro vem nulo. */
  company: SanctionCompany | null;
  person: SanctionPerson | null;
  /** As bases que não puderam ser consultadas agora (as outras foram guardadas). */
  failed: SanctionBase[];
}

export interface CnpjSummary {
  cnpj: string;
  name: string | null;
  /** null: o CNPJ não tem contratos nem licitações vencidas como fornecedor. */
  supplier: { contracts: CnpjContracts; winners: CnpjWinners; topAgencies: CnpjPartner[] } | null;
  /** null: o CNPJ não tem contratos nem editais abertos como órgão. */
  agency: { contracts: CnpjContracts; openNotices: number; topSuppliers: CnpjPartner[] } | null;
  coverage: CnpjCoverage;
}

/** Uma licitação vencida pelo CNPJ. */
export interface CnpjWinnerItem {
  purchaseControlNumber: string;
  year: number;
  agencyCnpj: string;
  agencyName: string | null;
  state: string | null;
  cityName: string | null;
  supplierName: string | null;
  items: number;
  totalValue: number;
  /** AAAA-MM-DD. */
  firstResultDate: string;
  lastResultDate: string;
  /** Id do edital no banco, quando a licitação ainda tem edital. */
  noticeId: number | null;
  /** Endereço da compra na fonte oficial. */
  link: string;
}
