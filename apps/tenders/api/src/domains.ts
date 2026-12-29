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
 * Setores e cargos que o titular escolhe para o dependente (item 1A): listas padrão do módulo, sem edição pela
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

/** Papel da pessoa no módulo, dentro da conta da requisição: o titular da conta ou um dependente dela. */
export const TENDER_ROLES = ['TITULAR', 'DEPENDENTE'] as const;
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
 * Página em que o tipo aparece: as três abas de Documentos ou o Comercial (orçamento). Os tipos são cadastrados por conta
 * (`tipo_documento`, migration 0031); a página decide a aba, a assinatura (só declarações) e onde o modelo pode ser usado.
 */
export const DOCUMENT_PAGES = ['proposta', 'habilitacao', 'declaracoes', 'orcamento'] as const;
export type DocumentPage = (typeof DOCUMENT_PAGES)[number];
export const DOCUMENT_PAGE_NAMES: Readonly<Record<DocumentPage, string>> = {
  proposta: 'Proposta de preço',
  habilitacao: 'Documentos de habilitação',
  declaracoes: 'Declarações',
  orcamento: 'Orçamento',
};

/**
 * Grupo do tipo (migration 0035), só na página de habilitação; nas outras páginas é sempre EMPRESA. O grupo organiza a lista
 * e, por exceção pedida pela task F, decide duas coisas: Pessoais é documento de uma pessoa (pede de quem é e só quem vê
 * documentos pessoais o recebe) e Contábeis pede o exercício. Em Documentos, os Pessoais aparecem junto com Empresa.
 */
export const DOCUMENT_GROUPS = ['EMPRESA', 'CERTIDOES', 'CONTABEIS', 'PESSOAIS'] as const;
export type DocumentTypeGroup = (typeof DOCUMENT_GROUPS)[number];
export const DOCUMENT_GROUP_NAMES: Readonly<Record<DocumentTypeGroup, string>> = {
  EMPRESA: 'Empresa',
  CERTIDOES: 'Certidões e regularidade',
  CONTABEIS: 'Contábeis',
  PESSOAIS: 'Empresa (de uma pessoa)',
};

/** Um tipo de documento da conta. O `id` é o código gravado em `documento.tipo` e o `name`, o texto da tela. */
export interface DocumentTypeDefinition {
  id: string;
  name: string;
  page: DocumentPage;
  group: DocumentTypeGroup;
  /** Tipo padrão do sistema: igual em toda conta, sem edição nem arquivamento. */
  system: boolean;
  /** Arquivado: continua nos documentos já gravados, mas não é oferecido para novos. */
  archived: boolean;
}

/** Código de tipo aceito em `documento.tipo` e nos modelos. */
export const DOCUMENT_TYPE_CODE = /^[A-Z0-9_]{1,30}$/;

/**
 * Tipos padrão do sistema, na ordem em que as telas os mostram; a API os grava em cada conta (`listDocumentTypes`). Vínculo
 * com a empresa e Certificação saíram da lista: a 0039 os deixou como tipos comuns arquivados, e os arquivos antigos abrem.
 */
