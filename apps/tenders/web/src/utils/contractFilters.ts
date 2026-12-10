import { CONTRACT_SORTS, GOVERNMENT_SPHERE_IDS, type ContractSort, type SearchTermsMode } from '../types';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { isCnpjFormat } from './cnpj';
import { addDaysToIsoDate } from './dates';
import { TERMS_MODE_LABELS, dateRangeLabel, formatCnpj, valueRangeLabel } from './labels';
import { decimalToReais } from './money';
import { usesSearchInterests } from './searchKeywords';
import {
  MAX_PURCHASE_YEAR,
  MIN_PURCHASE_YEAR,
  MUNICIPALITY_PATTERN,
  STATE_PATTERN,
  dateParam,
  datePair,
  decimalParam,
  numberParam,
  positiveInt,
  uniqueValid,
} from './searchFilters';

// Filtros de Contratos na URL. A lista acrescenta a página e a quantidade separadamente.

/** Atalhos do vencimento: de hoje até hoje + N dias. */
export const EXPIRY_SHORTCUT_DAYS = [30, 90, 180, 365] as const;
/** Anos da lista "Ano do contrato": do próximo até tantos anos atrás (há contratos de 2021 ainda vigentes). */
const CONTRACT_YEARS_BACK = 6;

export const CONTRACT_VIGENCIES = ['todos', 'vigentes', 'encerrados'] as const;
export type ContractVigency = (typeof CONTRACT_VIGENCIES)[number];
export const CONTRACT_VIGENCY_LABELS: Record<ContractVigency, string> = {
  todos: 'Todos',
  vigentes: 'Vigentes',
  encerrados: 'Encerrados',
};

export interface ContractSearchState {
  q: string;
  termsMode: SearchTermsMode;
  states: string[];
  municipalityCodes: string[];
  agencyCnpjs: string[];
  categories: number[];
  supplierCnpjs: string[];
  /** Valor global em decimal com ponto, como a API recebe ("150000.50"); null = sem limite. */
  minValue: string | null;
  maxValue: string | null;
  /** Só vale com faixa de valor (regra do banco). */
  includeWithoutValue: boolean;
  publishedFrom: string | null;
  publishedTo: string | null;
  expiryFrom: string | null;
  expiryTo: string | null;
  /** Só os contratos que a pessoa favoritou, inclusive os vencidos. */
  favoritesOnly: boolean;
  vigency: ContractVigency;
  /** Tipos de contrato; vazio = todos. */
  contractTypes: number[];
  /** Esfera do órgão (F, E, M, D); vazio = todas. Filtro da tela: vale também com busca salva aberta. */
  spheres: string[];
  /** Número do contrato, processo ou controle PNCP, como digitado; vazio = sem filtro. */
  number: string;
  /** Ano do contrato; null = qualquer ano. */
  contractYear: number | null;
  /** Resultados de uma busca salva de contratos: os critérios vêm dela. */
  savedSearchId: number | null;
  sort: ContractSort;
}

export const DEFAULT_CONTRACT_SEARCH_STATE: ContractSearchState = {
  q: '',
  termsMode: 'E',
  states: [],
  municipalityCodes: [],
  agencyCnpjs: [],
  categories: [],
  supplierCnpjs: [],
  minValue: null,
  maxValue: null,
  includeWithoutValue: false,
  publishedFrom: null,
  publishedTo: null,
  expiryFrom: null,
  expiryTo: null,
  favoritesOnly: false,
  vigency: 'todos',
  contractTypes: [],
  spheres: [],
  number: '',
  contractYear: null,
  savedSearchId: null,
  sort: 'publishedDesc',
};

export function defaultContractSort(vigency: ContractVigency): ContractSort {
  return vigency === 'vigentes' ? 'expiryAsc' : 'publishedDesc';
}

function defaultVigency(savedSearchId: number | null, favoritesOnly: boolean): ContractVigency {
  return savedSearchId !== null || favoritesOnly ? 'vigentes' : DEFAULT_CONTRACT_SEARCH_STATE.vigency;
}

