import {
  pgSchema,
  bigserial,
  bigint,
  integer,
  smallint,
  varchar,
  uuid,
  char,
  text,
  boolean,
  numeric,
  timestamp,
  date,
  jsonb,
  customType,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { accounts, users } from './identity';
import type { ProposalAnalysisResult, ProposalProvider } from '../services/proposalAnalysisTypes';
import type {
  BillingCancelOrigin,
  BillingEventStatus,
  BillingEventType,
  BillingMethod,
  CollectionJobKind,
  CollectionJobState,
  CollectionRunStatus,
  CollectionRunType,
  CoverageStatus,
  NotificationCategory,
  DetailCacheType,
  DocumentOwner,
  DocumentPage,
  PersonRole,
  SanctionBase,
  SanctionRecord,
  SearchTermsMode,
  TenderAccessType,
  TenderNotificationType,
  TenderRole,
  TrackingHistoryStatus,
  TrackingStatus,
} from '../domains';

// Tabelas do módulo de Licitações (migrations 0072 a 0076). Funções de busca,
// configuração de texto e a coluna gerada busca_tsv existem só nas migrations.
export const tendersSchema = pgSchema('licitacoes');

/** Coluna tsvector gerada pelo banco: o código só lê. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

const timestampWithZone = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

/** Detalhes gravados em coleta_execucao.detalhes (erros resumidos, ignorados e parâmetros). */
export interface CollectionRunDetails {
  errors?: Array<Record<string, unknown>>;
  omittedErrors?: number;
  [key: string]: unknown;
}

/** Global: dado público de contratações, compartilhado por todas as contas. */
export const tenderNotices = tendersSchema.table(
  'edital',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    pncpControlNumber: varchar('numero_controle_pncp', { length: 60 }).unique(),
    agencyCnpj: varchar('orgao_cnpj', { length: 14 }),
    agencyName: text('orgao_razao_social'),
    governmentSphere: varchar('esfera', { length: 2 }),
    unitCode: varchar('unidade_codigo', { length: 30 }),
    unitName: text('unidade_nome'),
    state: char('uf', { length: 2 }),
    cityName: text('municipio_nome'),
    cityIbgeCode: varchar('municipio_ibge', { length: 7 }),
    modalityId: smallint('modalidade_id'),
    modalityName: text('modalidade_nome'),
    disputeModeId: smallint('modo_disputa_id'),
    disputeModeName: text('modo_disputa_nome'),
    situationId: smallint('situacao_id'),
    situationName: text('situacao_nome'),
    purchaseYear: integer('ano_compra'),
    purchaseSequence: integer('sequencial_compra'),
    purchaseNumber: text('numero_compra'),
    processNumber: text('processo'),
    procurementObject: text('objeto').notNull(),
    additionalInformation: text('informacao_complementar'),
    isPriceRegistration: boolean('srp'),
    estimatedTotalValue: numeric('valor_total_estimado', { precision: 18, scale: 2 }),
    publishedAt: timestampWithZone('data_publicacao_pncp'),
    proposalOpensAt: timestampWithZone('data_abertura_proposta'),
    proposalClosesAt: timestampWithZone('data_encerramento_proposta'),
    pncpUpdatedAt: timestampWithZone('data_atualizacao_pncp'),
    sourceSystemLink: text('link_sistema_origem'),
    pncpLink: text('link_pncp'),
    // O JSON bruto não fica mais aqui: vai para o arquivo no R2. A coluna `payload`
    // continua no banco até a migration 0088 (só a exportação a lê, com SQL próprio).
    payloadHash: char('hash_payload', { length: 64 }).notNull(),
    searchVector: tsvector('busca_tsv').generatedAlwaysAs(
      sql`to_tsvector('licitacoes.pt_unaccent', coalesce(objeto, '') || ' ' || coalesce(informacao_complementar, ''))`,
    ),
    firstCollectedAt: timestampWithZone('primeira_coleta_em').defaultNow().notNull(),
    lastCollectedAt: timestampWithZone('ultima_coleta_em').defaultNow().notNull(),
  },
  (table) => ({
    searchVectorIdx: index('ix_edital_tsv').using('gin', table.searchVector),
    objectTrigramIdx: index('ix_edital_objeto_trgm').using('gin', table.procurementObject.op('gin_trgm_ops')),
    stateIdx: index('ix_edital_uf').on(table.state),
    cityIdx: index('ix_edital_municipio').on(table.cityIbgeCode),
    modalityIdx: index('ix_edital_modalidade').on(table.modalityId),
    closesAtIdx: index('ix_edital_encerramento').on(table.proposalClosesAt),
    publishedAtIdx: index('ix_edital_publicacao').on(table.publishedAt.desc()),
    valueIdx: index('ix_edital_valor').on(table.estimatedTotalValue),
    agencyIdx: index('ix_edital_orgao').on(table.agencyCnpj),
    // Busca por número (migration 0079): as mesmas expressões da consulta em services/noticeSearch.ts.
    numberGroupsIdx: index('ix_edital_numero_grupos').using(
      'gin',
      sql`licitacoes.fn_grupos_digitos(coalesce(${table.purchaseNumber}, '') || ' ' || coalesce(${table.purchaseYear}::text, ''))`,
    ),
    processGroupsIdx: index('ix_edital_processo_grupos').using(
      'gin',
      sql`licitacoes.fn_grupos_digitos(coalesce(${table.processNumber}, '') || ' ' || coalesce(${table.purchaseYear}::text, ''))`,
    ),
    controlNumberGroupsIdx: index('ix_edital_controle_grupos').using('gin', sql`licitacoes.fn_grupos_digitos(${table.pncpControlNumber})`),
  }),
);

/** Identidade nativa de uma fonte oficial, sem alterar o ID usado nos vínculos do edital. */
export const tenderNoticeSourceRefs = tendersSchema.table('edital_fonte', {
  source: text('fonte').notNull(),
  nativeId: text('id_origem').notNull(),
  sourceDate: date('data_fonte', { mode: 'string' }),
  noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
}, (table) => ({
  sourceKey: primaryKey({ columns: [table.source, table.nativeId] }),
  noticeIdx: index('ix_edital_fonte_edital').on(table.noticeId),
}));

/** Global: dias de publicação que a carga inicial de contratos já concluiu (migration 0085). */
export const tenderContractBackfillDays = tendersSchema.table('contrato_carga_dia', {
  day: date('dia', { mode: 'string' }).primaryKey(),
  completedAt: timestampWithZone('concluido_em').defaultNow().notNull(),
  recordsRead: integer('registros_lidos').default(0).notNull(),
  storedCount: integer('gravados').default(0).notNull(),
  termsChecked: integer('aditivos_consultados').default(0).notNull(),
});

