import { body, param, query, type ValidationChain } from 'express-validator';
import {
  BRAZILIAN_STATES,
  CONTRACT_CATEGORY_IDS,
  CONTRACT_SORTS,
  CONTRACT_TYPE_IDS,
  GOVERNMENT_SPHERE_IDS,
  NOTICE_PROPOSAL_STATUSES,
  NOTICE_SORTS,
  SEARCH_TERMS_MODES,
  TENDER_MODALITY_IDS,
  TENDER_SITUATION_IDS,
  TRACKING_FILTERS,
} from '../domains';
import { isCnpjFormat, isValidCnpj, normalizeCnpj } from '../cnpj';
import { MAX_COMPETITOR_NICKNAME_LENGTH } from '../services/competitors';
import { MAX_SAVED_SEARCH_NAME_LENGTH } from '../services/savedSearches';
import { MAX_SEARCH_TEXT_LENGTH, MAX_TERM_LENGTH, MAX_TERMS, MIN_TERM_LENGTH } from '../services/searchText';

// Validações de formato das rotas do módulo (express-validator + validate).
// As regras de negócio (ao menos um critério, mínimo ≤ máximo, limite de 50
// buscas) ficam nos serviços.

export const MAX_PER_PAGE = 100;
export const DEFAULT_PER_PAGE = 20;
/** Licitações vencidas da página do CNPJ: 10 por página, no máximo 50. */
export const DEFAULT_CNPJ_WINNERS_PER_PAGE = 10;
export const MAX_CNPJ_WINNERS_PER_PAGE = 50;
export const MAX_STATES = BRAZILIAN_STATES.length;
export const MAX_MUNICIPALITIES = 100;
export const MAX_AGENCIES = 50;
export const MAX_MODALITIES = TENDER_MODALITY_IDS.length;
export const MAX_SPHERES = GOVERNMENT_SPHERE_IDS.length;
export const MAX_SITUATIONS = TENDER_SITUATION_IDS.length;
export const MAX_CONTRACT_CATEGORIES = CONTRACT_CATEGORY_IDS.length;
export const MAX_CONTRACT_TYPES = CONTRACT_TYPE_IDS.length;
export const MAX_SUPPLIERS = 50;
/** "Número, processo ou controle PNCP" da busca. */
export const MAX_NUMBER_LENGTH = 60;
/** Ano da compra (editais) e do contrato (contratos). */
export const MIN_PURCHASE_YEAR = 1900;
export const MAX_PURCHASE_YEAR = 2100;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Valor em reais: até 16 dígitos inteiros e 2 decimais, com ponto (numeric(18,2)). */
const MONEY_VALUE = /^\d{1,16}(\.\d{1,2})?$/;

const isState = (value: unknown) => typeof value === 'string' && (BRAZILIAN_STATES as readonly string[]).includes(value.toUpperCase());
const isMunicipalityCode = (value: unknown) => typeof value === 'string' && /^\d{7}$/.test(value);
const isModality = (value: unknown) => TENDER_MODALITY_IDS.includes(Number(value)) && /^\d+$/.test(String(value));
const isSituation = (value: unknown) => TENDER_SITUATION_IDS.includes(Number(value)) && /^\d+$/.test(String(value));
const isSphere = (value: unknown) => typeof value === 'string' && GOVERNMENT_SPHERE_IDS.includes(value.toUpperCase());
const isContractCategory = (value: unknown) => CONTRACT_CATEGORY_IDS.includes(Number(value)) && /^\d+$/.test(String(value));
const isContractType = (value: unknown) => CONTRACT_TYPE_IDS.includes(Number(value)) && /^\d+$/.test(String(value));