/** Parâmetros da URL de "Contratos a vencer", em português como os de Editais. */
export const CONTRACT_URL_PARAMS = {
  q: 'q',
  termsMode: 'modo',
  state: 'uf',
  municipality: 'municipio',
  agency: 'orgao',
  category: 'categoria',
  supplier: 'fornecedor',
  minValue: 'valorMin',
  maxValue: 'valorMax',
  includeWithoutValue: 'semValor',
  publishedFrom: 'publicacaoDe',
  publishedTo: 'publicacaoAte',
  expiryFrom: 'vencimentoDe',
  expiryTo: 'vencimentoAte',
  favoritesOnly: 'favoritos',
  vigency: 'vigencia',
  contractType: 'tipo',
  sphere: 'esfera',
  number: 'numero',
  contractYear: 'ano',
  savedSearch: 'busca',
  sort: 'ordem',
} as const;

/** Contrato aberto no painel lateral da tela. */
export const CONTRACT_URL_PARAM = 'contrato';

export function usesContractInterests(params: URLSearchParams, supplierCnpj?: string): boolean {
  return !supplierCnpj && !params.has('encerrados') && usesSearchInterests(params, Object.values(CONTRACT_URL_PARAMS));
}

const SORT_URL_VALUES: Record<ContractSort, string> = {
  expiryAsc: 'vencimento',
  publishedDesc: 'recentes',
  valueDesc: 'maior-valor',
  valueAsc: 'menor-valor',
  relevance: 'relevancia',
};