/** Global: dias de resultado que a carga histórica de vencedores já concluiu (migration 0087c). */
export const tenderResultBackfillDays = tendersSchema.table('resultado_carga_dia', {
  day: date('dia', { mode: 'string' }).primaryKey(),
  completedAt: timestampWithZone('concluido_em').defaultNow().notNull(),
  recordsRead: integer('registros_lidos').default(0).notNull(),
});

/**
 * Global: o andamento da leitura de cada órgão federal do Compras.gov.br (migration 0087d): o CNPJ do cadastro e o que o
 * PNCP usa, até que ano a carga já leu (e publicou) e quando o ciclo leu os vigentes e os recentes pela última vez.
 */
export const tenderFederalAgencies = tendersSchema.table('federal_orgao', {
  agencyCode: varchar('codigo_orgao', { length: 20 }).primaryKey(),
  name: text('nome').notNull(),
  registeredCnpj: char('cnpj_cadastro', { length: 14 }),
  pncpCnpj: char('cnpj_pncp', { length: 14 }),
  /** null: ainda não medido; false: a fonte não tem contrato dele (remedido a cada 90 dias). */
  hasData: boolean('com_dados'),
  oldestLoadedYear: smallint('carga_ano_mais_antigo'),
  cycleReadAt: timestampWithZone('ciclo_lido_em'),
  latestEnd: date('maior_fim_visto', { mode: 'string' }),
  measuredAt: timestampWithZone('medido_em'),
  /** Brasília, sem fuso (AAAA-MM-DD HH:mm:ss). */
  lastInclusion: timestamp('ultima_inclusao', { mode: 'string' }),
  updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
});

/**
 * Contas com o módulo: cortesia (admin) ou assinatura (teste, pago ou
 * recorrente, migration 0080). A regra de acesso fica na função
 * licitacoes.fn_conta_com_acesso, usada pela trava e pelos avisos.
 */
export const tenderEnabledAccounts = tendersSchema.table('conta_habilitada', {
  accountId: integer('conta_id').primaryKey().references(() => accounts.id, { onDelete: 'cascade' }),
  active: boolean('ativa').default(true).notNull(),
  enabledBy: integer('habilitada_por').references(() => users.id, { onDelete: 'set null' }),
  enabledAt: timestampWithZone('habilitada_em').defaultNow().notNull(),
  accessType: varchar('tipo_acesso', { length: 12 }).$type<TenderAccessType>().default('cortesia').notNull(),
  trialUntil: timestampWithZone('teste_ate'),
  paidUntil: timestampWithZone('pago_ate'),
  recurringId: varchar('recorrente_id', { length: 100 }),
  billedUsers: integer('usuarios_cobrados'),
  lastPaymentId: varchar('ultimo_pagamento_id', { length: 40 }),
  updatedAt: timestampWithZone('atualizada_em').defaultNow().notNull(),
});

/**
 * Histórico de cobrança da assinatura (migration 0004): uma linha por pagamento aprovado ou recusado, assinatura
 * recorrente ativada e cancelada. Sem dado de cartão ou do pagador; o índice único parcial
 * (conta, pagamento, status) impede gravar o mesmo aviso do Mercado Pago duas vezes.
 */
export const tenderBillingHistory = tendersSchema.table(
  'cobranca_historico',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    type: varchar('tipo', { length: 20 }).$type<BillingEventType>().notNull(),
    status: varchar('status', { length: 20 }).$type<BillingEventStatus>().notNull(),
    method: varchar('meio', { length: 20 }).$type<BillingMethod>(),
    origin: varchar('origem', { length: 30 }).$type<BillingCancelOrigin>(),
    amountCents: integer('valor_centavos'),
    users: integer('usuarios'),
    paymentId: varchar('pagamento_id', { length: 40 }),
    recurringId: varchar('recorrente_id', { length: 100 }),
    /** Código da recusa no Mercado Pago (`status_detail`); a tela não o mostra. */
    detail: varchar('detalhe', { length: 100 }),
    occurredAt: timestampWithZone('ocorrido_em').defaultNow().notNull(),
  },
  (table) => ({
    accountIdx: index('ix_cobranca_historico_conta').on(table.accountId, table.occurredAt, table.id),
    paymentUnique: uniqueIndex('ux_cobranca_historico_pagamento')
      .on(table.accountId, table.paymentId, table.status)
      .where(sql`${table.paymentId} is not null`),
  }),
);

/** Colaboradores com acesso ao módulo: trava da conta, gerida pelo titular (que tem acesso sem linha aqui). */
export const tenderMemberAccess = tendersSchema.table(
  'acesso_membro',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    grantedBy: integer('concedido_por').references(() => users.id, { onDelete: 'set null' }),
    grantedAt: timestampWithZone('concedido_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.userId] }),
  }),
);

/**
 * Quem pode usar o módulo em cada conta agora (view da migration 0006): o titular e os colaboradores ativos com acesso. É
 * por ela que a rotina diária sabe a quem avisar sem ler a identidade em `public`; só leitura.
 */
export const tenderUsersWithAccess = tendersSchema
  .view('usuario_com_acesso', {
    accountId: integer('conta_id').notNull(),
    userId: integer('usuario_id').notNull(),
    role: varchar('papel', { length: 12 }).$type<TenderRole>().notNull(),
  })
  .existing();

export const tenderNoticeInterests = tendersSchema.table('edital_preferencia', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  terms: text('termos').array().notNull().default(sql`'{}'`),
  updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.accountId, table.userId] }),
}));

export const tenderSavedSearches = tendersSchema.table(
  'busca_salva',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('nome', { length: 120 }).notNull(),
    terms: text('termos').array().notNull().default(sql`'{}'`),
    termsMode: varchar('modo_termos', { length: 3 }).$type<SearchTermsMode>().notNull().default('OU'),
    excludedTerms: text('termos_exclusao').array().notNull().default(sql`'{}'`),
    states: char('ufs', { length: 2 }).array().notNull().default(sql`'{}'`),
    cityIbgeCodes: varchar('municipios_ibge', { length: 7 }).array().notNull().default(sql`'{}'`),
    agencyCnpjs: varchar('orgaos_cnpj', { length: 14 }).array().notNull().default(sql`'{}'`),
    modalities: smallint('modalidades').array().notNull().default(sql`'{}'`),
    minValue: numeric('valor_min', { precision: 18, scale: 2 }),
    maxValue: numeric('valor_max', { precision: 18, scale: 2 }),
    // Com faixa de valor, edital sem valor estimado só entra com a opção ligada (migration 0076).
    includeWithoutValue: boolean('incluir_sem_valor').default(false).notNull(),
    // NULL = indiferente
    onlyPriceRegistration: boolean('apenas_srp'),
    notify: boolean('notificar').default(true).notNull(),
    active: boolean('ativa').default(true).notNull(),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    accountUserIdx: index('ix_busca_conta_usuario').on(table.accountId, table.userId).where(sql`ativa`),
  }),
);