export function isValidIsoDate(value: unknown): boolean {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isMoneyValue(value: unknown): boolean {
  const text = typeof value === 'number' ? String(value) : value;
  return typeof text === 'string' && MONEY_VALUE.test(text.trim());
}

export function idParam(name = 'id'): ValidationChain {
  return param(name).isInt({ min: 1 }).withMessage('Identificador inválido');
}

/** O CNPJ da rota: 14 dígitos com os dígitos verificadores certos (`isValidCnpj`); sem máscara. */
export function cnpjParam(name = 'cnpj'): ValidationChain {
  return param(name).custom(isValidCnpj).withMessage('CNPJ inválido');
}

export function paginationQuery(maxPerPage = MAX_PER_PAGE): ValidationChain[] {
  return [
    query('page').optional().isInt({ min: 1, max: 100_000 }).withMessage('Página inválida'),
    query('perPage').optional().isInt({ min: 1, max: maxPerPage }).withMessage(`Itens por página: de 1 a ${maxPerPage}`),
  ];
}

function booleanQuery(field: string): ValidationChain {
  return query(field).optional().isIn(['true', 'false', '1', '0']).withMessage('Use true ou false');
}

/** Parâmetro repetível (`?x=a&x=b`) como lista de textos, conferida item a item. */
function listQuery(
  field: string,
  check: (item: string) => boolean,
  message: string,
  maxItems: number,
  normalize: (item: string) => string = (item) => item,
): ValidationChain {
  return query(field)
    .optional()
    .customSanitizer((value: unknown) =>
      (Array.isArray(value) ? value : [value]).map((item) => normalize(String(item).trim())).filter((item) => item.length > 0),
    )
    .custom((items: string[]) => items.length <= maxItems && items.every(check))
    .withMessage(message);
}

/** Número, processo ou controle PNCP: texto curto com ao menos um dígito (a busca compara só os dígitos). */
function numberQuery(): ValidationChain {
  const message = `Número: até ${MAX_NUMBER_LENGTH} caracteres, com ao menos um dígito`;
  return query('number')
    .optional()
    .isString()
    .withMessage(message)
    .isLength({ max: MAX_NUMBER_LENGTH })
    .withMessage(message)
    .matches(/\d/)
    .withMessage(message);
}

function dateQueries(fields: string[]): ValidationChain[] {
  return fields.map((field) => query(field).optional().custom(isValidIsoDate).withMessage('Data inválida (use AAAA-MM-DD)'));
}

function yearQuery(field: string): ValidationChain {
  return query(field)
    .optional()
    .isInt({ min: MIN_PURCHASE_YEAR, max: MAX_PURCHASE_YEAR })
    .withMessage(`Ano inválido (de ${MIN_PURCHASE_YEAR} a ${MAX_PURCHASE_YEAR})`);
}

export const searchCoverageValidators: ValidationChain[] = [
  query('dataset').custom((value) => value === 'notices' || value === 'contracts').withMessage('Informe o tipo de consulta'),
  listQuery('municipality', isMunicipalityCode, 'Município inválido (código IBGE com 7 dígitos)', MAX_MUNICIPALITIES),
  listQuery('state', isState, 'UF inválida', MAX_STATES, (item) => item.toUpperCase()),
  listQuery('modality', isModality, 'Modalidade inválida', MAX_MODALITIES),
  yearQuery('year').custom((value) => typeof value === 'string').withMessage('Informe um único ano'),
  ...dateQueries(['publishedFrom', 'publishedTo']),
];

/** Filtros em comum das buscas de editais e de contratos. */
function sharedSearchQueryValidators(): ValidationChain[] {
  return [
    query('q').optional().isString().isLength({ max: MAX_SEARCH_TEXT_LENGTH }).withMessage(`Busca com até ${MAX_SEARCH_TEXT_LENGTH} caracteres`),
    query('termsMode').optional().isIn([...SEARCH_TERMS_MODES]).withMessage('Modo dos termos: E ou OU'),
    listQuery('state', isState, 'UF inválida', MAX_STATES, (item) => item.toUpperCase()),
    listQuery('municipalityCode', isMunicipalityCode, 'Município inválido (código IBGE com 7 dígitos)', MAX_MUNICIPALITIES),
    listQuery('agencyCnpj', isCnpjFormat, 'CNPJ do órgão inválido (14 dígitos)', MAX_AGENCIES, normalizeCnpj),
    listQuery('sphere', isSphere, 'Esfera inválida (F, E, M ou D)', MAX_SPHERES, (item) => item.toUpperCase()),
    query('minValue').optional().custom(isMoneyValue).withMessage('Valor mínimo inválido'),
    query('maxValue').optional().custom(isMoneyValue).withMessage('Valor máximo inválido'),
    booleanQuery('includeWithoutValue'),
    ...dateQueries(['publishedFrom', 'publishedTo']),
    booleanQuery('favoritesOnly'),
    numberQuery(),
    query('savedSearchId').optional().isInt({ min: 1 }).withMessage('Busca salva inválida'),
    ...paginationQuery(),
  ];
}

/** Filtros da busca de editais (`GET /notices`), seção 8.1 do escopo. */
export const noticeSearchValidators: ValidationChain[] = [
  ...sharedSearchQueryValidators(),
  listQuery('modality', isModality, 'Modalidade inválida', MAX_MODALITIES),
  listQuery('situation', isSituation, 'Situação inválida', MAX_SITUATIONS),
  ...dateQueries(['closingFrom', 'closingTo']),
  booleanQuery('openOnly'),
  query('proposalStatus').optional().isString().isIn([...NOTICE_PROPOSAL_STATUSES]).withMessage('Situação do prazo inválida'),
  listQuery('trackingStatus', (item) => (TRACKING_FILTERS as readonly string[]).includes(item), 'Status de acompanhamento inválido', TRACKING_FILTERS.length, (item) => item.toUpperCase()),
  booleanQuery('hideDiscarded'),
  yearQuery('purchaseYear'),
  query('sort').optional().isIn([...NOTICE_SORTS]).withMessage('Ordenação inválida'),
];

/** Filtros da busca de contratos (`GET /contracts`), plano dos contratos a vencer. */
export const contractSearchValidators: ValidationChain[] = [
  ...sharedSearchQueryValidators(),
  listQuery('category', isContractCategory, 'Categoria inválida', MAX_CONTRACT_CATEGORIES),
  listQuery('contractType', isContractType, 'Tipo de contrato inválido', MAX_CONTRACT_TYPES),
  booleanQuery('includeClosed'),
  booleanQuery('savedTerms'),
  booleanQuery('excludeCommitments'),
  booleanQuery('expiryCountsOnly'),
  query('supplierSearch').optional().isString().bail().trim().isLength({ min: 1, max: 120 })
    .withMessage('Busca por fornecedor deve ter entre 1 e 120 caracteres'),
  listQuery('supplierCnpj', isCnpjFormat, 'CNPJ do fornecedor inválido (14 dígitos)', MAX_SUPPLIERS, normalizeCnpj),
  ...dateQueries(['expiryFrom', 'expiryTo']),
  yearQuery('contractYear'),
  query('sort').optional().isIn([...CONTRACT_SORTS]).withMessage('Ordenação inválida'),
];

function termsBody(field: string, label: string, min = 0, required = min > 0): ValidationChain[] {
  const list = body(field);
  if (!required) list.optional();
  return [
    list.isArray({ min, max: MAX_TERMS }).withMessage(min ? `Informe de ${min} a ${MAX_TERMS} ${label}` : `Até ${MAX_TERMS} ${label}`),
    body(`${field}.*`)
      .isString()
      .trim()
      .isLength({ min: MIN_TERM_LENGTH, max: MAX_TERM_LENGTH })
      .withMessage(`Cada item de ${label} deve ter de ${MIN_TERM_LENGTH} a ${MAX_TERM_LENGTH} caracteres`),
  ];
}

export const searchKeywordsValidators = termsBody('terms', 'palavras-chave', 1);

export const noticeInterestsValidators: ValidationChain[] = [
  body('operation').isIn(['add', 'remove']).withMessage('Escolha adicionar ou remover palavras-chave'),
  ...termsBody('terms', 'palavras-chave', 1),
];

export const replaceNoticeInterestsValidators = termsBody('terms', 'palavras-chave', 0, true);

/** Critérios em comum das buscas salvas de editais e de contratos (corpo). */
function sharedCriteriaBodyValidators(): ValidationChain[] {
  return [
    ...termsBody('terms', 'termos'),
    body('termsMode').optional().isIn([...SEARCH_TERMS_MODES]).withMessage('Modo dos termos: E ou OU'),
    ...termsBody('excludedTerms', 'termos de exclusão'),
    body('states').optional().isArray({ max: MAX_STATES }).withMessage('Lista de UFs inválida'),
    body('states.*').custom(isState).withMessage('UF inválida'),
    body('cityIbgeCodes').optional().isArray({ max: MAX_MUNICIPALITIES }).withMessage(`Até ${MAX_MUNICIPALITIES} municípios`),
    body('cityIbgeCodes.*').custom(isMunicipalityCode).withMessage('Município inválido (código IBGE com 7 dígitos)'),
    body('agencyCnpjs').optional().isArray({ max: MAX_AGENCIES }).withMessage(`Até ${MAX_AGENCIES} órgãos`),
    body('agencyCnpjs.*').custom(isCnpjFormat).withMessage('CNPJ do órgão inválido (14 dígitos)'),
    body('minValue').optional({ values: 'null' }).custom(isMoneyValue).withMessage('Valor mínimo inválido'),
    body('maxValue').optional({ values: 'null' }).custom(isMoneyValue).withMessage('Valor máximo inválido'),
    body('includeWithoutValue').optional().isBoolean({ strict: true }).withMessage('Use true ou false'),
  ];
}

/** Nome, critérios e os botões Notificar e Ativa da busca salva (corpo de criar e alterar). */
function savedSearchBody(criteria: ValidationChain[]): ValidationChain[] {
  return [
    body('name')
      .isString()
      .trim()
      .isLength({ min: 1, max: MAX_SAVED_SEARCH_NAME_LENGTH })
      .withMessage(`Nome obrigatório, com até ${MAX_SAVED_SEARCH_NAME_LENGTH} caracteres`),
    ...criteria,
    body('notify').optional().isBoolean({ strict: true }).withMessage('Use true ou false'),
    body('active').optional().isBoolean({ strict: true }).withMessage('Use true ou false'),
  ];
}

/** Critérios da busca salva de editais (corpo), seção 8.2 do escopo. */
export const savedSearchCriteriaValidators: ValidationChain[] = [
  ...sharedCriteriaBodyValidators(),
  body('modalities').optional().isArray({ max: MAX_MODALITIES }).withMessage('Lista de modalidades inválida'),
  body('modalities.*').custom(isModality).withMessage('Modalidade inválida'),
  body('priceRegistration').optional({ values: 'null' }).isBoolean({ strict: true }).withMessage('SRP: true, false ou null'),
];

export const savedSearchBodyValidators: ValidationChain[] = savedSearchBody(savedSearchCriteriaValidators);

/** Critérios da busca salva de contratos (corpo): os de editais, trocando modalidade e SRP por categoria e fornecedor. */
export const contractSavedSearchCriteriaValidators: ValidationChain[] = [
  ...sharedCriteriaBodyValidators(),
  body('categories').optional().isArray({ max: MAX_CONTRACT_CATEGORIES }).withMessage('Lista de categorias inválida'),
  body('categories.*').custom(isContractCategory).withMessage('Categoria inválida'),
  body('supplierCnpjs').optional().isArray({ max: MAX_SUPPLIERS }).withMessage(`Até ${MAX_SUPPLIERS} fornecedores`),
  body('supplierCnpjs.*').custom(isCnpjFormat).withMessage('CNPJ do fornecedor inválido (14 dígitos)'),
];

export const contractSavedSearchBodyValidators: ValidationChain[] = savedSearchBody(contractSavedSearchCriteriaValidators);

/** O CNPJ do corpo: com ou sem máscara, mas com os 14 dígitos e os dígitos verificadores certos (`isValidCnpj`). */
const isValidCnpjText = (value: unknown) => typeof value === 'string' && isValidCnpj(normalizeCnpj(value));

/** Apelido do concorrente: texto com até 80 caracteres; vazio ou `null` limpa. */
function competitorNickname(): ValidationChain {
  return body('nickname')
    .optional({ values: 'null' })
    .isString()
    .trim()
    .isLength({ max: MAX_COMPETITOR_NICKNAME_LENGTH })
    .withMessage(`Apelido com até ${MAX_COMPETITOR_NICKNAME_LENGTH} caracteres`);
}

/** Corpo de `POST /competitors`: o CNPJ e o apelido opcional. */
export const competitorBodyValidators: ValidationChain[] = [
  body('cnpj').custom(isValidCnpjText).withMessage('CNPJ inválido'),
  competitorNickname(),
];

/** Corpo de `PATCH /competitors/:cnpj`: o apelido e/ou o aviso (ao menos um). */
export const competitorPatchValidators: ValidationChain[] = [
  competitorNickname(),
  body('notify').optional().isBoolean({ strict: true }).withMessage('Use true ou false'),
  // Só confere que veio algum dos dois; o formato de cada um é dos validadores acima (sem mensagem repetida).
  body()
    .custom((value: Record<string, unknown> | undefined) => value?.['nickname'] !== undefined || value?.['notify'] !== undefined)
    .withMessage('Informe nickname ou notify'),
];
