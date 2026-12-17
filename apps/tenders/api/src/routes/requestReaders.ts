import { isCatalogSphere, type CatalogSphere } from '../config/coverage';
import { RequestInputError } from '../utils/requestInput';
import { normalizeCnpj } from '../cnpj';
import type { ContractSort, NoticeSort, SearchTermsMode, TrackingFilter } from '../domains';
import type { ContractSavedSearchInput } from '../services/contractSavedSearches';
import type { ContractCriteria, ContractSearchFilters } from '../services/contractSearch';
import { numberGroupsOf, type NoticeCriteria, type NoticeSearchFilters } from '../services/noticeSearch';
import type { SavedSearchInput } from '../services/savedSearches';
import { keywordComparisonKey, MAX_TERMS, normalizeTerms, parseSearchText, type SearchNumberReference } from '../services/searchText';
import { DEFAULT_PER_PAGE, MAX_PURCHASE_YEAR, MIN_PURCHASE_YEAR } from './validators';

// Leitura dos pedidos já validados (formato) em objetos tipados, com as
// conferências que envolvem mais de um campo (mínimo ≤ máximo, início ≤ fim).

type RequestValues = Record<string, unknown>;

/** Seleção exclusiva da navegação. Os filtros legados de outros fluxos continuam válidos. */
export function readCatalogSphere(query: RequestValues): CatalogSphere | undefined {
  const raw = query['catalogSphere'];
  if (raw === undefined) return undefined;
  const sphere = typeof raw === 'string' ? raw.trim().toUpperCase() : raw;
  if (!isCatalogSphere(sphere)) throw new RequestInputError('Selecione uma esfera: Municipal, Estadual ou Federal.');
  if (query['sphere'] !== undefined) throw new RequestInputError('Envie somente uma esfera na consulta do catálogo.');
  return sphere;
}

function stringList(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  return (Array.isArray(value) ? value : [value]).map((item) => String(item).trim()).filter((item) => item.length > 0);
}

function uniqueList(values: string[]): string[] {
  return [...new Set(values)];
}

export function readBoolean(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  return value === true || value === 'true' || value === '1';
}

function readPositiveInt(value: unknown, fallback: number): number {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

/** Valor em reais como texto decimal (o que a coluna numeric recebe). */
function moneyOrNull(value: unknown): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  return typeof value === 'number' ? value.toFixed(2) : String(value).trim();
}

function assertValueRange(minValue: string | null, maxValue: string | null): void {
  if (minValue !== null && maxValue !== null && Number(minValue) > Number(maxValue)) {
    throw new RequestInputError('O valor mínimo não pode ser maior que o máximo.');
  }
}

function assertDateRange(from: string | null, to: string | null, label: string): void {
  if (from !== null && to !== null && from > to) {
    throw new RequestInputError(`Período de ${label}: a data inicial não pode ser depois da final.`);
  }
}

export function readPagination(query: RequestValues, defaultPerPage = DEFAULT_PER_PAGE): { page: number; perPage: number } {
  return {
    page: readPositiveInt(query['page'], 1),
    perPage: readPositiveInt(query['perPage'], defaultPerPage),
  };
}

function readNumberReference(text: string, selectedYear: number | null, isContract: boolean, explicit = false): SearchNumberReference | undefined {
  const normalized = keywordComparisonKey(text);
  const labels = explicit
    ? /^(edital|pregao(?: +(?:eletronico|presencial))?|processo(?: +administrativo)?|contrato|pe|sei)(?:\s*:\s*|\s+)(?:n(?:[.º°o]+ *| +))?/u
    : /^(edital|pregao(?: +(?:eletronico|presencial))?|processo(?: +administrativo)?|contrato) +(?:n[.º°] +)?/u;
  const label = labels.exec(normalized);
  const process = label?.[1] === 'sei' || label?.[1]?.startsWith('processo');
  const purchase = isContract && (label?.[1] === 'edital' || label?.[1] === 'pe' || label?.[1]?.startsWith('pregao'));
  const rawValue = normalized.slice(label?.[0].length ?? 0).replace(/\s*\/\s*/gu, '/');
  const value = explicit && process ? rawValue.replace(/^sei\s+/u, '') : rawValue;
  const control = /^\d{14}-(?:1-\d{6}|2-\d{6,10})\/(\d{4})$/.exec(value);
  const numeric = /^\d{1,16}\/(\d{4})$/.exec(value);
  const lettered = isContract && !process && !purchase ? /^([a-z]{1,8}\d{1,16})\/(\d{4})$/.exec(value) : null;
  const structured = explicit && (process || /^\d/.test(value)) ? /^\d[\d.-]*\/(\d{4})(?:-\d+)?$/.exec(value) : null;
  const yearText = control?.[1] ?? numeric?.[1] ?? lettered?.[2] ?? structured?.[1];
  const bareNumber = explicit ? /^\d{1,16}$/ : /^\d{1,10}$/;
  const punctuatedProcess = explicit && process && /^\d[\d./\s-]*$/.test(value);
  if (!yearText && !bareNumber.test(value) && !punctuatedProcess) return undefined;
  const year = yearText ? Number(yearText) : selectedYear;
  if (year === null ? !explicit : year < MIN_PURCHASE_YEAR || year > MAX_PURCHASE_YEAR) return undefined;
  const field = control ? 'control' : process ? 'process' : label || lettered ? 'number' : 'numberOrProcess';
  return { value, year, field, ...(purchase && field === 'number' ? { purchaseLabel: true } : {}),
    ...(lettered?.[1] ? { letteredNumber: lettered[1] } : {}) };
}