/**
 * Buscas salvas de contratos (migrations 0086 e 0087b): os critérios da tela,
 * menos número, ano e "Só favoritos". `activeTotal` é o total de vigentes que
 * batem, contado no armazém ao salvar e na rotina diária, em `activeTotalAt`.
 */
export const tenderContractSavedSearches = tendersSchema.table(
  'busca_salva_contrato',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('nome', { length: 120 }).notNull(),
    terms: text('termos').array().notNull().default(sql`'{}'`),
    termsMode: varchar('modo_termos', { length: 3 }).$type<SearchTermsMode>().notNull().default('OU'),
    excludedTerms: text('termos_exclusao').array().notNull().default(sql`'{}'`),
    states: char('ufs', { length: 2 }).array().notNull().default(sql`'{}'`),
    cityIbgeCodes: varchar('municipios_ibge', { length: 7 }).array().notNull().default(sql`'{}'`),
    agencyCnpjs: varchar('orgaos_cnpj', { length: 14 }).array().notNull().default(sql`'{}'`),
    categories: smallint('categorias').array().notNull().default(sql`'{}'`),
    supplierCnpjs: varchar('fornecedores_cnpj', { length: 14 }).array().notNull().default(sql`'{}'`),
    minValue: numeric('valor_min', { precision: 18, scale: 2 }),
    maxValue: numeric('valor_max', { precision: 18, scale: 2 }),
    // Com faixa de valor, contrato sem valor global só entra com a opção ligada.
    includeWithoutValue: boolean('incluir_sem_valor').default(false).notNull(),
    notify: boolean('notificar').default(true).notNull(),
    active: boolean('ativa').default(true).notNull(),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
    activeTotal: integer('total_vigentes'),
    recentTotal: integer('total_novos'),
    activeTotalAt: timestampWithZone('total_em'),
  },
  (table) => ({
    accountUserIdx: index('ix_busca_contrato_conta_usuario').on(table.accountId, table.userId).where(sql`ativa`),
  }),
);

/**
 * Favoritos de contratos de cada pessoa na conta (migrations 0086 e 0087b): só
 * ela vê os seus. O contrato mora no armazém do R2 (contractStore), então o
 * favorito guarda o número de controle dele, sem chave estrangeira.
 */
export const tenderContractFavorites = tendersSchema.table(
  'favorito_contrato',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contractKey: varchar('contrato_chave', { length: 60 }).notNull(),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.userId, table.contractKey] }),
    contractKeyIdx: index('ix_favorito_contrato_chave').on(table.contractKey),
  }),
);

/**
 * Concorrentes monitorados de cada pessoa na conta (migration 0005): o CNPJ do fornecedor que ela acompanha, com um
 * apelido opcional; só ela vê os seus. O nome vem do armazém de contratos (nada dele é gravado aqui). `notifySince` é o
 * instante em que o aviso de contrato novo passou a valer (criação e religação): só contratos publicados no dia dele ou
 * depois geram aviso.
 */
export const tenderCompetitors = tendersSchema.table(
  'concorrente_monitorado',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    cnpj: varchar('cnpj', { length: 14 }).notNull(),
    nickname: varchar('apelido', { length: 80 }),
    notify: boolean('notificar').default(true).notNull(),
    notifySince: timestampWithZone('aviso_desde').defaultNow().notNull(),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.userId, table.cnpj] }),
  }),
);

/**
 * Pessoas ligadas à empresa (migration 0006): sócios, representantes, procuradores e responsáveis técnicos, com o CPF
 * (único na conta) e os papéis. Dado pessoal de terceiros: só o titular da conta lê e altera (a API confere).
 */
export const tenderPeople = tendersSchema.table(
  'pessoa',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').references(() => users.id, { onDelete: 'set null' }),
    name: varchar('nome', { length: 120 }).notNull(),
    /** Só os 11 dígitos. */
    cpf: varchar('cpf', { length: 11 }).notNull(),
    roles: text('papeis').array().$type<PersonRole[]>().notNull(),
    jobTitle: varchar('cargo', { length: 80 }),
    email: varchar('email', { length: 255 }),
    phone: varchar('telefone', { length: 20 }),
    rg: varchar('rg', { length: 30 }),
    rgIssuer: varchar('orgao_expedidor', { length: 40 }),
    rgState: varchar('uf_emissao_rg', { length: 2 }),
    nationality: varchar('nacionalidade', { length: 80 }),
    maritalStatus: varchar('estado_civil', { length: 60 }),
    occupation: varchar('profissao', { length: 120 }),
    zipCode: varchar('cep', { length: 8 }),
    street: varchar('logradouro', { length: 200 }),
    number: varchar('numero', { length: 20 }),
    complement: varchar('complemento', { length: 200 }),
    district: varchar('bairro', { length: 100 }),
    city: varchar('municipio', { length: 100 }),
    state: varchar('uf', { length: 2 }),
    createdBy: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    accountCpfKey: unique('pessoa_conta_cpf_key').on(table.accountId, table.cpf),
    accountUserKey: unique('pessoa_conta_usuario_key').on(table.accountId, table.userId),
    // Alvo da chave estrangeira composta de `documento`: o documento só aponta para uma pessoa da mesma conta.
    idAccountKey: unique('pessoa_id_conta_key').on(table.id, table.accountId),
  }),
);

export const tenderAccountingYears = tendersSchema.table(
  'exercicio_contabil',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    year: smallint('ano').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.year] }),
    validYear: check('exercicio_contabil_ano_valido', sql`${table.year} between 1900 and 2100`),
  }),
);

/**
 * Tipos de documento cadastrados pela conta (migration 0031). O código (`codigo`) é o que `documento.tipo` e os modelos
 * gravam; a página decide a aba de Documentos ou o Comercial. Tipo em uso não se apaga: arquiva.
 */
export const tenderDocumentTypes = tendersSchema.table(
  'tipo_documento',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    id: varchar('codigo', { length: 30 }).notNull(),
    name: varchar('nome', { length: 120 }).notNull(),
    page: varchar('pagina', { length: 12 }).$type<DocumentPage>().notNull(),
    owner: varchar('titular', { length: 7 }).$type<DocumentOwner>().notNull().default('EMPRESA'),
    validityRequired: boolean('exige_validade').notNull().default(false),
    defaultValidityDays: smallint('validade_padrao_dias'),
    latestOnly: boolean('substitui_anterior').notNull().default(false),
    accountingYear: boolean('por_exercicio').notNull().default(false),
    linksContract: boolean('vincula_contrato').notNull().default(false),
    issuerUrl: varchar('link_emissor', { length: 300 }),
    archivedAt: timestampWithZone('arquivado_em'),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.id] }),
    nameKey: uniqueIndex('ux_tipo_documento_nome').on(table.accountId, sql`lower(${table.name})`),
    validPage: check('tipo_documento_pagina', sql`${table.page} in ('proposta', 'habilitacao', 'declaracoes', 'orcamento')`),
    validOwner: check('tipo_documento_titular', sql`${table.owner} in ('EMPRESA', 'PESSOA')`),
    validDays: check('tipo_documento_validade', sql`${table.defaultValidityDays} is null or ${table.defaultValidityDays} between 1 and 3650`),
  }),
);

