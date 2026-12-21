// Domínios do módulo de Licitações: valores do PNCP e dos campos com lista
// fechada nas tabelas do schema `licitacoes` (as CHECKs da migration 0073).

/** Modalidades de contratação do PNCP (`codigoModalidadeContratacao`). */
export const TENDER_MODALITIES = [
  { id: 1, name: 'Leilão – Eletrônico' },
  { id: 2, name: 'Diálogo Competitivo' },
  { id: 3, name: 'Concurso' },
  { id: 4, name: 'Concorrência – Eletrônica' },
  { id: 5, name: 'Concorrência – Presencial' },
  { id: 6, name: 'Pregão – Eletrônico' },
  { id: 7, name: 'Pregão – Presencial' },
  { id: 8, name: 'Dispensa de Licitação' },
  { id: 9, name: 'Inexigibilidade' },
  { id: 10, name: 'Manifestação de Interesse' },
  { id: 11, name: 'Pré-qualificação' },
  { id: 12, name: 'Credenciamento' },
  { id: 13, name: 'Leilão – Presencial' },
] as const;
export type TenderModalityId = (typeof TENDER_MODALITIES)[number]['id'];

export const TENDER_MODALITY_IDS: readonly number[] = TENDER_MODALITIES.map((modality) => modality.id);

/** Modalidades coletadas quando PNCP_MODALITIES não é informada. */
export const DEFAULT_COLLECTED_MODALITIES = [6, 8, 4, 7] as const;

/**
 * Situação da contratação no PNCP (`situacaoCompraId`). Só a 1 entra nas
 * buscas. Os nomes são os da tela (a 1 chega do PNCP como "Divulgada no PNCP").
 */
export const TENDER_SITUATIONS = [
  { id: 1, name: 'Divulgada' },
  { id: 2, name: 'Revogada' },
  { id: 3, name: 'Anulada' },
  { id: 4, name: 'Suspensa' },
] as const;

/**
 * Esfera do órgão no PNCP (`esferaId` do órgão; `esfera` dos editais e dos contratos): o `id` é o código gravado e o
 * `name`, o texto da tela. Os contratos federais do Compras.gov.br gravam `F`. Edital ou contrato sem esfera (ou com
 * outro código) só aparece sem o filtro.
 */
export const GOVERNMENT_SPHERES = [
  { id: 'F', name: 'Federal' },
  { id: 'E', name: 'Estadual' },
  { id: 'M', name: 'Municipal' },
  { id: 'D', name: 'Distrital' },
] as const;
export type GovernmentSphere = (typeof GOVERNMENT_SPHERES)[number]['id'];
export const GOVERNMENT_SPHERE_IDS: readonly string[] = GOVERNMENT_SPHERES.map((sphere) => sphere.id);

/** Códigos das situações do PNCP (`TENDER_SITUATIONS`), para validar o filtro da busca. */
export const TENDER_SITUATION_IDS: readonly number[] = TENDER_SITUATIONS.map((situation) => situation.id);

export const BRAZILIAN_STATES = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const;
export type BrazilianState = (typeof BRAZILIAN_STATES)[number];

export const TRACKING_STATUSES = ['INTERESSE', 'ANALISAR', 'PARTICIPAR', 'PARTICIPEI', 'DESCARTADO'] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

/** Status gravado no histórico quando o acompanhamento é removido da conta. */
export const TRACKING_REMOVED = 'REMOVIDO';
export type TrackingHistoryStatus = TrackingStatus | typeof TRACKING_REMOVED;

/** Filtro de acompanhamento na busca: os status e "sem acompanhamento" (SEM). */
export const TRACKING_FILTER_NONE = 'SEM';
export const TRACKING_FILTERS = [...TRACKING_STATUSES, TRACKING_FILTER_NONE] as const;
export type TrackingFilter = (typeof TRACKING_FILTERS)[number];

export const SEARCH_TERMS_MODES = ['OU', 'E'] as const;
export type SearchTermsMode = (typeof SEARCH_TERMS_MODES)[number];