function readSearchText(query: RequestValues, keywords: readonly string[], selectedYear: number | null, isContract = false) {
  const text = typeof query['q'] === 'string' ? query['q'] : '';
  const parsed = parseSearchText(text);
  const terms = normalizeTerms([...keywords, ...parsed.terms]);
  if (terms.length > MAX_TERMS) {
    throw new RequestInputError(`A busca aceita até ${MAX_TERMS} termos.`);
  }
  const explicitNumber = typeof query['number'] === 'string' ? query['number'].trim() : '';
  const explicitReference = readNumberReference(explicitNumber, selectedYear, isContract, true);
  const base = { terms, excludedTerms: parsed.excludedTerms, numberGroups: numberGroupsOf(explicitNumber),
    numberReference: explicitReference, recognizedNumberTerm: false };
  if (query['savedSearchId'] !== undefined || query['savedTerms'] === 'true' || query['newInMySearches'] === 'true') return base;

  const wholeTextReference = keywords.length === 0 && parsed.excludedTerms.length === 0
    ? readNumberReference(text, selectedYear, isContract) : undefined;
  const referenceTerms = wholeTextReference || (query['termsMode'] === 'OU' && terms.length > 1)
    ? []
    : terms.flatMap((term) => {
      const reference = readNumberReference(term, selectedYear, isContract);
      return reference ? [{ term, reference }] : [];
    });
  const recognized = wholeTextReference ?? (referenceTerms.length === 1 ? referenceTerms[0]?.reference : undefined);
  if (!recognized || (explicitNumber && explicitReference?.value !== recognized.value)) return base;
  return {
    ...base,
    terms: wholeTextReference ? [] : terms.filter((term) => term !== referenceTerms[0]?.term),
    numberGroups: numberGroupsOf(recognized.value),
    numberReference: explicitReference && explicitReference.field !== 'numberOrProcess' ? explicitReference : recognized,
    recognizedNumberTerm: true,
  };
}

export interface NoticeSearchRequest {
  filters: NoticeSearchFilters;
  savedSearchId: number | null;
}