/** Documentos da empresa ou da pessoa, com metadados e referência ao arquivo privado no R2. */
export const tenderDocuments = tendersSchema.table(
  'documento',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    type: varchar('tipo', { length: 30 }).notNull(),
    personId: bigint('pessoa_id', { mode: 'number' }),
    description: varchar('descricao', { length: 120 }),
    /** AAAA-MM-DD. */
    issuedOn: date('emitido_em', { mode: 'string' }),
    /** AAAA-MM-DD; o próprio dia ainda vale. */
    validUntil: date('valido_ate', { mode: 'string' }),
    reviewOn: date('revisar_em', { mode: 'string' }),
    accountingYear: smallint('exercicio_ano'),
    /** Chave do objeto no R2 (relativa à pasta do ambiente); nunca sai na API. */
    originNoticeId: bigint('edital_origem_id',{mode:'number'}).references(()=>tenderNotices.id),
    fileKey: varchar('arquivo_chave', { length: 255 }).notNull(),
    fileName: varchar('arquivo_nome', { length: 200 }).notNull(),
    fileType: varchar('arquivo_tipo', { length: 100 }).notNull(),
    fileSize: integer('arquivo_bytes').notNull(),
    createdBy: integer('criado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    signatureConfirmedAt: timestampWithZone('assinatura_confirmada_em'),
    supersededAt: timestampWithZone('substituido_em'),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    // Chave composta: o documento nunca aponta para uma pessoa de outra conta. Apagar a pessoa apaga os documentos.
    personFk: foreignKey({
      name: 'documento_pessoa_fkey',
      columns: [table.personId, table.accountId],
      foreignColumns: [tenderPeople.id, tenderPeople.accountId],
    }).onDelete('cascade'),
    accountingYearFk: foreignKey({
      name: 'documento_exercicio_fkey',
      columns: [table.accountId, table.accountingYear],
      foreignColumns: [tenderAccountingYears.accountId, tenderAccountingYears.year],
    }),
    accountingYearIdx: index('ix_documento_conta_exercicio').on(table.accountId, table.accountingYear)
      .where(sql`${table.accountingYear} IS NOT NULL`),
    accountTypeIdx: index('ix_documento_conta_tipo').on(table.accountId, table.type, table.personId),
    accountDocumentKey: unique('documento_conta_id_key').on(table.accountId, table.id),
    // O tipo é da própria conta. A assinatura só vale para tipos de Declarações (conferido no serviço).
    typeFk: foreignKey({
      name: 'documento_tipo_fkey',
      columns: [table.accountId, table.type],
      foreignColumns: [tenderDocumentTypes.accountId, tenderDocumentTypes.id],
    }),
    validityIdx: index('ix_documento_validade').on(table.validUntil).where(sql`valido_ate IS NOT NULL`),
    personIdx: index('ix_documento_pessoa').on(table.personId, table.accountId).where(sql`pessoa_id IS NOT NULL`),
  }),
);

export const tenderTechnicalEvidence = tendersSchema.table(
  'documento_atestado_contrato',
  {
    accountId: integer('conta_id').notNull(),
    certificateId: bigint('atestado_id', { mode: 'number' }).notNull(),
    contractId: bigint('contrato_id', { mode: 'number' }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.certificateId, table.contractId] }),
    certificateFk: foreignKey({
      name: 'documento_atestado_contrato_atestado_fkey',
      columns: [table.accountId, table.certificateId],
      foreignColumns: [tenderDocuments.accountId, tenderDocuments.id],
    }).onDelete('cascade'),
    contractFk: foreignKey({
      name: 'documento_atestado_contrato_contrato_fkey',
      columns: [table.accountId, table.contractId],
      foreignColumns: [tenderDocuments.accountId, tenderDocuments.id],
    }).onDelete('cascade'),
    contractIdx: index('ix_documento_atestado_contrato_contrato').on(table.accountId, table.contractId),
    differentDocuments: check('documento_atestado_contrato_distintos', sql`${table.certificateId} <> ${table.contractId}`),
  }),
);

export const tenderPublicTechnicalEvidence = tendersSchema.table(
  'documento_atestado_contrato_publico',
  {
    accountId: integer('conta_id').notNull(),
    certificateId: bigint('atestado_id', { mode: 'number' }).notNull(),
    contractKey: varchar('contrato_chave', { length: 60 }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.certificateId, table.contractKey] }),
    certificateFk: foreignKey({
      name: 'documento_atestado_contrato_publico_atestado_fkey',
      columns: [table.accountId, table.certificateId],
      foreignColumns: [tenderDocuments.accountId, tenderDocuments.id],
    }).onDelete('cascade'),
  }),
);

/**
 * Última consulta de uma base de sanções (migration 0007): da empresa da conta (`personId` nulo) ou de uma pessoa do cofre.
 * Guarda só a data, quem consultou e os registros já reduzidos; nada de CPF, CNPJ ou nome do sancionado. A situação (sem
 * registro, em vigor, encerrada) sai dos registros e do dia de hoje. Apagar a pessoa apaga as consultas dela.
 */
export const tenderSanctionChecks = tendersSchema.table(
  'consulta_sancao',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    personId: bigint('pessoa_id', { mode: 'number' }),
    base: varchar('base', { length: 5 }).$type<SanctionBase>().notNull(),
    records: jsonb('registros').$type<SanctionRecord[]>().notNull().default(sql`'[]'::jsonb`),
    /** A fonte tinha mais registros do que os guardados (a API lê até 3 páginas por base). */
    truncated: boolean('truncado').default(false).notNull(),
    checkedAt: timestampWithZone('consultado_em').defaultNow().notNull(),
    checkedBy: integer('consultado_por').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => ({
    // Chave composta: a consulta nunca aponta para uma pessoa de outra conta. Apagar a pessoa apaga as consultas.
    personFk: foreignKey({
      name: 'consulta_sancao_pessoa_fkey',
      columns: [table.personId, table.accountId],
      foreignColumns: [tenderPeople.id, tenderPeople.accountId],
    }).onDelete('cascade'),
    companyKey: uniqueIndex('ux_consulta_sancao_empresa').on(table.accountId, table.base).where(sql`pessoa_id IS NULL`),
    personKey: uniqueIndex('ux_consulta_sancao_pessoa')
      .on(table.accountId, table.personId, table.base)
      .where(sql`pessoa_id IS NOT NULL`),
  }),
);