/** Ordenações da busca de editais; `relevance` só com termos. */
export const NOTICE_SORTS = ['closingAsc', 'publishedDesc', 'valueDesc', 'valueAsc', 'relevance'] as const;
export type NoticeSort = (typeof NOTICE_SORTS)[number];

/** Ordenações da busca de contratos; o padrão é o vencimento mais próximo, e `relevance` só vale com termos. */
export const CONTRACT_SORTS = ['expiryAsc', 'publishedDesc', 'valueDesc', 'valueAsc', 'relevance'] as const;
export type ContractSort = (typeof CONTRACT_SORTS)[number];

/** Categorias do processo nos contratos do PNCP (`categoriaProcesso`), com os nomes do PNCP: as 11 vistas no piloto de 14/10/2026. */
export const CONTRACT_CATEGORIES = [
  { id: 1, name: 'Cessão' },
  { id: 2, name: 'Compras' },
  { id: 3, name: 'Informática (TIC)' },
  { id: 4, name: 'Internacional' },
  { id: 5, name: 'Locação Imóveis' },
  { id: 6, name: 'Mão de Obra' },
  { id: 7, name: 'Obras' },
  { id: 8, name: 'Serviços' },
  { id: 9, name: 'Serviços de Engenharia' },
  { id: 10, name: 'Serviços de Saúde' },
  { id: 11, name: 'Alienação de bens móveis/imóveis' },
] as const;
export const CONTRACT_CATEGORY_IDS: readonly number[] = CONTRACT_CATEGORIES.map((category) => category.id);

/**
 * Setores e cargos que o titular escolhe para o colaborador (item 1A): listas padrão do módulo, sem edição pela
 * conta. O `id` é o código gravado em `conta_membros` (migration 0002); o `name` é o texto da tela. Mesmos nomes
 * com que as contas de Finanças começam. Cargos são de nível, sem área no nome: junto do setor formam o cargo
 * completo ("Gerente · Financeiro").
 */
export const MEMBER_SECTORS = [
  { id: 'administrativo', name: 'Administrativo' },
  { id: 'financeiro', name: 'Financeiro' },
  { id: 'comercial', name: 'Comercial' },
  { id: 'marketing', name: 'Marketing' },
  { id: 'recursos-humanos', name: 'Recursos Humanos' },
  { id: 'operacional', name: 'Operacional' },
  { id: 'atendimento', name: 'Atendimento' },
  { id: 'ti', name: 'TI' },
] as const;
export const MEMBER_SECTOR_IDS: readonly string[] = MEMBER_SECTORS.map((sector) => sector.id);

export const MEMBER_JOB_TITLES = [
  { id: 'diretor', name: 'Diretor' },
  { id: 'gerente', name: 'Gerente' },
  { id: 'coordenador', name: 'Coordenador' },
  { id: 'supervisor', name: 'Supervisor' },
  { id: 'analista', name: 'Analista' },
  { id: 'assistente', name: 'Assistente' },
  { id: 'auxiliar', name: 'Auxiliar' },
  { id: 'estagiario', name: 'Estagiário' },
  { id: 'vendedor', name: 'Vendedor' },
  { id: 'atendente', name: 'Atendente' },
] as const;
export const MEMBER_JOB_TITLE_IDS: readonly string[] = MEMBER_JOB_TITLES.map((title) => title.id);

/**
 * Porte da empresa (item 1C): o `id` é o código gravado em `contas.porte` e o `name`, o texto da tela. Campo separado
 * do tipo jurídico. MEI vem da opção da Receita; ME, EPP e Demais, do código de porte dela.
 */
export const COMPANY_SIZES = [
  { id: 'MEI', name: 'MEI — Microempreendedor Individual' },
  { id: 'ME', name: 'ME — Microempresa' },
  { id: 'EPP', name: 'EPP — Empresa de Pequeno Porte' },
  { id: 'DEMAIS', name: 'Demais empresas' },
] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number]['id'];
export const COMPANY_SIZE_IDS: readonly string[] = COMPANY_SIZES.map((size) => size.id);

/**
 * Tipo jurídico da empresa (item 1C), gravado em `contas.tipo_juridico`. A consulta do CNPJ só sabe distinguir LTDA,
 * EIRELI e SA (a Receita não tem código próprio para SLU, que ela informa como limitada): SLU é ajuste manual.
 */