function contractYearParam(text: string | null): number | null {
  if (!text || !/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  return year >= MIN_PURCHASE_YEAR && year <= MAX_PURCHASE_YEAR ? year : null;
}

/** Busca sem texto não ordena por relevância (a API exige termos): vale a ordem padrão. */
function sortFor(sort: ContractSort, hasTerms: boolean, vigency: ContractVigency): ContractSort {
  return sort === 'relevance' && !hasTerms ? defaultContractSort(vigency) : sort;
}

/** URL → estado. Valor inválido ou repetido fica de fora; os padrões preenchem o resto. */
export function parseContractSearchParams(params: URLSearchParams, supplierCnpj?: string): ContractSearchState {
  const P = CONTRACT_URL_PARAMS;
  const savedSearchId = positiveInt(params.get(P.savedSearch));
  const [publishedFrom, publishedTo] = datePair(dateParam(params.get(P.publishedFrom)), dateParam(params.get(P.publishedTo)));
  const [expiryFrom, expiryTo] = datePair(dateParam(params.get(P.expiryFrom)), dateParam(params.get(P.expiryTo)));
  const favoritesOnly = params.get(P.favoritesOnly) === '1';
  const vigency = CONTRACT_VIGENCIES.find((option) => option === params.get(P.vigency))
    ?? (params.get('encerrados') === '1' ? 'encerrados' : defaultVigency(savedSearchId, favoritesOnly));
  const sortValue = params.get(P.sort);
  const sort = CONTRACT_SORTS.find((option) => SORT_URL_VALUES[option] === sortValue) ?? defaultContractSort(vigency);

  const minValue = decimalParam(params.get(P.minValue));
  const maxValue = decimalParam(params.get(P.maxValue));
  const criteria =
    savedSearchId !== null
      ? {}
      : {
          q: (params.get(P.q) ?? '').trim(),
          termsMode: params.get(P.termsMode)?.toUpperCase() === 'OU' ? ('OU' as const) : ('E' as const),
          states: uniqueValid(params.getAll(P.state), (value) => value.toUpperCase(), (value) => STATE_PATTERN.test(value)),
          municipalityCodes: uniqueValid(params.getAll(P.municipality), (value) => value, (value) => MUNICIPALITY_PATTERN.test(value)),
          agencyCnpjs: uniqueValid(params.getAll(P.agency), onlyDigits, isCnpjFormat),
          categories: uniqueValid(params.getAll(P.category), (value) => value, (value) => positiveInt(value) !== null).map(Number),
          supplierCnpjs: uniqueValid(params.getAll(P.supplier), onlyDigits, isCnpjFormat),
          minValue,
          maxValue: minValue !== null && maxValue !== null && Number(minValue) > Number(maxValue) ? null : maxValue,
          includeWithoutValue: params.get(P.includeWithoutValue) === '1',
        };

  const state: ContractSearchState = {
    ...DEFAULT_CONTRACT_SEARCH_STATE,
    ...criteria,
    publishedFrom,
    publishedTo,
    expiryFrom,
    expiryTo,
    favoritesOnly,
    vigency,
    contractTypes: uniqueValid(params.getAll(P.contractType), (value) => value, (value) => positiveInt(value) !== null).map(Number),
    spheres: uniqueValid(params.getAll(P.sphere), (value) => value.toUpperCase(), (value) => (GOVERNMENT_SPHERE_IDS as readonly string[]).includes(value)),
    number: numberParam(params.get(P.number)),
    contractYear: contractYearParam(params.get(P.contractYear)),
    savedSearchId,
  };
  return { ...state, sort: sortFor(sort, Boolean(state.q) || usesContractInterests(params, supplierCnpj), vigency) };
}

/** Estado → URL, sem os valores padrão. */
export function toContractSearchParams(state: ContractSearchState): URLSearchParams {
  const P = CONTRACT_URL_PARAMS;
  const params = new URLSearchParams();
  const q = state.q.trim();
  if (q) params.set(P.q, q);
  if (state.termsMode !== 'E') params.set(P.termsMode, state.termsMode.toLowerCase());
  state.states.forEach((value) => params.append(P.state, value));
  state.municipalityCodes.forEach((value) => params.append(P.municipality, value));
  state.agencyCnpjs.forEach((value) => params.append(P.agency, value));
  state.categories.forEach((value) => params.append(P.category, String(value)));
  state.supplierCnpjs.forEach((value) => params.append(P.supplier, value));
  if (state.minValue !== null) params.set(P.minValue, state.minValue);
  if (state.maxValue !== null) params.set(P.maxValue, state.maxValue);
  if (state.includeWithoutValue) params.set(P.includeWithoutValue, '1');
  if (state.publishedFrom) params.set(P.publishedFrom, state.publishedFrom);
  if (state.publishedTo) params.set(P.publishedTo, state.publishedTo);
  if (state.expiryFrom) params.set(P.expiryFrom, state.expiryFrom);
  if (state.expiryTo) params.set(P.expiryTo, state.expiryTo);
  if (state.favoritesOnly) params.set(P.favoritesOnly, '1');
  if (state.vigency !== defaultVigency(state.savedSearchId, state.favoritesOnly)) params.set(P.vigency, state.vigency);
  state.contractTypes.forEach((value) => params.append(P.contractType, String(value)));
  state.spheres.forEach((value) => params.append(P.sphere, value));
  if (state.number) params.set(P.number, state.number);
  if (state.contractYear !== null) params.set(P.contractYear, String(state.contractYear));
  if (state.savedSearchId !== null) params.set(P.savedSearch, String(state.savedSearchId));
  if (state.sort !== defaultContractSort(state.vigency)) params.set(P.sort, SORT_URL_VALUES[state.sort]);
  return params;
}

/** Estado → query de `GET /api/tenders/contracts`, sem a página (`withPaging`). Com busca salva, os critérios vêm dela. */
export function toContractApiQuery(state: ContractSearchState): string {
  const params = new URLSearchParams();
  if (state.savedSearchId !== null) {
    params.set('savedSearchId', String(state.savedSearchId));
  } else {
    const q = state.q.trim();
    if (q) {
      params.set('q', q);
      params.set('termsMode', state.termsMode);
    }
    state.states.forEach((value) => params.append('state', value));
    state.municipalityCodes.forEach((value) => params.append('municipalityCode', value));
    state.agencyCnpjs.forEach((value) => params.append('agencyCnpj', value));
    state.categories.forEach((value) => params.append('category', String(value)));
    state.supplierCnpjs.forEach((value) => params.append('supplierCnpj', value));
    if (state.minValue !== null) params.set('minValue', state.minValue);
    if (state.maxValue !== null) params.set('maxValue', state.maxValue);
    if (state.includeWithoutValue && (state.minValue !== null || state.maxValue !== null)) {
      params.set('includeWithoutValue', 'true');
    }
  }
  if (state.publishedFrom) params.set('publishedFrom', state.publishedFrom);
  if (state.publishedTo) params.set('publishedTo', state.publishedTo);
  if (state.expiryFrom) params.set('expiryFrom', state.expiryFrom);
  if (state.expiryTo) params.set('expiryTo', state.expiryTo);
  if (state.favoritesOnly) params.set('favoritesOnly', 'true');
  if (state.vigency !== 'vigentes') params.set('includeClosed', 'true');
  state.contractTypes.forEach((value) => params.append('contractType', String(value)));
  // A esfera é filtro da tela: vale também com uma busca salva aberta.
  state.spheres.forEach((value) => params.append('sphere', value));
  if (state.number) params.set('number', state.number);
  if (state.contractYear !== null) params.set('contractYear', String(state.contractYear));
  params.set('sort', state.sort);
  return params.toString();
}

/** Query da aba Contratos de Favoritos: todos os favoritos da pessoa, inclusive os vencidos, pelo vencimento. */
export function contractFavoritesApiQuery(): string {
  return toContractApiQuery({ ...DEFAULT_CONTRACT_SEARCH_STATE, favoritesOnly: true, vigency: 'vigentes', sort: 'expiryAsc' });
}

/** Ajusta a ordem padrão ao trocar a vigência. */
export function withContractFilters(state: ContractSearchState, changes: Partial<ContractSearchState>): ContractSearchState {
  const next = { ...state, ...changes };
  const followsDefault = changes.sort === undefined && state.sort === defaultContractSort(state.vigency);
  if (next.vigency !== state.vigency && followsDefault) {
    next.sort = defaultContractSort(next.vigency);
  }
  const keepsInterestSort = state.sort === 'relevance' && !state.q && changes.q === undefined;
  return { ...next, sort: sortFor(next.sort, Boolean(next.q.trim()) || keepsInterestSort, next.vigency) };
}

/** "Limpar tudo": filtros e busca salva saem; a ordenação fica. */
export function clearAllContractFilters(state: ContractSearchState): ContractSearchState {
  return withContractFilters(DEFAULT_CONTRACT_SEARCH_STATE, { sort: state.sort });
}

/** Interseção da vigência selecionada com o período de vencimento informado. */
export function contractVigencyDates(state: ContractSearchState, todayIso: string): Pick<ContractSearchState, 'expiryFrom' | 'expiryTo'> | null {
  let { expiryFrom, expiryTo } = state;
  if (state.vigency === 'encerrados') {
    const yesterday = addDaysToIsoDate(todayIso, -1);
    if (!expiryTo || expiryTo > yesterday) expiryTo = yesterday;
  }
  if (state.vigency === 'vigentes' && state.favoritesOnly && (!expiryFrom || expiryFrom < todayIso)) {
    expiryFrom = todayIso;
  }
  return expiryFrom && expiryTo && expiryFrom > expiryTo ? null : { expiryFrom, expiryTo };
}

/** Atalho "vence em até N dias": de hoje até hoje + N. */
export function expiryWithinDays(days: number, todayIso: string): Pick<ContractSearchState, 'expiryFrom' | 'expiryTo'> {
  return { expiryFrom: todayIso, expiryTo: addDaysToIsoDate(todayIso, days) };
}

/** Atalho em uso no vencimento, para destacar o botão; nenhum, null. */
export function activeExpiryShortcut(state: ContractSearchState, todayIso: string): number | null {
  return (
    EXPIRY_SHORTCUT_DAYS.find((days) => {
      const range = expiryWithinDays(days, todayIso);
      return state.expiryFrom === range.expiryFrom && state.expiryTo === range.expiryTo;
    }) ?? null
  );
}

/**
 * Anos da lista "Ano do contrato": do próximo até 6 anos atrás, do mais novo ao
 * mais antigo. Um ano escolhido fora da faixa (veio pela URL) entra na lista.
 */
export function contractYearOptions(todayIso: string, selected: number | null = null, history = false): number[] {
  const currentYear = Number(todayIso.slice(0, 4));
  const yearsBack = history ? Math.max(CONTRACT_YEARS_BACK, currentYear - MIN_PURCHASE_YEAR) : CONTRACT_YEARS_BACK;
  const years = Array.from({ length: yearsBack + 2 }, (_, index) => currentYear + 1 - index);
  return selected !== null && !years.includes(selected) ? [...years, selected].sort((a, b) => b - a) : years;
}

/** Dias de hoje até o vencimento (AAAA-MM-DD, dias de calendário); negativo = vencido. */
export function daysUntilExpiry(expiresOn: string, todayIso: string): number {
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000);
}