/** Favoritos de cada pessoa na conta (migration 0078): só ela vê os seus. */
export const tenderFavorites = tendersSchema.table(
  'favorito',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.userId, table.noticeId] }),
    noticeIdx: index('ix_favorito_edital').on(table.noticeId),
  }),
);

/** Acompanhamento compartilhado pela equipe da conta: uma linha por conta e edital. */
export const tenderTrackings = tendersSchema.table(
  'acompanhamento',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 20 }).$type<TrackingStatus>().notNull(),
    note: text('observacao'),
    updatedBy: integer('atualizado_por').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.noticeId] }),
  }),
);

export const tenderTrackingHistory = tendersSchema.table(
  'acompanhamento_historico',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
    previousStatus: varchar('status_anterior', { length: 20 }).$type<TrackingHistoryStatus>(),
    newStatus: varchar('status_novo', { length: 20 }).$type<TrackingHistoryStatus>().notNull(),
    note: text('observacao'),
    userId: integer('usuario_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestampWithZone('criado_em').defaultNow().notNull(),
  },
  (table) => ({
    accountNoticeIdx: index('ix_historico_conta_edital').on(table.accountId, table.noticeId),
  }),
);

export const tenderNotifications = tendersSchema.table(
  'notificacao',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: varchar('tipo', { length: 30 }).$type<TenderNotificationType>().notNull(),
    title: text('titulo').notNull(),
    message: text('mensagem'),
    // Caminho a partir do início do app do módulo (ex.: /editais/123); a tela completa com /licitacoes/app.
    link: text('link').notNull(),
    noticeId: bigint('edital_id', { mode: 'number' }).references(() => tenderNotices.id, { onDelete: 'cascade' }),
    savedSearchId: bigint('busca_salva_id', { mode: 'number' }).references(() => tenderSavedSearches.id, { onDelete: 'set null' }),
    // Aviso de contrato (migrations 0086 e 0087b): um aviso é de um edital ou de um contrato (número de controle), nunca dos dois.
    contractKey: varchar('contrato_chave', { length: 60 }),
    // Aviso de vencimento de documento do cofre (migration 0006): o documento, que leva o aviso junto ao ser apagado.
    documentId: bigint('documento_id', { mode: 'number' }).references(() => tenderDocuments.id, { onDelete: 'cascade' }),
    // Desambigua EDITAL_ALTERADO (data de atualização), prazos (data de encerramento) e
    // os avisos de contrato e de documento (vencimento, AAAA-MM-DD).
    reference: text('referencia'),
    context: jsonb('contexto').$type<{ supplierCnpj: string; supplierName: string; agencyName: string | null; state: string | null; value: number | null }>(),
    emailSentAt: timestampWithZone('email_enviado_em'),
    digestSentAt: timestampWithZone('resumo_enviado_em'),
    readAt: timestampWithZone('lida_em'),
    createdAt: timestampWithZone('criada_em').defaultNow().notNull(),
  },
  (table) => ({
    uniqueNotification: uniqueIndex('ux_notificacao_unica').on(
      table.accountId,
      table.userId,
      table.type,
      table.noticeId,
      sql`coalesce(${table.reference}, '')`,
    ),
    unreadIdx: index('ix_notificacao_nao_lidas')
      .on(table.accountId, table.userId, table.createdAt.desc())
      .where(sql`lida_em IS NULL`),
    uniqueContractNotification: uniqueIndex('ux_notificacao_contrato_unica')
      .on(table.accountId, table.userId, table.type, table.contractKey, sql`coalesce(${table.reference}, '')`)
      .where(sql`contrato_chave IS NOT NULL`),
    uniqueDocumentNotification: uniqueIndex('ux_notificacao_documento_unica')
      .on(table.accountId, table.userId, table.type, table.documentId, sql`coalesce(${table.reference}, '')`)
      .where(sql`documento_id IS NOT NULL`),
  }),
);

export const tenderNotificationPreferences = tendersSchema.table('notificacao_preferencia', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  userId: integer('usuario_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  category: varchar('categoria', { length: 20 }).$type<NotificationCategory>().notNull(),
  bell: boolean('sino').default(true).notNull(),
  email: boolean('email').default(false).notNull(),
  digest: boolean('resumo').default(false).notNull(),
  updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
}, (table) => ({
  pk: primaryKey({ columns: [table.accountId, table.userId, table.category] }),
}));

/** Global: registro de cada execução do coletor. */
export const tenderCollectionRuns = tendersSchema.table('coleta_execucao', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  type: varchar('tipo', { length: 20 }).$type<CollectionRunType>().notNull(),
  status: varchar('status', { length: 20 }).$type<CollectionRunStatus>().notNull(),
  startedAt: timestampWithZone('iniciado_em').defaultNow().notNull(),
  finishedAt: timestampWithZone('finalizado_em'),
  requestCount: integer('requisicoes').default(0).notNull(),
  recordsRead: integer('registros_lidos').default(0).notNull(),
  newCount: integer('novos').default(0).notNull(),
  updatedCount: integer('atualizados').default(0).notNull(),
  notificationCount: integer('notificacoes').default(0).notNull(),
  errorCount: integer('erros').default(0).notNull(),
  details: jsonb('detalhes').$type<CollectionRunDetails>().default(sql`'{}'::jsonb`).notNull(),
});

/** Recorte de uma tarefa da fila: UF, ano, mês (AAAA-MM), município (IBGE) e dia, conforme a fonte. */
export interface CollectionJobSlice {
  state?: string;
  year?: number;
  month?: string;
  municipality?: string;
  day?: string;
  /** Órgão na fonte, quando ela exige (TCE-RS). */
  agency?: string;
}

/**
 * Global: fila única da coleta (plano .plans/coleta-estruturada-licitacoes.md). Uma tarefa por chave
 * (tipo, fonte e recorte); o executor reserva com FOR UPDATE SKIP LOCKED e o supervisor lê o batimento.
 */