export const LEGAL_TYPES = [
  { id: 'LTDA', name: 'LTDA — Sociedade Limitada' },
  { id: 'SLU', name: 'SLU — Sociedade Limitada Unipessoal' },
  { id: 'EIRELI', name: 'EIRELI — Empresa Individual de Responsabilidade Limitada' },
  { id: 'SA', name: 'SA — Sociedade Anônima' },
  { id: 'OUTROS', name: 'Outros' },
] as const;
export type LegalType = (typeof LEGAL_TYPES)[number]['id'];
export const LEGAL_TYPE_IDS: readonly string[] = LEGAL_TYPES.map((type) => type.id);

/** Situação cadastral do CNPJ na Receita, gravada em `contas.situacao_cadastral`. */
export const REGISTRATION_STATUSES = ['ATIVA', 'SUSPENSA', 'INAPTA', 'BAIXADA', 'NULA'] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

/** Papel da pessoa no módulo, dentro da conta da requisição. */
export const TENDER_ROLES = ['TITULAR', 'COLABORADOR'] as const;
export type TenderRole = (typeof TENDER_ROLES)[number];

/** Como a conta tem o módulo: cortesia (admin, sem cobrança) ou assinatura (migration 0080). */
export const TENDER_ACCESS_TYPES = ['cortesia', 'assinatura'] as const;
export type TenderAccessType = (typeof TENDER_ACCESS_TYPES)[number];

// Histórico de cobrança da assinatura (item 1B), gravado em `cobranca_historico`. Os códigos ficam validados aqui,
// sem CHECK no banco.
export const BILLING_EVENT_TYPES = ['PAGAMENTO', 'ASSINATURA', 'CANCELAMENTO'] as const;
export type BillingEventType = (typeof BILLING_EVENT_TYPES)[number];

/** APROVADO e RECUSADO valem para PAGAMENTO; ATIVADA, para ASSINATURA; CANCELADA, para CANCELAMENTO. */
export const BILLING_EVENT_STATUSES = ['APROVADO', 'RECUSADO', 'ATIVADA', 'CANCELADA'] as const;
export type BillingEventStatus = (typeof BILLING_EVENT_STATUSES)[number];

/** Como o pagamento foi feito; RECORRENTE é a cobrança mensal da assinatura no cartão. */
export const BILLING_METHODS = ['PIX', 'CARTAO', 'RECORRENTE'] as const;
export type BillingMethod = (typeof BILLING_METHODS)[number];

/** Quem encerrou a assinatura recorrente. */
export const BILLING_CANCEL_ORIGINS = ['TITULAR', 'MERCADO_PAGO', 'COBRANCA_RECUSADA'] as const;
export type BillingCancelOrigin = (typeof BILLING_CANCEL_ORIGINS)[number];

/**
 * Cofre de documentos (item 5): de quem é o documento. A empresa é a própria conta; a pessoa é uma das cadastradas em
 * `pessoa` (sócio, representante, procurador...).
 */
export const DOCUMENT_OWNERS = ['EMPRESA', 'PESSOA'] as const;
export type DocumentOwner = (typeof DOCUMENT_OWNERS)[number];

/** Um tipo de documento do catálogo. O `id` é o código gravado em `documento.tipo` e o `name`, o texto da tela. */
export interface DocumentTypeDefinition {
  id: string;
  name: string;
  owner: DocumentOwner;
  category: string | null;
  legacy?: boolean;
  holderOnly?: boolean;
  procuratorOnly?: boolean;
  /** Certidões e registros que vencem: sem a data de validade o documento não tem situação, então ela é obrigatória. */
  validityRequired: boolean;
  /** Dias de validade a partir da emissão, só para a tela sugerir a data (o prazo real varia e vale o do documento). */
  defaultValidityDays: number | null;
  /** A descrição é obrigatória: o tipo é genérico ("Outro documento"), e ela diz do que se trata. */
  descriptionRequired: boolean;
  /**
   * Um documento novo do mesmo tipo (e da mesma pessoa) substitui o anterior, que vai para o histórico: certidões, cartão do
   * CNPJ, contrato social, documento de identificação. Nos outros tipos vários convivem (atestados, balanços, procurações,
   * "outro"), cada um por si.
   */
  latestOnly: boolean;
  /** O site oficial para emitir o documento, quando há um único para o país todo; senão nulo (estadual, municipal...). */
  issuerUrl: string | null;
}