/** "Vence hoje", "Vence amanhã", "Vence em 45 dias", "Vencido" ou, sem vencimento, "Sem data de fim". */
export function expiryLabel(expiresOn: string | null, todayIso: string): string {
  if (expiresOn === null) return 'Sem data de fim';
  const days = daysUntilExpiry(expiresOn, todayIso);
  if (days < 0) return 'Vencido';
  if (days === 0) return 'Vence hoje';
  if (days === 1) return 'Vence amanhã';
  return `Vence em ${days.toLocaleString('pt-BR')} dias`;
}

export interface ContractFilterChip {
  key: string;
  label: string;
  /** Estado sem este filtro. */
  without: ContractSearchState;
}

/** Nomes para os chips; sem o nome, o chip mostra o código. */
export interface ContractChipLookups {
  municipalityName?: (code: string) => string | undefined;
  categoryName?: (id: number) => string | undefined;
  contractTypeName?: (id: number) => string | undefined;
  sphereName?: (code: string) => string | undefined;
  savedSearchName?: (id: number) => string | undefined;
}

/** Filtros ativos como chips removíveis; vazio quando a busca está no padrão. */
export function contractFilterChips(state: ContractSearchState, lookups: ContractChipLookups = {}): ContractFilterChip[] {
  const chips: ContractFilterChip[] = [];
  const add = (key: string, label: string, changes: Partial<ContractSearchState>) =>
    chips.push({ key, label, without: withContractFilters(state, changes) });

  if (state.savedSearchId !== null) {
    const name = lookups.savedSearchName?.(state.savedSearchId) ?? `nº ${state.savedSearchId}`;
    add('savedSearch', `Busca salva: ${name}`, { savedSearchId: null });
  }
  const q = state.q.trim();
  if (q) {
    const mode = state.termsMode === 'OU' ? ` (${TERMS_MODE_LABELS.OU.toLowerCase()})` : '';
    add('q', `Busca: "${q}"${mode}`, { q: '', termsMode: 'E' });
  }
  if (state.number) {
    add('number', `Número: ${state.number}`, { number: '' });
  }
  if (state.contractYear !== null) {
    add('contractYear', `Ano: ${state.contractYear}`, { contractYear: null });
  }
  state.states.forEach((value) =>
    add(`state:${value}`, `UF: ${value}`, { states: state.states.filter((item) => item !== value) }),
  );
  state.municipalityCodes.forEach((code) =>
    add(`municipality:${code}`, `Município: ${lookups.municipalityName?.(code) ?? code}`, {
      municipalityCodes: state.municipalityCodes.filter((item) => item !== code),
    }),
  );
  state.agencyCnpjs.forEach((cnpj) =>
    add(`agency:${cnpj}`, `Órgão: ${formatCnpj(cnpj)}`, { agencyCnpjs: state.agencyCnpjs.filter((item) => item !== cnpj) }),
  );
  state.categories.forEach((id) =>
    add(`category:${id}`, `Categoria: ${lookups.categoryName?.(id) ?? id}`, {
      categories: state.categories.filter((item) => item !== id),
    }),
  );
  state.supplierCnpjs.forEach((cnpj) =>
    add(`supplier:${cnpj}`, `Fornecedor: ${formatCnpj(cnpj)}`, { supplierCnpjs: state.supplierCnpjs.filter((item) => item !== cnpj) }),
  );
  const valueRange = valueRangeLabel(decimalToReais(state.minValue), decimalToReais(state.maxValue));
  if (valueRange) {
    const withoutValue = state.includeWithoutValue ? ', inclui sem valor' : '';
    add('value', `Valor: ${valueRange}${withoutValue}`, { minValue: null, maxValue: null, includeWithoutValue: false });
  }
  const published = dateRangeLabel(state.publishedFrom, state.publishedTo);
  if (published) {
    add('published', `Publicação: ${published}`, { publishedFrom: null, publishedTo: null });
  }
  const expiry = dateRangeLabel(state.expiryFrom, state.expiryTo);
  if (expiry) {
    add('expiry', `Vencimento: ${expiry}`, { expiryFrom: null, expiryTo: null });
  }
  if (state.favoritesOnly) {
    add('favoritesOnly', 'Só favoritos', { favoritesOnly: false });
  }
  state.contractTypes.forEach((id) =>
    add(`contractType:${id}`, `Tipo: ${lookups.contractTypeName?.(id) ?? id}`, {
      contractTypes: state.contractTypes.filter((item) => item !== id),
    }),
  );
  state.spheres.forEach((code) =>
    add(`sphere:${code}`, `Esfera: ${lookups.sphereName?.(code) ?? code}`, {
      spheres: state.spheres.filter((item) => item !== code),
    }),
  );
  if (state.vigency !== 'todos') {
    add('vigency', CONTRACT_VIGENCY_LABELS[state.vigency], { vigency: 'todos' });
  }
  return chips;
}