export const tenderCollectionJobs = tendersSchema.table(
  'coleta_tarefa',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    key: text('chave').notNull().unique(),
    kind: varchar('tipo', { length: 30 }).$type<CollectionJobKind>().notNull(),
    source: varchar('fonte', { length: 60 }).notNull(),
    slice: jsonb('recorte').$type<CollectionJobSlice>().default(sql`'{}'::jsonb`).notNull(),
    priority: smallint('prioridade').notNull(),
    state: varchar('estado', { length: 20 }).$type<CollectionJobState>().default('PENDENTE').notNull(),
    attempts: integer('tentativas').default(0).notNull(),
    maxAttempts: integer('max_tentativas').default(5).notNull(),
    nextAttemptAt: timestampWithZone('proxima_tentativa_em').defaultNow().notNull(),
    startedAt: timestampWithZone('iniciada_em'),
    heartbeatAt: timestampWithZone('batimento_em'),
    finishedAt: timestampWithZone('concluida_em'),
    worker: text('executor'),
    runId: bigint('execucao_id', { mode: 'number' }).references(() => tenderCollectionRuns.id, { onDelete: 'set null' }),
    error: text('erro'),
    details: jsonb('detalhes').$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    createdAt: timestampWithZone('criada_em').defaultNow().notNull(),
    updatedAt: timestampWithZone('atualizada_em').defaultNow().notNull(),
  },
  (table) => ({
    next: index('coleta_tarefa_proxima').on(table.priority, table.nextAttemptAt, table.id)
      .where(sql`estado IN ('PENDENTE', 'AGUARDANDO')`),
    heartbeat: index('coleta_tarefa_batimento').on(table.heartbeatAt).where(sql`estado = 'EXECUTANDO'`),
    bySource: index('coleta_tarefa_fonte').on(table.source, table.state),
  }),
);

/** Global: mapa de cobertura, um município do IBGE por fonte, com a data até onde a coleta chegou. */
export const tenderCoverage = tendersSchema.table(
  'coleta_cobertura',
  {
    municipalityCode: char('municipio_ibge', { length: 7 }).notNull(),
    source: varchar('fonte', { length: 60 }).notNull(),
    status: varchar('situacao', { length: 20 }).$type<CoverageStatus>().default('PENDENTE').notNull(),
    collectedThrough: date('coletado_ate', { mode: 'string' }),
    lastCollectedAt: timestampWithZone('ultima_coleta_em'),
    details: jsonb('detalhes').$type<Record<string, unknown>>().default(sql`'{}'::jsonb`).notNull(),
    updatedAt: timestampWithZone('atualizada_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.municipalityCode, table.source] }),
    bySource: index('coleta_cobertura_fonte').on(table.source, table.status),
  }),
);

/** Global: itens e arquivos do PNCP abertos na tela de detalhe (cache de 24 h). */
export const tenderDetailCache = tendersSchema.table(
  'cache_detalhe',
  {
    noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
    type: varchar('tipo', { length: 10 }).$type<DetailCacheType>().notNull(),
    content: jsonb('conteudo').$type<unknown>().notNull(),
    fetchedAt: timestampWithZone('obtido_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.noticeId, table.type] }),
  }),
);

export type TenderNotice = typeof tenderNotices.$inferSelect;
export type NewTenderNotice = typeof tenderNotices.$inferInsert;

export const tenderProposalDrafts = tendersSchema.table(
  'proposta_rascunho',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    originalId: uuid('proposta_original_id'),
    title: varchar('nome', { length: 120 }).notNull(),
    noticeId: bigint('edital_id', { mode: 'number' }).references(() => tenderNotices.id, { onDelete: 'set null' }),
    referenceDate: date('data_conferencia', { mode: 'string' }),
    representativeId: bigint('representante_id', { mode: 'number' }),
    noticeDeadline: timestampWithZone('prazo_edital_conferido'),
    requirements: jsonb('exigencias').$type<Array<{ type: string; maxAgeDays: number | null }>>().notNull().default([]),
    revision: integer('revisao').default(1).notNull(),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.id] }),
    accountUpdatedIdx: index('ix_proposta_rascunho_conta_atualizado').on(table.accountId, table.updatedAt.desc(), table.id),
    accountNoticeIdx: index('ix_proposta_rascunho_conta_edital').on(table.accountId, table.noticeId),
    // A migration define a FK composta e aplica SET NULL apenas a representante_id.
    representativeIdx: index('ix_proposta_rascunho_representante').on(table.accountId, table.representativeId)
      .where(sql`${table.representativeId} is not null`),
    originalFk: foreignKey({
      name: 'proposta_rascunho_original_fkey',
      columns: [table.accountId, table.originalId],
      foreignColumns: [table.accountId, table.id],
    }).onDelete('cascade'),
    adaptationKey: unique('proposta_rascunho_original_key').on(table.accountId, table.originalId),
    differentVersions: check('proposta_rascunho_original_distinta', sql`${table.originalId} <> ${table.id}`),
  }),
);

export const tenderProposalDocuments = tendersSchema.table(
  'proposta_rascunho_documento',
  {
    accountId: integer('conta_id').notNull(),
    draftId: uuid('proposta_id').notNull(),
    documentId: bigint('documento_id', { mode: 'number' }).notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.draftId, table.documentId] }),
    draftFk: foreignKey({
      name: 'proposta_rascunho_documento_proposta_fkey',
      columns: [table.accountId, table.draftId],
      foreignColumns: [tenderProposalDrafts.accountId, tenderProposalDrafts.id],
    }).onDelete('cascade'),
    documentFk: foreignKey({
      name: 'proposta_rascunho_documento_documento_fkey',
      columns: [table.accountId, table.documentId],
      foreignColumns: [tenderDocuments.accountId, tenderDocuments.id],
    }),
    accountDocumentIdx: index('ix_proposta_rascunho_documento_conta_documento').on(table.accountId, table.documentId),
  }),
);

export const tenderProposalAiSettings = tendersSchema.table('proposta_integracao_ia', {
  accountId: integer('conta_id').primaryKey().references(() => accounts.id, { onDelete: 'cascade' }),
  openai: text('chave_openai'),
  anthropic: text('chave_anthropic'),
  preferred: varchar('provedor_preferido', { length: 12 }).$type<ProposalProvider>(),
});

export const tenderProposalAnalyses = tendersSchema.table(
  'proposta_analise',
  {
    accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    noticeId: bigint('edital_id', { mode: 'number' }).notNull().references(() => tenderNotices.id, { onDelete: 'cascade' }),
    provider: varchar('provedor', { length: 12 }).$type<ProposalProvider>().notNull(),
    executionId: uuid('execucao_id'),
    expiresAt: timestampWithZone('execucao_expira_em'),
    noticeVersion: text('versao_edital'),
    sourceVersion: char('versao_fontes', { length: 64 }),
    result: jsonb('resultado').$type<ProposalAnalysisResult>(),
    error: varchar('erro', { length: 240 }),
    updatedAt: timestampWithZone('atualizado_em').defaultNow().notNull(),
  },
  (table) => ({ pk: primaryKey({ columns: [table.accountId, table.noticeId, table.provider] }) }),
);