/** `GET /notices`: `q` vira termos, frases e exclusões (modo E por padrão), como na busca salva. */
export function readNoticeSearchRequest(query: RequestValues, keywords: readonly string[] = []): NoticeSearchRequest {
  const purchaseYear = query['purchaseYear'] === undefined ? null : Number(query['purchaseYear']);
  const { terms, excludedTerms, numberGroups, numberReference, recognizedNumberTerm } = readSearchText(query, keywords, purchaseYear);
  const termsMode: SearchTermsMode = query['termsMode'] === 'OU' ? 'OU' : 'E';
  const minValue = moneyOrNull(query['minValue']);
  const maxValue = moneyOrNull(query['maxValue']);
  assertValueRange(minValue, maxValue);

  const date = (field: string) => (typeof query[field] === 'string' && query[field] !== '' ? (query[field] as string) : null);
  const publishedFrom = date('publishedFrom');
  const publishedTo = date('publishedTo');
  const closingFrom = date('closingFrom');
  const closingTo = date('closingTo');
  assertDateRange(publishedFrom, publishedTo, 'publicação');
  assertDateRange(closingFrom, closingTo, 'encerramento');

  const criteria: NoticeCriteria = {
    terms,
    termsMode,
    excludedTerms,
    states: uniqueList(stringList(query['state']).map((state) => state.toUpperCase())),
    cityIbgeCodes: uniqueList(stringList(query['municipalityCode'])),
    agencyCnpjs: uniqueList(stringList(query['agencyCnpj']).map((cnpj) => cnpj.replace(/\D/g, ''))),
    modalities: uniqueList(stringList(query['modality'])).map(Number),
    minValue,
    maxValue,
    includeWithoutValue: readBoolean(query['includeWithoutValue'], false),
    priceRegistration: null,
  };
  const openOnly = readBoolean(query['openOnly'], true);
  const sort = (typeof query['sort'] === 'string' ? query['sort'] : 'closingAsc') as NoticeSort;

  return {
    filters: {
      criteria,
      publishedFrom,
      publishedTo,
      closingFrom,
      closingTo,
      spheres: uniqueList(stringList(query['sphere']).map((sphere) => sphere.toUpperCase())),
      situations: uniqueList(stringList(query['situation'])).map(Number),
      openOnly,
      trackingStatuses: uniqueList(stringList(query['trackingStatus']).map((status) => status.toUpperCase())) as TrackingFilter[],
      hideDiscarded: readBoolean(query['hideDiscarded'], true),
      favoritesOnly: readBoolean(query['favoritesOnly'], false),
      numberGroups,
      numberReference,
      purchaseYear,
      sort: recognizedNumberTerm && !terms.length && sort === 'relevance' ? (openOnly ? 'closingAsc' : 'publishedDesc') : sort,
      ...readPagination(query),
    },
    savedSearchId: query['savedSearchId'] === undefined ? null : Number(query['savedSearchId']),
  };
}

/** Critérios de uma busca salva (corpo do pedido); o modo padrão da busca salva é OU. */
export function readSavedSearchCriteria(body: RequestValues): NoticeCriteria {
  const minValue = moneyOrNull(body['minValue']);
  const maxValue = moneyOrNull(body['maxValue']);
  return {
    terms: normalizeTerms(stringList(body['terms'])),
    termsMode: body['termsMode'] === 'E' ? 'E' : 'OU',
    excludedTerms: normalizeTerms(stringList(body['excludedTerms'])),
    states: uniqueList(stringList(body['states']).map((state) => state.toUpperCase())),
    cityIbgeCodes: uniqueList(stringList(body['cityIbgeCodes'])),
    agencyCnpjs: uniqueList(stringList(body['agencyCnpjs'])),
    modalities: uniqueList(stringList(body['modalities'])).map(Number),
    minValue,
    maxValue,
    includeWithoutValue: body['includeWithoutValue'] === true,
    priceRegistration: typeof body['priceRegistration'] === 'boolean' ? body['priceRegistration'] : null,
  };
}

/** Corpo de criar e alterar busca salva. `notify` e `active` ausentes: padrão na criação, mantidos na alteração. */
export function readSavedSearchInput(body: RequestValues): SavedSearchInput {
  return {
    ...readSavedSearchCriteria(body),
    name: String(body['name'] ?? '').trim(),
    ...(typeof body['notify'] === 'boolean' ? { notify: body['notify'] } : {}),
    ...(typeof body['active'] === 'boolean' ? { active: body['active'] } : {}),
  };
}

export interface ContractSearchRequest {
  filters: ContractSearchFilters;
  savedSearchId: number | null;
}