/**
 * Catálogo de tipos do cofre, na ordem da tela. Fica no código (como as outras listas do módulo): a API valida o código e a
 * lista cresce sem migration. Os prazos são só sugestões de preenchimento.
 */
export const DOCUMENT_CATEGORIES = {
  company: 'Cadastros, licenças e certidões',
  corporate: 'Dados societários',
  financial: 'Habilitação econômico-financeira',
  technical: 'Contratos e habilitação técnica',
  proposal: 'Proposta de Preço',
  declarations: 'Declarações',
} as const;

function documentType<Id extends string>(
  id: Id, name: string, category: string | null,
  options: Partial<Omit<DocumentTypeDefinition, 'id' | 'name' | 'category'>> = {},
): DocumentTypeDefinition & { id: Id } {
  return {
    id, name, category, owner: 'EMPRESA', validityRequired: false, defaultValidityDays: null,
    descriptionRequired: false, latestOnly: false, issuerUrl: null, ...options,
  };
}

export const DOCUMENT_TYPES = [
  documentType('DECLARACAO', 'Declaração', DOCUMENT_CATEGORIES.declarations,
    { legacy: true, descriptionRequired: true }),
  documentType('CONTRATO_SOCIAL', 'Contrato social ou estatuto, com alterações', DOCUMENT_CATEGORIES.corporate,
    { legacy: true, latestOnly: true }),
  documentType('BALANCO_PATRIMONIAL', 'Balanço patrimonial e demonstrações contábeis', DOCUMENT_CATEGORIES.financial,
    { legacy: true }),
  documentType('CARTAO_CNPJ', 'Cartão CNPJ', DOCUMENT_CATEGORIES.company,
    { latestOnly: true, issuerUrl: 'https://solucoes.receita.fazenda.gov.br/servicos/cnpjreva/cnpjreva_solicitacao.asp' }),
  documentType('INSCRICAO_ESTADUAL', 'Inscrição Estadual', DOCUMENT_CATEGORIES.company),
  documentType('INSCRICAO_MUNICIPAL', 'Inscrição Municipal', DOCUMENT_CATEGORIES.company),
  documentType('CADASTRO_CONTRIBUINTE', 'Comprovante de Cadastro de Contribuinte', DOCUMENT_CATEGORIES.company, { legacy: true }),
  documentType('ALVARA_FUNCIONAMENTO', 'Alvará de Funcionamento ou Autorização para Exercício da Atividade', DOCUMENT_CATEGORIES.company),
  documentType('CERTIFICADO_INPI', 'Certificado de Registro de Programa de Computador no INPI', DOCUMENT_CATEGORIES.company),
  documentType('CONTRATO_SOCIAL_INDIVIDUAL', 'Contrato Social', DOCUMENT_CATEGORIES.corporate),
  documentType('ALTERACAO_CONTRATUAL', 'Alteração Contratual', DOCUMENT_CATEGORIES.corporate),
  documentType('CONTRATO_SOCIAL_CONSOLIDADO', 'Contrato Social Consolidado', DOCUMENT_CATEGORIES.corporate),
  documentType('CERTIDAO_SIMPLIFICADA', 'Certidão Simplificada da Junta Comercial', DOCUMENT_CATEGORIES.company),
  documentType('CERTIDAO_ESPECIFICA', 'Certidão Específica da Junta Comercial', DOCUMENT_CATEGORIES.company),
  documentType('IDENTIFICACAO_SOCIO', 'Documento de Identificação do Sócio', DOCUMENT_CATEGORIES.corporate,
    { holderOnly: true }),
  documentType('CPF_SOCIO', 'CPF do Sócio', DOCUMENT_CATEGORIES.corporate,
    { holderOnly: true }),
  documentType('IDENTIFICACAO_ADMINISTRADOR', 'Documento de Identificação do Administrador', DOCUMENT_CATEGORIES.corporate,
    { holderOnly: true }),
  documentType('CERTIDAO_FEDERAL', 'Certidão de Regularidade Fiscal Federal', DOCUMENT_CATEGORIES.company,
    { validityRequired: true, defaultValidityDays: 180, latestOnly: true, issuerUrl: 'https://www.gov.br/pt-br/servicos/emitir-certidao-de-regularidade-fiscal' }),
  documentType('CERTIDAO_ESTADUAL', 'Certidão de Regularidade Fiscal Estadual', DOCUMENT_CATEGORIES.company,
    { validityRequired: true, defaultValidityDays: 90, latestOnly: true }),
  documentType('CERTIDAO_MUNICIPAL', 'Certidão de Regularidade Fiscal Municipal', DOCUMENT_CATEGORIES.company,
    { validityRequired: true, defaultValidityDays: 90, latestOnly: true }),
  documentType('CERTIDAO_FGTS', 'Certificado de Regularidade do FGTS', DOCUMENT_CATEGORIES.company,
    { validityRequired: true, defaultValidityDays: 30, latestOnly: true, issuerUrl: 'https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf' }),
  documentType('CERTIDAO_TRABALHISTA', 'Certidão Negativa de Débitos Trabalhistas', DOCUMENT_CATEGORIES.company,
    { validityRequired: true, defaultValidityDays: 180, latestOnly: true, issuerUrl: 'https://cndt-certidao.tst.jus.br/' }),
  documentType('CERTIDAO_CORRECIONAL_CGU', 'Certidão Negativa Correcional da CGU', DOCUMENT_CATEGORIES.company),
  documentType('CERTIDAO_FALENCIA', 'Certidão Negativa de Falência', DOCUMENT_CATEGORIES.financial,
    { validityRequired: true, defaultValidityDays: 90, latestOnly: true }),
  documentType('BALANCO_PATRIMONIAL_AVULSO', 'Balanço Patrimonial', DOCUMENT_CATEGORIES.financial),
  documentType('DRE', 'Demonstração do Resultado do Exercício', DOCUMENT_CATEGORIES.financial),
  documentType('DEMONSTRACAO_CONTABIL', 'Demais Demonstrações Contábeis', DOCUMENT_CATEGORIES.financial),
  documentType('ECD', 'Escrituração Contábil Digital', DOCUMENT_CATEGORIES.financial),
  documentType('RECIBO_ECD', 'Recibo de Entrega da ECD', DOCUMENT_CATEGORIES.financial),
  documentType('TERMOS_ECD', 'Termos de Abertura e Encerramento da ECD', DOCUMENT_CATEGORIES.financial),
  documentType('COEFICIENTES_ANALISE', 'Demonstrativo de Coeficientes e Índices Econômico-Financeiros', DOCUMENT_CATEGORIES.financial),
  documentType('REGISTRO_CONSELHO', 'Registro no conselho profissional (CREA, CAU, CRA...)', DOCUMENT_CATEGORIES.technical,
    { legacy: true, validityRequired: true, defaultValidityDays: 365, latestOnly: true }),
  documentType('ATESTADO_CAPACIDADE', 'Atestado de Capacidade Técnica', DOCUMENT_CATEGORIES.technical),
  documentType('CONTRATO_ATESTADO', 'Contrato da Própria Empresa', DOCUMENT_CATEGORIES.technical),
  documentType('OUTRO_EMPRESA', 'Outro documento da empresa', null,
    { descriptionRequired: true }),
  documentType('DOCUMENTO_IDENTIDADE', 'Documento Pessoal', null,
    { owner: 'PESSOA', latestOnly: true }),
  documentType('CPF_PESSOA', 'CPF', null, { owner: 'PESSOA', latestOnly: true, legacy: true }),
  documentType('PROCURACAO', 'Procuração', null,
    { owner: 'PESSOA' }),
  documentType('CPF_PROCURADOR', 'CPF do Procurador', null,
    { owner: 'PESSOA', procuratorOnly: true, latestOnly: true, legacy: true }),
  documentType('REGISTRO_PROFISSIONAL', 'Registro profissional do responsável técnico', null,
    { owner: 'PESSOA', latestOnly: true, legacy: true }),
  documentType('OUTRO_PESSOA', 'Outro documento da pessoa', null,
    { owner: 'PESSOA', descriptionRequired: true, legacy: true }),
  documentType('PROPOSTA_COMERCIAL','Proposta comercial',DOCUMENT_CATEGORIES.proposal),
  documentType('DECLARACAO_ME_EPP','Declaração de ME/EPP',DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_UNIFICADA','Declaração unificada',DOCUMENT_CATEGORIES.declarations),
  documentType('CREDENCIAMENTO','Credenciamento',DOCUMENT_CATEGORIES.corporate),
  documentType('RESPONSAVEL_TECNICO','Indicação de responsável técnico',DOCUMENT_CATEGORIES.technical),
  documentType('DECLARACAO_CONJUNTA', 'Declaração Conjunta', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_ISENCAO', 'Declaração de Isenção Tributária', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_INDICES', 'Declaração de Atendimento aos Índices Econômico-Financeiros', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_TECNICA_POC', 'Declaração de Atendimento às Especificações Técnicas e Submissão à Prova de Conceito', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_HABILITACAO', 'Declaração de Cumprimento dos Requisitos de Habilitação', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_MENORES', 'Declaração de Não Emprego de Menores', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_PREPOSTO', 'Declaração de Indicação do Preposto ou Responsável Técnico', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_RESERVA_CARGOS', 'Declaração de Cumprimento da Reserva de Cargos para Pessoas com Deficiência e Reabilitados da Previdência Social', DOCUMENT_CATEGORIES.declarations),
  documentType('DECLARACAO_CUSTOS_TRABALHISTAS', 'Declaração de Inclusão dos Custos Trabalhistas na Proposta', DOCUMENT_CATEGORIES.declarations),
  documentType('FICHA_CADASTRAL_FORNECEDOR', 'Ficha Cadastral do Fornecedor', DOCUMENT_CATEGORIES.proposal),
] as const;

export type DocumentTypeId = (typeof DOCUMENT_TYPES)[number]['id'];
export type DocumentCatalogEntry = (typeof DOCUMENT_TYPES)[number];

export function isDeclarationType(type: string): boolean {
  return type === 'DECLARACAO' || type.startsWith('DECLARACAO_');
}

export const documentGroups = ['proposta', 'habilitacao', 'declaracoes'] as const;
export type DocumentGroup = typeof documentGroups[number];

export function documentGroup(type?: string | null): DocumentGroup {
  const entry = type ? findDocumentType(type) : undefined;
  if (entry?.category === DOCUMENT_CATEGORIES.proposal) return 'proposta';
  if (entry && isDeclarationType(entry.id)) return 'declaracoes';
  return 'habilitacao';
}

export const DEFAULT_DOCUMENT_REVIEW_DAYS = 60;

export function isAccountingDocument(type: { category?: string | null; id: string }): boolean {
  return type.category === DOCUMENT_CATEGORIES.financial && type.id !== 'CERTIDAO_FALENCIA';
}

export const CONSTITUTION_DOCUMENT_TYPES: readonly string[] = [
  'CONTRATO_SOCIAL', 'CONTRATO_SOCIAL_INDIVIDUAL', 'ALTERACAO_CONTRATUAL', 'CONTRATO_SOCIAL_CONSOLIDADO',
];

/** O tipo do catálogo pelo código; código fora do catálogo, undefined. */
export function findDocumentType(id: string): DocumentCatalogEntry | undefined {
  return DOCUMENT_TYPES.find((type) => type.id === id);
}

export function isPrivateDocumentType(id: string): boolean {
  const type = findDocumentType(id);
  return type?.owner === 'PESSOA' || type?.holderOnly === true;
}

/** Papéis da pessoa na empresa (item 5), gravados em `pessoa.papeis`: a pessoa pode ter mais de um. */
export const PERSON_ROLES = [
  { id: 'SOCIO', name: 'Sócio' },
  { id: 'SOCIO_ADMINISTRADOR', name: 'Sócio-administrador' },
  { id: 'REPRESENTANTE_LEGAL', name: 'Representante legal' },
  { id: 'PROCURADOR', name: 'Procurador' },
  { id: 'RESPONSAVEL_TECNICO', name: 'Responsável técnico' },
  { id: 'PREPOSTO', name: 'Preposto' },
  { id: 'EQUIPE', name: 'Equipe' },
] as const;
export type PersonRole = (typeof PERSON_ROLES)[number]['id'];
export const PERSON_ROLE_IDS: readonly string[] = PERSON_ROLES.map((role) => role.id);
export const COMPANY_PARTNER_ROLES = ['SOCIO', 'SOCIO_ADMINISTRADOR'] as const;
export type CompanyPartnerRole = (typeof COMPANY_PARTNER_ROLES)[number];

export interface PartnerSuggestion {
  name: string;
  role: CompanyPartnerRole;
  /** Seis dígitos centrais para conferência. Nunca os dígitos ocultos pela fonte. */
  cpfMiddle: string | null;
}

export interface CompanyRegistry {
  partners: PartnerSuggestion[];
  capital: number | null;
  simples: boolean | null;
  mei: boolean | null;
}

export interface PartnerImportItem {
  details?: Partial<Record<'rg' | 'rgIssuer' | 'rgState' | 'nationality' | 'maritalStatus' | 'occupation'
    | 'zipCode' | 'street' | 'number' | 'complement' | 'district' | 'city' | 'state', string | null>>;
  name: string;
  role: CompanyPartnerRole;
  cpf: string;
}

export function partnerNameKey(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

export function isCompanyPartnerRole(role: unknown): role is CompanyPartnerRole {
  return COMPANY_PARTNER_ROLES.some((partnerRole) => partnerRole === role);
}

/** Situação do documento no dia: calculada da validade, nunca gravada (services/documentStatus.ts). */
export const DOCUMENT_STATUSES = ['VALID', 'EXPIRING', 'EXPIRED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/**
 * Cadastros federais de sanções consultados no item 6 (migration 0007): CEIS (empresas inidôneas e suspensas), CNEP (empresas
 * punidas) e CEPIM (entidades privadas sem fins lucrativos impedidas). Os nomes por extenso são texto de tela, do app.
 */
export const SANCTION_BASES = ['CEIS', 'CNEP', 'CEPIM'] as const;
export type SanctionBase = (typeof SANCTION_BASES)[number];

/** Quem se consulta: a empresa (pelo CNPJ) ou uma pessoa do cofre (pelo CPF). O CEPIM só aceita CNPJ: pessoa não o consulta. */
export const SANCTION_SUBJECT_BASES: Readonly<Record<'COMPANY' | 'PERSON', readonly SanctionBase[]>> = {
  COMPANY: ['CEIS', 'CNEP', 'CEPIM'],
  PERSON: ['CEIS', 'CNEP'],
};

/** Situação de uma base no dia: calculada dos registros e da data de referência (services/sanctionStatus.ts), nunca gravada. */
export const SANCTION_STATUSES = ['NAO_CONSULTADO', 'SEM_REGISTRO', 'EM_VIGOR', 'ENCERRADA'] as const;
export type SanctionStatus = (typeof SANCTION_STATUSES)[number];

/**
 * Um registro de sanção já reduzido ao que a tela usa (guardado em `consulta_sancao.registros`). Nada de quem foi sancionado
 * (nome, CPF ou CNPJ) é guardado: o assunto da consulta já é conhecido, e o resto da resposta é descartado na leitura.
 */
export interface SanctionRecord {
  /** O identificador do registro na fonte, só para não repetir um registro que vem em duas páginas; pode faltar. */
  id: string | null;
  /** O tipo da sanção (CEIS e CNEP) ou o motivo do impedimento (CEPIM). */
  category: string | null;
  /** O órgão que sancionou (CEIS e CNEP) ou o órgão superior (CEPIM). */
  organ: string | null;
  /** AAAA-MM-DD; nulo quando a fonte não informou ou a data não se lê. */
  startDate: string | null;
  /** AAAA-MM-DD; nulo: sem data final (ou que não se lê), e o registro vale como em vigor. */
  endDate: string | null;
  legalBasis: string | null;
  process: string | null;
  note: string | null;
}

/**
 * Avisos do módulo; os de contratos são da migration 0086, o de contrato novo de concorrente, da 0005 e os de vencimento de
 * documento, da 0006 (CHECK de `notificacao.tipo`).
 */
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

/** Execuções do coletor; as de contratos são da migration 0085, as de vencedores, da 0087c e as de federais, da 0087d. */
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

/**
 * Tipos de contrato do PNCP (`tipoContrato.id`, lista /v1/tipos-contratos de
 * 18/10/2026), com nomes curtos para a tela. Convênio, TED, ACT e termo de
 * compromisso estão inativos no PNCP, mas aparecem em registros antigos.
 */
export const CONTRACT_TYPES = [
  { id: 1, name: 'Contrato' },
  { id: 2, name: 'Comodato' },
  { id: 3, name: 'Arrendamento' },
  { id: 4, name: 'Concessão' },
  { id: 5, name: 'Termo de adesão' },
  { id: 6, name: 'Convênio' },
  { id: 7, name: 'Empenho' },
  { id: 8, name: 'Outros' },
  { id: 9, name: 'Termo de execução descentralizada' },
  { id: 10, name: 'Acordo de cooperação técnica' },
  { id: 11, name: 'Termo de compromisso' },
  { id: 12, name: 'Carta contrato' },
] as const;
export const COMMITMENT_CONTRACT_TYPE = 7;

export const NOTIFICATION_CATEGORIES = ['notices', 'competitors', 'deadlines', 'documents'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export const CONTRACT_TYPE_IDS: readonly number[] = CONTRACT_TYPES.map((type) => type.id);

/** Tipo de pessoa do fornecedor no PNCP: jurídica, física ou estrangeira. */
export const SUPPLIER_PERSON_TYPES = ['PJ', 'PF', 'PE'] as const;
export type SupplierPersonType = (typeof SUPPLIER_PERSON_TYPES)[number];

export const COLLECTION_RUN_STATUSES = ['EXECUTANDO', 'SUCESSO', 'PARCIAL', 'FALHA'] as const;
export type CollectionRunStatus = (typeof COLLECTION_RUN_STATUSES)[number];

/**
 * Tipos de tarefa da fila única da coleta (licitacoes.coleta_tarefa.tipo), plano .plans/coleta-estruturada-licitacoes.md.
 * PNCP_DIARIA: a rotina diária do PNCP, parte de editais. PNCP_CONTRATOS: a parte de contratos (contratos, federais e
 * vencedores), à parte desde a migration 0033. DIARIO_COLETA: baixar diários oficiais para o R2. DIARIO_PUBLICACAO: levar o
 * que está no R2 para o sistema. FONTE_MUNICIPAL: dados abertos de tribunais de contas e portais municipais.
 */
export const COLLECTION_JOB_KINDS = ['PNCP_DIARIA', 'PNCP_CONTRATOS', 'DIARIO_COLETA', 'DIARIO_PUBLICACAO', 'FONTE_MUNICIPAL'] as const;
export type CollectionJobKind = (typeof COLLECTION_JOB_KINDS)[number];

/** PENDENTE espera a vez; AGUARDANDO espera a próxima tentativa depois de uma falha; PAUSADA só volta por decisão humana. */
export const COLLECTION_JOB_STATES = ['PENDENTE', 'EXECUTANDO', 'AGUARDANDO', 'CONCLUIDA', 'FALHOU', 'PAUSADA'] as const;
export type CollectionJobState = (typeof COLLECTION_JOB_STATES)[number];

/** Situação de um município numa fonte, no mapa de cobertura (licitacoes.coleta_cobertura.situacao). */
export const COVERAGE_STATUSES = ['EM_DIA', 'ATRASADA', 'PENDENTE', 'SEM_FONTE', 'BLOQUEADA'] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export const DETAIL_CACHE_TYPES = ['ITENS', 'ARQUIVOS'] as const;
export type DetailCacheType = (typeof DETAIL_CACHE_TYPES)[number];