export const tenderProposalItems = tendersSchema.table(
  'proposta_rascunho_item',
  {
    accountId: integer('conta_id').notNull(),
    draftId: uuid('proposta_id').notNull(),
    position: integer('posicao').notNull(),
    number: varchar('numero', { length: 20 }).notNull(),
    description: varchar('descricao', { length: 1200 }).notNull(),
    unit: varchar('unidade', { length: 32 }).notNull(),
    quantity: numeric('quantidade', { precision: 18, scale: 6 }),
    unitPrice: numeric('valor_unitario', { precision: 18, scale: 6 }),
    discount: numeric('desconto', { precision: 9, scale: 6 }),
    total: numeric('valor_total', { precision: 14, scale: 2 }),
    basis: varchar('base', { length: 5 }).$type<'price' | 'total'>().notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.accountId, table.draftId, table.position] }),
    draftFk: foreignKey({
      columns: [table.accountId, table.draftId],
      foreignColumns: [tenderProposalDrafts.accountId, tenderProposalDrafts.id],
      name: 'proposta_rascunho_item_conta_id_proposta_id_fkey',
    }).onDelete('cascade'),
  }),
);

export const studioVersions = tendersSchema.table('documento_editor', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  revision: integer('revisao').notNull(),
  kind: varchar('tipo', {length: 16}).notNull(),
  title: varchar('titulo', {length: 150}).notNull(),
  payload: jsonb('conteudo').$type<import('../services/documentInput').StudioPayload>().notNull(),
  noticeId: bigint('edital_id', { mode: 'number' }).references(() => tenderNotices.id, {onDelete:'set null'}),
  pdfId: uuid('arquivo_pdf'),
  documentId: bigint('documento_id',{mode:'number'}),
  current: boolean('vigente').notNull().default(true),
  updatedAt: timestampWithZone('atualizado_em').notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.accountId,t.id,t.revision] }),
  uniqueIndex('ux_documento_editor_vigente').on(t.accountId,t.id).where(sql`${t.current}`),
  index('ix_documento_editor_lista').on(t.accountId,t.kind,t.updatedAt.desc(),t.id).where(sql`${t.current}`),
  index('ix_cliente_documento').on(t.accountId,sql`(${t.payload}->>'customerId')`).where(sql`${t.current} AND ${t.kind}='document'`),
  index('ix_documento_editor_edital').on(t.noticeId).where(sql`${t.noticeId} is not null`),
]);

export const preparations=tendersSchema.table('preparacao',{
  accountId:integer('conta_id').notNull().references(()=>accounts.id,{onDelete:'cascade'}),
  noticeId:bigint('edital_id',{mode:'number'}).notNull().references(()=>tenderNotices.id),
  revision:integer('revisao').notNull(),
  state:jsonb('conteudo').$type<import('../services/preparationRules').Preparation>().notNull(),
  userId:integer('responsavel_id').notNull(),
  updatedAt:timestampWithZone('atualizado_em').defaultNow().notNull(),
}, t=>[primaryKey({columns:[t.accountId,t.noticeId,t.revision]})]);
export const preparationDocuments=tendersSchema.table('preparacao_documento',{
  accountId:integer('conta_id').notNull(),
  noticeId:bigint('edital_id',{mode:'number'}).notNull(),
  revision:integer('revisao').notNull(),
  requirementId:uuid('exigencia').notNull(),
  documentId:bigint('documento_id',{mode:'number'}).notNull(),
},t=>[primaryKey({columns:[t.accountId,t.noticeId,t.revision,t.requirementId,t.documentId]}),
foreignKey({columns:[t.accountId,t.documentId],foreignColumns:[tenderDocuments.accountId,tenderDocuments.id]}),
foreignKey({columns:[t.accountId,t.noticeId,t.revision],foreignColumns:[preparations.accountId,preparations.noticeId,preparations.revision]}).onDelete('cascade')]);

export const customers = tendersSchema.table(
  'cliente',
  {
    accountId: integer('conta_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    cnpj: varchar('cnpj', { length: 14 }),
    legalName: text('razao_social').notNull(),
    profile: jsonb('perfil').$type<import('../services/customerInput').CustomerInput['profile']>().notNull(),
    parentId: uuid('principal_id'),
    archived: boolean('arquivado').notNull().default(false),
    revision: integer('revisao').notNull().default(1),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.id] }),
    uniqueIndex('uq_cliente_destinatario').on(
      t.accountId, sql`coalesce(${t.cnpj}, '')`,
      sql`lower(btrim(coalesce(${t.profile}->>'displayName', ${t.legalName})))`,
      sql`lower(btrim(coalesce(${t.profile}->>'city', '')))`,
      sql`upper(btrim(coalesce(${t.profile}->>'state', '')))`,
    ),
    index('ix_cliente_cnpj').on(t.accountId, t.cnpj, t.archived),
    foreignKey({ columns: [t.accountId, t.parentId], foreignColumns: [t.accountId, t.id] }),
    check('cliente_principal', sql`${t.parentId} IS DISTINCT FROM ${t.id}`),
    index('ix_cliente_lista').on(t.accountId, t.archived, t.legalName, t.id),
  ],
);
export const customerNotices = tendersSchema.table(
  'cliente_edital',
  {
    accountId: integer('conta_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    noticeId: bigint('edital_id', { mode: 'number' })
      .notNull()
      .references(() => tenderNotices.id, { onDelete: 'cascade' }),
    customerId: uuid('cliente_id'),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.noticeId] }),
    foreignKey({ columns: [t.accountId, t.customerId], foreignColumns: [customers.accountId, customers.id] }),
    index('ix_cliente_edital').on(t.accountId, t.customerId),
  ],
);

export const commercialFiles = tendersSchema.table('arquivo_comercial', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  name: text('nome').notNull(),
  mime: text('tipo').notNull(),
  size: integer('tamanho').notNull(),
}, t => [primaryKey({ columns: [t.accountId, t.id] })]);

export const commercialMaterials = tendersSchema.table('material_comercial', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  name: text('nome').notNull(),
  kind: text('tipo').$type<import('../services/commercialInput').MaterialKind>().notNull(),
  fileId: uuid('arquivo_id').notNull(),
  archived: boolean('arquivado').notNull().default(false),
  revision: integer('revisao').notNull().default(1),
}, t => [
  primaryKey({ columns: [t.accountId, t.id] }),
  foreignKey({ columns: [t.accountId, t.fileId], foreignColumns: [commercialFiles.accountId, commercialFiles.id] }),
  index('ix_material_lista').on(t.accountId, t.archived, t.name, t.id),
]);

export const commercialProducts = tendersSchema.table('produto_comercial', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  code: text('codigo'),
  name: text('nome').notNull(),
  profile: jsonb('ficha').$type<import('../services/commercialInput').StoredProductProfile>().notNull(),
  archived: boolean('arquivado').notNull().default(false),
  revision: integer('revisao').notNull().default(1),
}, t => [
  primaryKey({ columns: [t.accountId, t.id] }),
  unique().on(t.accountId, t.code),
  index('ix_produto_lista').on(t.accountId, t.archived, t.name, t.id),
]);