/** `GET /contracts`: `q` vira termos, frases e exclusões (modo E por padrão), como nos editais. */
export function readContractSearchRequest(query: RequestValues, keywords: readonly string[] = []): ContractSearchRequest {
  const contractYear = query['contractYear'] === undefined ? null : Number(query['contractYear']);
  const { terms, excludedTerms, numberGroups, numberReference, recognizedNumberTerm } = readSearchText(query, keywords, contractYear, true);
  const minValue = moneyOrNull(query['minValue']);
  const maxValue = moneyOrNull(query['maxValue']);
  assertValueRange(minValue, maxValue);

  const date = (field: string) => (typeof query[field] === 'string' && query[field] !== '' ? (query[field] as string) : null);
  const publishedFrom = date('publishedFrom');
  const publishedTo = date('publishedTo');
  const expiryFrom = date('expiryFrom');
  const expiryTo = date('expiryTo');
  assertDateRange(publishedFrom, publishedTo, 'publicação');
  assertDateRange(expiryFrom, expiryTo, 'vencimento');

  const criteria: ContractCriteria = {
    terms,
    termsMode: query['termsMode'] === 'OU' ? 'OU' : 'E',
    excludedTerms,
    states: uniqueList(stringList(query['state']).map((state) => state.toUpperCase())),
    cityIbgeCodes: uniqueList(stringList(query['municipalityCode'])),
    agencyCnpjs: uniqueList(stringList(query['agencyCnpj']).map((cnpj) => cnpj.replace(/\D/g, ''))),
    categories: uniqueList(stringList(query['category'])).map(Number),
    supplierCnpjs: uniqueList(stringList(query['supplierCnpj']).map((cnpj) => cnpj.replace(/\D/g, ''))),
    minValue,
    maxValue,
    includeWithoutValue: readBoolean(query['includeWithoutValue'], false),
  };

  const includeClosed = readBoolean(query['includeClosed'], false);
  // Com os encerrados, a ordem padrão é a publicação mais recente; só com os vigentes, o vencimento mais próximo.
  const defaultSort: ContractSort = includeClosed ? 'publishedDesc' : 'expiryAsc';
  const sort = (typeof query['sort'] === 'string' ? query['sort'] : defaultSort) as ContractSort;

  return {
    filters: {
      criteria,
      publishedFrom,
      publishedTo,
      expiryFrom,
      expiryTo,
      favoritesOnly: readBoolean(query['favoritesOnly'], false),
      includeClosed,
      contractTypes: uniqueList(stringList(query['contractType'])).map(Number),
      supplierSearch: typeof query['supplierSearch'] === 'string' ? query['supplierSearch'].trim() : undefined,
      spheres: uniqueList(stringList(query['sphere']).map((sphere) => sphere.toUpperCase())),
      numberGroups,
      numberReference,
      contractYear,
      sort: recognizedNumberTerm && !terms.length && sort === 'relevance' ? defaultSort : sort,
      ...readPagination(query),
    },
    savedSearchId: query['savedSearchId'] === undefined ? null : Number(query['savedSearchId']),
  };
}

/** Critérios de uma busca salva de contratos (corpo do pedido); o modo padrão da busca salva é OU. */
export function readContractSavedSearchCriteria(body: RequestValues): ContractCriteria {
  return {
    terms: normalizeTerms(stringList(body['terms'])),
    termsMode: body['termsMode'] === 'E' ? 'E' : 'OU',
    excludedTerms: normalizeTerms(stringList(body['excludedTerms'])),
    states: uniqueList(stringList(body['states']).map((state) => state.toUpperCase())),
    cityIbgeCodes: uniqueList(stringList(body['cityIbgeCodes'])),
    agencyCnpjs: uniqueList(stringList(body['agencyCnpjs'])),
    categories: uniqueList(stringList(body['categories'])).map(Number),
    supplierCnpjs: uniqueList(stringList(body['supplierCnpjs'])),
    minValue: moneyOrNull(body['minValue']),
    maxValue: moneyOrNull(body['maxValue']),
    includeWithoutValue: body['includeWithoutValue'] === true,
  };
}

/** Corpo de criar e alterar busca salva de contratos. `notify` e `active` ausentes: padrão na criação, mantidos na alteração. */
export function readContractSavedSearchInput(body: RequestValues): ContractSavedSearchInput {
  return {
    ...readContractSavedSearchCriteria(body),
    name: String(body['name'] ?? '').trim(),
    ...(typeof body['notify'] === 'boolean' ? { notify: body['notify'] } : {}),
    ...(typeof body['active'] === 'boolean' ? { active: body['active'] } : {}),
  };
}

/** Corpo de `POST /competitors` (já validado): o CNPJ só com os dígitos e o apelido, se veio texto. */
export function readCompetitorInput(body: RequestValues): { cnpj: string; nickname: string | null } {
  return {
    cnpj: normalizeCnpj(String(body['cnpj'] ?? '')),
    nickname: typeof body['nickname'] === 'string' ? body['nickname'] : null,
  };
}

/** Corpo de `PATCH /competitors/:cnpj` (já validado): campo ausente fica de fora e mantém o que está gravado. */
export function readCompetitorChanges(body: RequestValues): { nickname?: string | null; notify?: boolean } {
  return {
    ...(body['nickname'] !== undefined ? { nickname: typeof body['nickname'] === 'string' ? body['nickname'] : null } : {}),
    ...(typeof body['notify'] === 'boolean' ? { notify: body['notify'] } : {}),
  };
}