export const SYSTEM_DOCUMENT_TYPES: readonly DocumentTypeDefinition[] = ([
  ['CONTRATO_SOCIAL', 'Contrato social ou ato constitutivo', 'habilitacao', 'EMPRESA'],
  ['ALTERACAO_CONTRATUAL', 'Alteração contratual', 'habilitacao', 'EMPRESA'],
  ['DOCUMENTO_PESSOAL', 'Documento de identidade do sócio ou representante (RG ou CNH)', 'habilitacao', 'PESSOAIS'],
  ['PROCURACAO', 'Procuração do representante legal', 'habilitacao', 'PESSOAIS'],
  ['INSCRICAO_ESTADUAL_MUNICIPAL', 'Comprovante de inscrição estadual ou municipal', 'habilitacao', 'EMPRESA'],
  ['ATESTADO_CAPACIDADE', 'Atestado de capacidade técnica', 'habilitacao', 'EMPRESA'],
  ['CONTRATO_ATESTADO', 'Contrato ou nota fiscal que comprova o atestado', 'habilitacao', 'EMPRESA'],
  ['REGISTRO_INPI', 'Certificado de registro no INPI (marca ou patente)', 'habilitacao', 'EMPRESA'],
  ['CARTAO_CNPJ', 'Comprovante de inscrição no CNPJ (Cartão CNPJ)', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_FEDERAL', 'Certidão de débitos federais e dívida ativa da União (inclui INSS)', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_ESTADUAL', 'Certidão de regularidade com a Fazenda Estadual', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_MUNICIPAL', 'Certidão de regularidade com a Fazenda Municipal', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_FGTS', 'Certificado de regularidade do FGTS (CRF)', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_TRABALHISTA', 'Certidão negativa de débitos trabalhistas (CNDT)', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_FALENCIA', 'Certidão negativa de falência e recuperação judicial', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_CORRECIONAL', 'Certidão negativa correcional (CGU)', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_SIMPLIFICADA', 'Certidão simplificada da Junta Comercial', 'habilitacao', 'CERTIDOES'],
  ['CERTIDAO_ESPECIFICA', 'Certidão específica da Junta Comercial', 'habilitacao', 'CERTIDOES'],
  ['SICAF', 'Comprovante de cadastro no SICAF', 'habilitacao', 'CERTIDOES'],
  ['ALVARA_FUNCIONAMENTO', 'Alvará de localização e funcionamento', 'habilitacao', 'CERTIDOES'],
  ['BALANCO', 'Balanço patrimonial', 'habilitacao', 'CONTABEIS'],
  ['DRE', 'Demonstração do resultado do exercício (DRE)', 'habilitacao', 'CONTABEIS'],
  ['TERMOS_ABERTURA_ENCERRAMENTO', 'Termos de abertura e encerramento', 'habilitacao', 'CONTABEIS'],
  ['RECIBO_ECD', 'Recibo de entrega da escrituração contábil (SPED/ECD)', 'habilitacao', 'CONTABEIS'],
  ['INDICES_ECONOMICOS', 'Demonstrativo de índices econômicos', 'habilitacao', 'CONTABEIS'],
  ['DECLARACAO_CONJUNTA', 'Declaração conjunta', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_ME_EPP', 'Declaração de enquadramento como ME ou EPP', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_MENOR', 'Declaração de que não emprega menor', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_FATO_IMPEDITIVO', 'Declaração de inexistência de fato impeditivo', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_HABILITACAO', 'Declaração de cumprimento dos requisitos de habilitação', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_RESERVA_CARGOS', 'Declaração de reserva de cargos para pessoa com deficiência e reabilitado', 'declaracoes', 'EMPRESA'],
  ['DECLARACAO_INDEPENDENTE', 'Declaração de elaboração independente de proposta', 'declaracoes', 'EMPRESA'],
  ['CREDENCIAMENTO', 'Carta de credenciamento', 'declaracoes', 'EMPRESA'],
] as const).map(([id, name, page, group]): DocumentTypeDefinition => ({ id, name, page, group, system: true, archived: false }));

/** Os exemplos editáveis com que cada conta começa, nas páginas sem tipo padrão. */
export const DEFAULT_DOCUMENT_TYPES: readonly DocumentTypeDefinition[] = [
  { id: 'PROPOSTA_COMERCIAL', name: 'Proposta comercial', page: 'proposta', group: 'EMPRESA', system: false, archived: false },
  { id: 'ORCAMENTO', name: 'Orçamento', page: 'orcamento', group: 'EMPRESA', system: false, archived: false },
];

/** As três abas de Documentos. O orçamento fica no Comercial. */
export const documentGroups = ['proposta', 'habilitacao', 'declaracoes'] as const;
export type DocumentGroup = (typeof documentGroups)[number];

/**
 * O que se baixa de uma vez dos documentos de um edital. Empresa, Certidões e Contábeis são partes da habilitação; a proposta
 * não entra em nenhum, para o preço não ir junto.
 */
export const DOWNLOAD_SUBJECTS = ['tudo', 'habilitacao', 'declaracoes', 'empresa', 'certidoes', 'contabeis'] as const;
export type DownloadSubject = (typeof DOWNLOAD_SUBJECTS)[number];
export const DOWNLOAD_SUBJECT_NAMES: Readonly<Record<DownloadSubject, string>> = {
  tudo: 'Tudo',
  habilitacao: 'Habilitação',
  declaracoes: 'Declarações',
  empresa: 'Empresa',
  certidoes: 'Certidões e regularidade',
  contabeis: 'Contábeis',
};
const SUBJECT_OF_GROUP: Readonly<Record<DocumentTypeGroup, DownloadSubject>> = {
  EMPRESA: 'empresa',
  PESSOAIS: 'empresa',
  CERTIDOES: 'certidoes',
  CONTABEIS: 'contabeis',
};

/** Se a exigência dessa aba, com esse tipo de documento, faz parte do assunto. */
export function inDownloadSubject(
  subject: DownloadSubject, page: DocumentGroup, type: Pick<DocumentTypeDefinition, 'group'> | undefined,
): boolean {
  if (page === 'proposta') return false;
  return subject === 'tudo' || subject === page || (page === 'habilitacao' && subject === SUBJECT_OF_GROUP[type?.group ?? 'EMPRESA']);
}

/** O tipo da lista da conta pelo código; código fora da lista, undefined. */
export function findDocumentType<T extends Pick<DocumentTypeDefinition, 'id'>>(
  types: readonly T[] | undefined, id: string | null | undefined,
): T | undefined {
  return id ? types?.find((type) => type.id === id) : undefined;
}

/** A aba do tipo. Tipo desconhecido fica em Habilitação para conferência; orçamento não tem aba (nulo). */
export function documentGroup(type: Pick<DocumentTypeDefinition, 'page'> | undefined): DocumentGroup | null {
  if (!type) return 'habilitacao';
  return type.page === 'orcamento' ? null : type.page;
}

/** Só as declarações registram assinatura. */
export function isDeclaration(type: Pick<DocumentTypeDefinition, 'page'> | undefined): boolean {
  return type?.page === 'declaracoes';
}

/** A declaração que reúne várias: serve para qualquer exigência de declaração do edital. */
export const JOINT_DECLARATION_TYPE = 'DECLARACAO_CONJUNTA';

/** Nos tipos com vencimento obrigatório, sem ele a tela sugere (e o editor grava) a emissão mais estes dias. */
export const DEFAULT_DOCUMENT_VALIDITY_DAYS = 60;

/** Grupo Contábeis (balanços e demonstrações): o documento pertence a um exercício. */
export function isAccountingDocument(type: Pick<DocumentTypeDefinition, 'group'> | undefined): boolean {
  return type?.group === 'CONTABEIS';
}

/** Grupo Pessoais (identidade, procuração): o documento é de uma pessoa e só quem vê documentos pessoais o recebe. */
export function isPersonalDocument(type: Pick<DocumentTypeDefinition, 'group'> | undefined): boolean {
  return type?.group === 'PESSOAIS';
}

/**
 * O vencimento do tipo: `required` pede e sugere a emissão + 60 dias; `optional` aceita em branco, sem sugestão; `none` não
 * tem (o contrato social vale até mudar e os contábeis se controlam pelo exercício).
 */
export type DocumentExpiryRule = 'required' | 'optional' | 'none';
/** Tipos padrão que vencem só em alguns casos. */
const OPTIONAL_EXPIRY_TYPES: readonly string[] = ['ALVARA_FUNCIONAMENTO', 'REGISTRO_INPI'];
export function documentExpiryRule(type: Pick<DocumentTypeDefinition, 'id' | 'page' | 'group' | 'system'> | undefined): DocumentExpiryRule {
  if (!type || type.page !== 'habilitacao') return 'required';
  if (type.system && OPTIONAL_EXPIRY_TYPES.includes(type.id)) return 'optional';
  switch (type.group) {
    case 'CERTIDOES': return 'required';
    case 'CONTABEIS': return 'none';
    case 'PESSOAIS': return 'optional';
    case 'EMPRESA': return type.system ? 'none' : 'optional';
  }
}

/** Papéis da pessoa na empresa (item 5), gravados em `pessoa.papeis`: a pessoa pode ter mais de um. */
/**
 * Papéis da pessoa na empresa (task E): sócio e sócio-administrador vêm da Receita; Representante é a única marcação da
 * ficha; Equipe é o valor interno de quem não tem papel (não aparece na tela).
 */
export const PERSON_ROLES = [
  { id: 'SOCIO', name: 'Sócio' },
  { id: 'SOCIO_ADMINISTRADOR', name: 'Sócio-administrador' },
  { id: 'REPRESENTANTE', name: 'Representante' },
  { id: 'EQUIPE', name: 'Equipe' },
] as const;
export type PersonRole = (typeof PERSON_ROLES)[number]['id'];
export const PERSON_ROLE_IDS: readonly string[] = PERSON_ROLES.map((role) => role.id);
/** Quem assina propostas e declarações: o sócio-administrador ou quem estiver marcado como Representante. */
export const SIGNER_ROLES = ['SOCIO_ADMINISTRADOR', 'REPRESENTANTE'] as const satisfies readonly PersonRole[];
export function canSignRoles(roles: readonly string[]): boolean {
  return roles.some((role) => SIGNER_ROLES.some((signer) => signer === role));
}
/**
 * Documentos obrigatórios (task F, services/requiredDocuments.ts): os da empresa ficam com o titular; cada ficha precisa
 * do Documento pessoal e, se for Representante sem ser sócio-administrador, da Procuração.
 */
export const COMPANY_REQUIRED_DOCUMENT_TYPES = ['CARTAO_CNPJ', 'CONTRATO_SOCIAL', 'BALANCO'] as const;
export const PERSONAL_DOCUMENT_TYPE = 'DOCUMENTO_PESSOAL';
export const POWER_OF_ATTORNEY_TYPE = 'PROCURACAO';
export function needsPowerOfAttorney(roles: readonly string[]): boolean {
  return roles.includes('REPRESENTANTE') && !roles.includes('SOCIO_ADMINISTRADOR');
}
/** Os tipos obrigatórios de uma ficha, na ordem em que aparecem. */
export function personRequiredDocumentTypes(roles: readonly string[]): string[] {
  return needsPowerOfAttorney(roles) ? [PERSONAL_DOCUMENT_TYPE, POWER_OF_ATTORNEY_TYPE] : [PERSONAL_DOCUMENT_TYPE];
}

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
 * Avisos do módulo; os de contratos são da migration 0086, o de contrato novo de concorrente, da 0005 e o de vencimento de
 * documento (5 dias antes), da 0035 (CHECK de `notificacao.tipo`).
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
  'DOCUMENTO_VENCE_5D',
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

/**
 * PENDENTE espera a vez; AGUARDANDO espera a próxima tentativa depois de uma falha; PAUSADA espera a fonte voltar (o
 * supervisor testa a fonte que ele pausou; a pausa manual só volta por decisão humana).
 */
export const COLLECTION_JOB_STATES = ['PENDENTE', 'EXECUTANDO', 'AGUARDANDO', 'CONCLUIDA', 'FALHOU', 'PAUSADA'] as const;
export type CollectionJobState = (typeof COLLECTION_JOB_STATES)[number];

/** Quem pausou a fonte (licitacoes.coleta_fonte_estado.pausa_origem, migration 0042): só a pausa do supervisor volta sozinha. */
export const COLLECTION_SOURCE_PAUSE_ORIGINS = ['supervisor', 'manual'] as const;
export type CollectionSourcePauseOrigin = (typeof COLLECTION_SOURCE_PAUSE_ORIGINS)[number];

/** Situação de um município numa fonte, no mapa de cobertura (licitacoes.coleta_cobertura.situacao). */
export const COVERAGE_STATUSES = ['EM_DIA', 'ATRASADA', 'PENDENTE', 'SEM_FONTE', 'BLOQUEADA'] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export const DETAIL_CACHE_TYPES = ['ITENS', 'ARQUIVOS'] as const;
export type DetailCacheType = (typeof DETAIL_CACHE_TYPES)[number];