export const productMaterials = tendersSchema.table('produto_material', {
  accountId: integer('conta_id').notNull(),
  productId: uuid('produto_id').notNull(),
  materialId: uuid('material_id').notNull(),
}, t => [
  primaryKey({ columns: [t.accountId, t.productId, t.materialId] }),
  foreignKey({ columns: [t.accountId, t.productId], foreignColumns: [commercialProducts.accountId, commercialProducts.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.accountId, t.materialId], foreignColumns: [commercialMaterials.accountId, commercialMaterials.id] }).onDelete('cascade'),
  index('ix_material_produto').on(t.accountId, t.materialId),
]);

export const commercialPrices = tendersSchema.table('tabela_comercial', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  version: integer('versao').notNull(),
  name: text('nome').notNull(),
  start: date('inicio').notNull(),
  end: date('fim'),
  rules: jsonb('regras').$type<import('../services/commercialPricing').PriceRules>().notNull(),
  products: jsonb('produtos').$type<import('../services/commercialInput').Product[]>().notNull(),
}, t => [
  primaryKey({columns: [t.accountId, t.id, t.version]}),
  index('ix_tabela_comercial_vigencia').on(t.accountId, t.start, t.end, t.id, t.version),
]);

export const pricingRules = tendersSchema.table('regra_preco', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  version: integer('versao').notNull(),
  current: boolean('atual').notNull(),
  active: boolean('ativa').notNull(),
  name: text('nome').notNull(),
  criterion: text('criterio').$type<import('../services/pricingRules').Criterion>().notNull(),
  bands: jsonb('faixas').$type<import('../services/pricingRules').PriceBand[]>().notNull(),
}, t => [
  primaryKey({ columns: [t.accountId, t.id, t.version] }),
  uniqueIndex('regra_preco_atual').on(t.accountId, t.id).where(sql`${t.current}`),
  index('regra_preco_lista').on(t.accountId, t.active, t.name, t.id).where(sql`${t.current}`),
]);

export const pricingProducts = tendersSchema.table('regra_preco_produto', {
  accountId: integer('conta_id').notNull(),
  ruleId: uuid('regra_id').notNull(),
  version: integer('versao').notNull(),
  productId: uuid('produto_id').notNull(),
  baseCents: bigint('base_centavos', { mode: 'number' }).notNull(),
  live: boolean('vigente').notNull(),
}, t => [
  primaryKey({ columns: [t.accountId, t.ruleId, t.version, t.productId] }),
  foreignKey({ columns: [t.accountId, t.ruleId, t.version], foreignColumns: [pricingRules.accountId, pricingRules.id, pricingRules.version] }).onDelete('cascade'),
  foreignKey({ columns: [t.accountId, t.productId], foreignColumns: [commercialProducts.accountId, commercialProducts.id] }),
  uniqueIndex('regra_produto_vigente').on(t.accountId, t.productId).where(sql`${t.live}`),
]);

export const quoteSequences = tendersSchema.table('orcamento_sequencia', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  year: integer('ano').notNull(),
  last: integer('ultimo').notNull(),
}, t => [primaryKey({ columns: [t.accountId, t.year] })]);

export const commercialQuotes = tendersSchema.table('orcamento', {
  accountId: integer('conta_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  id: uuid('id').notNull(),
  year: integer('ano').notNull(),
  number: integer('numero').notNull(),
  revision: integer('revisao').notNull(),
  change: integer('alteracao').notNull(),
}, t => [
  primaryKey({ columns: [t.accountId, t.id] }),
  unique().on(t.accountId, t.year, t.number),
]);

export const quoteRevisions = tendersSchema.table('orcamento_revisao', {
  accountId: integer('conta_id').notNull(),
  id: uuid('id').notNull(),
  revision: integer('revisao').notNull(),
  customerId: uuid('cliente_id').notNull(),
  unitId: uuid('unidade_id'),
  tableId: uuid('tabela_id'),
  version: integer('versao'),
  date: date('data').notNull(),
  expires: date('vencimento').notNull(),
  title: text('titulo').notNull(),
  customerName: text('cliente').notNull(),
  total: bigint('total', {mode: 'number'}),
  status: text('situacao').$type<import('../services/commercialQuote').QuoteStatus>().notNull(),
  snapshot: jsonb('conteudo').$type<import('../services/commercialQuote').QuoteSnapshot>().notNull(),
  pdfId: uuid('pdf_id'),
  wordId: uuid('word_id'),
}, t => [
  primaryKey({ columns: [t.accountId, t.id, t.revision] }),
  foreignKey({ columns: [t.accountId, t.id], foreignColumns: [commercialQuotes.accountId, commercialQuotes.id] }).onDelete('cascade'),
  foreignKey({ columns: [t.accountId, t.customerId], foreignColumns: [customers.accountId, customers.id] }),
  foreignKey({ columns: [t.accountId, t.unitId], foreignColumns: [customers.accountId, customers.id] }),
  check('orcamento_tabela_par', sql`(${t.tableId} IS NULL) = (${t.version} IS NULL)`),
  foreignKey({ columns: [t.accountId, t.tableId, t.version], foreignColumns: [commercialPrices.accountId, commercialPrices.id, commercialPrices.version] }),
  foreignKey({ columns: [t.accountId, t.pdfId], foreignColumns: [commercialFiles.accountId, commercialFiles.id] }),
  foreignKey({ columns: [t.accountId, t.wordId], foreignColumns: [commercialFiles.accountId, commercialFiles.id] }),
  index('ix_orcamento_cliente').on(t.accountId, t.customerId, t.date),
  index('ix_orcamento_unidade').on(t.accountId, t.unitId, t.date),
  index('ix_orcamento_situacao').on(t.accountId, t.status, t.expires),
]);

export const quoteEvents = tendersSchema.table('orcamento_evento', {
  accountId: integer('conta_id').notNull(),
  id: uuid('id').notNull(),
  revision: integer('revisao').notNull(),
  change: integer('alteracao').notNull(),
  actorId: integer('usuario_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('acao').$type<import('../services/commercialQuote').QuoteStatus | 'issued'>().notNull(),
  at: timestamp('instante', {mode: 'string', withTimezone: true}).notNull().defaultNow(),
}, t => [
  primaryKey({ columns: [t.accountId, t.id, t.change] }),
  foreignKey({ columns: [t.accountId, t.id, t.revision], foreignColumns: [quoteRevisions.accountId, quoteRevisions.id, quoteRevisions.revision] }).onDelete('cascade'),
]);
