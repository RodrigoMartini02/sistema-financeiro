import {
  GOVERNMENT_SPHERE_IDS,
  NOTICE_SORTS,
  TENDER_SITUATION_IDS,
  TRACKING_FILTER_NONE,
  TRACKING_FILTERS,
  type NoticeSort,
  type TrackingFilter,
} from '../types';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { normalizeSearchText } from '@ui/utils/text';
import { isCnpjFormat } from './cnpj';
import { addDaysToIsoDate, isValidIsoDate } from './dates';
import {
  TERMS_MODE_LABELS,
  TRACKING_FILTER_LABELS,
  dateRangeLabel,
  formatCnpj,
  valueRangeLabel,
} from './labels';
import { decimalToReais, isDecimalValue } from './money';
import { hasSearchText, uniqueSearchKeywords, type SearchText } from './searchKeywords';

// Estado da tela Editais (escopo, seção 9.4). Mora na URL, para o link ser
// compartilhável e o voltar do navegador funcionar; os valores padrão ficam
// fora dela. Daqui saem também a query da API e os chips dos filtros ativos.
// A página não fica no estado nem na URL: a lista tem rolagem infinita, e quem
// pede cada página acrescenta `page` e `perPage` à query (`withPaging`).

export const CLOSING_SHORTCUT_DAYS = [7, 15, 30] as const;

/**
 * Prazo mínimo padrão de Editais: só os editais que encerram a partir de hoje +
 * 3 dias, porque com menos não dá tempo de preparar a proposta. O filtro
 * "Incluir os que encerram em menos de 3 dias" traz os demais.
 */
export const MIN_DAYS_TO_CLOSE = 3;

export const PROPOSAL_STATUS_LABELS = {
  receiving: 'Recebendo propostas',
  closed: 'Prazo encerrado',
} as const;
export type NoticeProposalStatus = keyof typeof PROPOSAL_STATUS_LABELS;

/** "Número, processo ou controle PNCP": a API compara só os dígitos (migration 0079). */
export const MAX_NUMBER_LENGTH = 60;
export const MIN_PURCHASE_YEAR = 1900;
export const MAX_PURCHASE_YEAR = 2100;
/** Anos da lista: do próximo até tantos anos atrás. */
const PURCHASE_YEARS_BACK = 4;

export interface SearchState extends SearchText {
  states: string[];
  municipalityCodes: string[];
  agencyCnpjs: string[];
  modalities: number[];
  /** Decimal em texto, como a API recebe ("150000.50"); null = sem limite. */
  minValue: string | null;
  maxValue: string | null;
  /** Só vale com faixa de valor (regra do banco). */
  includeWithoutValue: boolean;
  publishedFrom: string | null;
  publishedTo: string | null;
  closingFrom: string | null;
  closingTo: string | null;
  /** Esfera do órgão (F, E, M, D); vazio = todas. Filtro da tela: vale também com busca salva aberta. */
  spheres: string[];
  /** Situação da contratação no PNCP (1 a 4); vazio = todas. Os abertos são os Divulgados: só muda o resultado com "Só editais abertos" desligado. */
  situations: number[];
  openOnly: boolean;
  proposalStatus: NoticeProposalStatus | null;
  /** Inclui os que encerram antes do prazo mínimo (hoje + MIN_DAYS_TO_CLOSE). */
  includeClosingSoon: boolean;
  trackingStatuses: TrackingFilter[];
  hideDiscarded: boolean;
  /** Só os editais que a pessoa favoritou. */
  favoritesOnly: boolean;
  /** Número da compra, processo ou controle PNCP, como digitado; vazio = sem filtro. */
  number: string;
  /** Ano da compra; null = qualquer ano. */
  purchaseYear: number | null;
  /** Resultados de uma busca salva: os critérios vêm dela, e os da tela ficam de fora. */
  savedSearchId: number | null;
  sort: NoticeSort;
}

export const DEFAULT_SEARCH_STATE: SearchState = {
  q: '',
  terms: [],
  termsMode: 'E',
  states: [],
  municipalityCodes: [],
  agencyCnpjs: [],
  modalities: [],
  minValue: null,
  maxValue: null,
  includeWithoutValue: false,
  publishedFrom: null,
  publishedTo: null,
  closingFrom: null,
  closingTo: null,
  spheres: [],
  situations: [],
  openOnly: false,
  proposalStatus: null,
  includeClosingSoon: false,
  trackingStatuses: [],
  hideDiscarded: true,
  favoritesOnly: false,
  number: '',
  purchaseYear: null,
  savedSearchId: null,
  sort: 'publishedDesc',
};

/** Parâmetros da URL de Editais, em português como o `?edital=`. */
export const SEARCH_URL_PARAMS = {
  q: 'q',
  term: 'termo',
  termsMode: 'modo',
  state: 'uf',
  municipality: 'municipio',
  agency: 'orgao',
  modality: 'modalidade',
  minValue: 'valorMin',
  maxValue: 'valorMax',
  includeWithoutValue: 'semValor',
  publishedFrom: 'publicacaoDe',
  publishedTo: 'publicacaoAte',
  closingFrom: 'encerramentoDe',
  closingTo: 'encerramentoAte',
  sphere: 'esfera',
  situation: 'situacao',
  proposalStatus: 'prazoPropostas',
  openOnly: 'abertos',
  includeClosingSoon: 'prazoCurto',
  tracking: 'acompanhamento',
  showDiscarded: 'descartados',
  favoritesOnly: 'favoritos',
  number: 'numero',
  purchaseYear: 'ano',
  savedSearch: 'busca',
  sort: 'ordem',
} as const;

/** Edital aberto no painel lateral de Editais. */
export const NOTICE_URL_PARAM = 'edital';
const SORT_URL_VALUES: Record<NoticeSort, string> = {
  closingAsc: 'prazo',
  publishedDesc: 'recentes',
  valueDesc: 'maior-valor',
  valueAsc: 'menor-valor',
  relevance: 'relevancia',
};

export const STATE_PATTERN = /^[A-Z]{2}$/;
export const MUNICIPALITY_PATTERN = /^\d{7}$/;
export function uniqueValid(values: string[], normalize: (value: string) => string, isValid: (value: string) => boolean): string[] {
  const result: string[] = [];
  for (const raw of values) {
    const value = normalize(raw.trim());
    if (isValid(value) && !result.includes(value)) {
      result.push(value);
    }
  }
  return result;
}

/** Número de busca válido: até MAX_NUMBER_LENGTH caracteres e ao menos um dígito. */
export function isValidNumberSearch(text: string): boolean {
  return text.length <= MAX_NUMBER_LENGTH && /\d/.test(text);
}

export function numberParam(text: string | null): string {
  const value = (text ?? '').trim();
  return isValidNumberSearch(value) ? value : '';
}

/** Referência inteira na barra de Editais, inclusive processos pontuados e números de um dígito. */
export function isNoticeNumberSearch(text: string): boolean {
  return isValidNumberSearch(text) &&
    /^(?:(?:edital|pregao(?: eletronico)?|processo(?: administrativo)?|pe|sei)\s+)?(?:n[.º°o]?\s*)?\d[\d./\s-]*$/u.test(normalizeSearchText(text));
}

function purchaseYearParam(text: string | null): number | null {
  if (!text || !/^\d{4}$/.test(text)) return null;
  const year = Number(text);
  return year >= MIN_PURCHASE_YEAR && year <= MAX_PURCHASE_YEAR ? year : null;
}

export function positiveInt(text: string | null): number | null {
  if (!text || !/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function dateParam(text: string | null): string | null {
  return text && isValidIsoDate(text) ? text : null;
}

/** Período com o início depois do fim: fica só o início. */
export function datePair(from: string | null, to: string | null): [string | null, string | null] {
  return from && to && from > to ? [from, null] : [from, to];
}

export function decimalParam(text: string | null): string | null {
  return text && isDecimalValue(text) ? text : null;
}

function defaultSort(openOnly: boolean): NoticeSort {
  return openOnly ? 'closingAsc' : DEFAULT_SEARCH_STATE.sort;
}

/** Busca sem texto não ordena por relevância (a API exige termos). */
function sortFor(sort: NoticeSort, hasTerms: boolean, openOnly: boolean): NoticeSort {
  return sort === 'relevance' && !hasTerms ? defaultSort(openOnly) : sort;
}

/** URL → estado. Valor inválido ou repetido fica de fora; os padrões preenchem o resto. */
export function parseSearchParams(params: URLSearchParams): SearchState {
  const P = SEARCH_URL_PARAMS;
  const savedSearchId = positiveInt(params.get(P.savedSearch));
  const rawProposalStatus = params.get(P.proposalStatus);
  const proposalStatus = rawProposalStatus === 'receiving' || rawProposalStatus === 'closed' ? rawProposalStatus : null;
  const includeClosingSoon = proposalStatus === null && params.get(P.includeClosingSoon) === '1';
  const openParam = params.get(P.openOnly);
  // Links existentes de buscas salvas e dos atalhos podiam omitir o recorte.
  const openOnly = proposalStatus === null && (openParam === '1' || (openParam !== '0' && (
    savedSearchId !== null || includeClosingSoon || params.get('minhasBuscas') === '1'
  )));
  const [publishedFrom, publishedTo] = datePair(dateParam(params.get(P.publishedFrom)), dateParam(params.get(P.publishedTo)));
  const [closingFrom, closingTo] = datePair(dateParam(params.get(P.closingFrom)), dateParam(params.get(P.closingTo)));
  const sortValue = params.get(P.sort);
  const sort = NOTICE_SORTS.find((option) => SORT_URL_VALUES[option] === sortValue) ?? defaultSort(openOnly);

  const minValue = decimalParam(params.get(P.minValue));
  const maxValue = decimalParam(params.get(P.maxValue));
  const criteria =
    savedSearchId !== null
      ? {}
      : {
          q: (params.get(P.q) ?? '').trim(),
          terms: uniqueSearchKeywords(params.getAll(P.term)),
          termsMode: params.get(P.termsMode)?.toUpperCase() === 'OU' ? ('OU' as const) : ('E' as const),
          states: uniqueValid(params.getAll(P.state), (value) => value.toUpperCase(), (value) => STATE_PATTERN.test(value)),
          municipalityCodes: uniqueValid(params.getAll(P.municipality), (value) => value, (value) => MUNICIPALITY_PATTERN.test(value)),
          agencyCnpjs: uniqueValid(params.getAll(P.agency), onlyDigits, isCnpjFormat),
          modalities: uniqueValid(params.getAll(P.modality), (value) => value, (value) => positiveInt(value) !== null).map(Number),
          minValue,
          maxValue: minValue !== null && maxValue !== null && Number(minValue) > Number(maxValue) ? null : maxValue,
          includeWithoutValue: params.get(P.includeWithoutValue) === '1',
        };

  const state: SearchState = {
    ...DEFAULT_SEARCH_STATE,
    ...criteria,
    publishedFrom,
    publishedTo,
    closingFrom,
    closingTo,
    spheres: uniqueValid(params.getAll(P.sphere), (value) => value.toUpperCase(), (value) => (GOVERNMENT_SPHERE_IDS as readonly string[]).includes(value)),
    // Com "só abertos" ligado só há editais Divulgados e a seção Situação fica desabilitada: o link que traz as duas coisas perde a situação.
    situations: openOnly
      ? []
      : uniqueValid(
          params.getAll(P.situation),
          (value) => value,
          (value) => /^\d+$/.test(value) && (TENDER_SITUATION_IDS as readonly number[]).includes(Number(value)),
        ).map(Number),
    openOnly,
    proposalStatus,
    includeClosingSoon,
    trackingStatuses: uniqueValid(
      params.getAll(P.tracking),
      (value) => value.toUpperCase(),
      (value) => (TRACKING_FILTERS as readonly string[]).includes(value),
    ) as TrackingFilter[],
    hideDiscarded: params.get(P.showDiscarded) !== '1',
    favoritesOnly: params.get(P.favoritesOnly) === '1',
    number: numberParam(params.get(P.number)),
    purchaseYear: purchaseYearParam(params.get(P.purchaseYear)),
    savedSearchId,
  };
  return { ...state, sort: sortFor(sort, hasSearchText(state), state.openOnly) };
}

/** Estado → URL, sem os valores padrão. */
export function toSearchParams(state: SearchState): URLSearchParams {
  const P = SEARCH_URL_PARAMS;
  const params = new URLSearchParams();
  const q = state.q.trim();
  if (q) params.set(P.q, q);
  state.terms.forEach((term) => params.append(P.term, term));
  if (state.termsMode !== 'E') params.set(P.termsMode, state.termsMode.toLowerCase());
  state.states.forEach((value) => params.append(P.state, value));
  state.municipalityCodes.forEach((value) => params.append(P.municipality, value));
  state.agencyCnpjs.forEach((value) => params.append(P.agency, value));
  state.modalities.forEach((value) => params.append(P.modality, String(value)));
  if (state.minValue !== null) params.set(P.minValue, state.minValue);
  if (state.maxValue !== null) params.set(P.maxValue, state.maxValue);
  if (state.includeWithoutValue) params.set(P.includeWithoutValue, '1');
  if (state.publishedFrom) params.set(P.publishedFrom, state.publishedFrom);
  if (state.publishedTo) params.set(P.publishedTo, state.publishedTo);
  if (state.closingFrom) params.set(P.closingFrom, state.closingFrom);
  if (state.closingTo) params.set(P.closingTo, state.closingTo);
  state.spheres.forEach((value) => params.append(P.sphere, value));
  state.situations.forEach((value) => params.append(P.situation, String(value)));
  if (state.proposalStatus) params.set(P.proposalStatus, state.proposalStatus);
  if (state.openOnly !== (state.savedSearchId !== null || state.includeClosingSoon)) {
    params.set(P.openOnly, state.openOnly ? '1' : '0');
  }
  if (state.includeClosingSoon) params.set(P.includeClosingSoon, '1');
  state.trackingStatuses.forEach((value) => params.append(P.tracking, value.toLowerCase()));
  if (!state.hideDiscarded) params.set(P.showDiscarded, '1');
  if (state.favoritesOnly) params.set(P.favoritesOnly, '1');
  if (state.number) params.set(P.number, state.number);
  if (state.purchaseYear !== null) params.set(P.purchaseYear, String(state.purchaseYear));
  if (state.savedSearchId !== null) params.set(P.savedSearch, String(state.savedSearchId));
  if (state.sort !== defaultSort(state.openOnly)) params.set(P.sort, SORT_URL_VALUES[state.sort]);
  return params;
}

/** Estado → query de `GET /api/tenders/notices`, sem a página (`withPaging`). Com busca salva, os critérios vêm dela. */
export function toApiQuery(state: SearchState): string {
  const params = new URLSearchParams();
  if (state.savedSearchId !== null) {
    params.set('savedSearchId', String(state.savedSearchId));
  } else {
    const q = state.q.trim();
    if (q) params.set('q', q);
    state.terms.forEach((term) => params.append('term', term));
    if (hasSearchText(state)) params.set('termsMode', state.termsMode);
    state.states.forEach((value) => params.append('state', value));
    state.municipalityCodes.forEach((value) => params.append('municipalityCode', value));
    state.agencyCnpjs.forEach((value) => params.append('agencyCnpj', value));
    state.modalities.forEach((value) => params.append('modality', String(value)));
    if (state.minValue !== null) params.set('minValue', state.minValue);
    if (state.maxValue !== null) params.set('maxValue', state.maxValue);
    if (state.includeWithoutValue && (state.minValue !== null || state.maxValue !== null)) {
      params.set('includeWithoutValue', 'true');
    }
  }
  if (state.publishedFrom) params.set('publishedFrom', state.publishedFrom);
  if (state.publishedTo) params.set('publishedTo', state.publishedTo);
  if (state.closingFrom) params.set('closingFrom', state.closingFrom);
  if (state.closingTo) params.set('closingTo', state.closingTo);
  // Esfera e situação são filtros da tela: valem também com uma busca salva aberta.
  state.spheres.forEach((value) => params.append('sphere', value));
  state.situations.forEach((value) => params.append('situation', String(value)));
  if (state.proposalStatus) params.set('proposalStatus', state.proposalStatus);
  params.set('openOnly', String(state.openOnly));
  state.trackingStatuses.forEach((value) => params.append('trackingStatus', value));
  params.set('hideDiscarded', String(state.hideDiscarded));
  if (state.favoritesOnly) params.set('favoritesOnly', 'true');
  if (state.number) params.set('number', state.number);
  if (state.purchaseYear !== null) params.set('purchaseYear', String(state.purchaseYear));
  params.set('sort', state.sort);
  return params.toString();
}

/**
 * Query da tela Favoritos: todos os favoritos da pessoa, inclusive os
 * encerrados e os descartados, pelo prazo de encerramento.
 */
export function favoritesApiQuery(): string {
  return toApiQuery({ ...DEFAULT_SEARCH_STATE, openOnly: false, hideDiscarded: false, favoritesOnly: true, sort: 'closingAsc' });
}

/**
 * Muda filtros. A relevância exige texto, e o recorte de abertos já restringe
 * a situação a Divulgada.
 */
export function withFilters(state: SearchState, changes: Partial<SearchState>): SearchState {
  const next = { ...state, ...changes };
  return { ...next, sort: sortFor(next.sort, hasSearchText(next), next.openOnly), situations: next.openOnly ? [] : next.situations };
}

/** "Limpar tudo": filtros e busca salva saem; a ordenação fica. */
export function clearAllFilters(state: SearchState): SearchState {
  return withFilters(DEFAULT_SEARCH_STATE, { sort: state.sort });
}

/** Primeiro dia de encerramento que aparece por padrão: hoje + MIN_DAYS_TO_CLOSE (AAAA-MM-DD). */
export function minimumClosingDate(todayIso: string): string {
  return addDaysToIsoDate(todayIso, MIN_DAYS_TO_CLOSE);
}

/**
 * O prazo mínimo vale na busca de editais abertos com o filtro desligado. Não
 * vale com filtro de acompanhados (Analisar, Vou participar ou Descartado), com
 * "Só favoritos" nem com número: aí a pessoa procura os seus ou um edital
 * certo, inclusive os urgentes. Também não vale com um período de encerramento
 * que termina antes do mínimo (aí vale o período escolhido).
 */
export function appliesMinimumDeadline(state: SearchState, todayIso: string): boolean {
  if (!state.openOnly || state.proposalStatus || state.includeClosingSoon || state.favoritesOnly || state.number !== '') {
    return false;
  }
  if (state.trackingStatuses.some((status) => status !== TRACKING_FILTER_NONE)) {
    return false;
  }
  return state.closingTo === null || state.closingTo >= minimumClosingDate(todayIso);
}

/** Estado enviado à API: com o prazo mínimo, o início do encerramento sobe para hoje + 3 dias. */
export function withMinimumDeadline(state: SearchState, todayIso: string): SearchState {
  if (!appliesMinimumDeadline(state, todayIso)) {
    return state;
  }
  const minimum = minimumClosingDate(todayIso);
  return state.closingFrom !== null && state.closingFrom >= minimum ? state : { ...state, closingFrom: minimum };
}

/**
 * Anos da lista "Ano da compra": do próximo até 4 anos atrás, do mais novo ao
 * mais antigo. Um ano escolhido fora da faixa (veio pela URL) entra na lista.
 */
export function purchaseYearOptions(todayIso: string, selected: number | null = null, history = false): number[] {
  const currentYear = Number(todayIso.slice(0, 4));
  const yearsBack = history ? Math.max(PURCHASE_YEARS_BACK, currentYear - MIN_PURCHASE_YEAR) : PURCHASE_YEARS_BACK;
  const years = Array.from({ length: yearsBack + 2 }, (_, index) => currentYear + 1 - index);
  return selected !== null && !years.includes(selected) ? [...years, selected].sort((a, b) => b - a) : years;
}

/** Atalho "próximos N dias" do encerramento: de hoje até hoje + N. */
export function closingWithinDays(days: number, todayIso: string): Pick<SearchState, 'closingFrom' | 'closingTo'> {
  return { closingFrom: todayIso, closingTo: addDaysToIsoDate(todayIso, days) };
}

/** Atalho em uso no encerramento, para destacar o botão; nenhum, null. */
export function activeClosingShortcut(state: SearchState, todayIso: string): number | null {
  return (
    CLOSING_SHORTCUT_DAYS.find((days) => {
      const range = closingWithinDays(days, todayIso);
      return state.closingFrom === range.closingFrom && state.closingTo === range.closingTo;
    }) ?? null
  );
}

export interface FilterChip {
  key: string;
  label: string;
  /** Estado sem este filtro. */
  without: SearchState;
}

/** Nomes para os chips; sem o nome, o chip mostra o código. */
export interface ChipLookups {
  municipalityName?: (code: string) => string | undefined;
  modalityName?: (id: number) => string | undefined;
  sphereName?: (code: string) => string | undefined;
  situationName?: (id: number) => string | undefined;
  savedSearchName?: (id: number) => string | undefined;
}

/** Filtros ativos como chips removíveis; vazio quando a busca está no padrão. */
export function filterChips(state: SearchState, lookups: ChipLookups = {}): FilterChip[] {
  const chips: FilterChip[] = [];
  const add = (key: string, label: string, changes: Partial<SearchState>) =>
    chips.push({ key, label, without: withFilters(state, changes) });

  if (state.savedSearchId !== null) {
    const name = lookups.savedSearchName?.(state.savedSearchId) ?? `nº ${state.savedSearchId}`;
    add('savedSearch', `Busca salva: ${name}`, { savedSearchId: null });
  }
  const q = state.q.trim();
  if (q && state.terms.length === 0) {
    const mode = state.termsMode === 'OU' ? ` (${TERMS_MODE_LABELS.OU.toLowerCase()})` : '';
    add('q', `Busca: "${q}"${mode}`, { q: '', terms: [], termsMode: 'E' });
  }
  if (state.number) {
    add('number', `Número: ${state.number}`, { number: '' });
  }
  if (state.purchaseYear !== null) {
    add('purchaseYear', `Ano: ${state.purchaseYear}`, { purchaseYear: null });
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
  state.modalities.forEach((id) =>
    add(`modality:${id}`, `Modalidade: ${lookups.modalityName?.(id) ?? id}`, {
      modalities: state.modalities.filter((item) => item !== id),
    }),
  );
  state.spheres.forEach((code) =>
    add(`sphere:${code}`, `Esfera: ${lookups.sphereName?.(code) ?? code}`, {
      spheres: state.spheres.filter((item) => item !== code),
    }),
  );
  state.situations.forEach((id) =>
    add(`situation:${id}`, `Situação: ${lookups.situationName?.(id) ?? id}`, {
      situations: state.situations.filter((item) => item !== id),
    }),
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
  const closing = dateRangeLabel(state.closingFrom, state.closingTo);
  if (closing) {
    add('closing', `Encerramento: ${closing}`, { closingFrom: null, closingTo: null });
  }
  if (state.openOnly) {
    add('openOnly', 'Só editais abertos', { openOnly: false });
  }
  if (state.proposalStatus) {
    add('proposalStatus', PROPOSAL_STATUS_LABELS[state.proposalStatus], { proposalStatus: null });
  }
  if (state.includeClosingSoon) {
    add('includeClosingSoon', `Inclui os que encerram em menos de ${MIN_DAYS_TO_CLOSE} dias`, { includeClosingSoon: false });
  }
  const pipelineStages = TRACKING_FILTERS.filter((status) => status !== TRACKING_FILTER_NONE);
  const allPipelineStages = state.trackingStatuses.length === pipelineStages.length &&
    pipelineStages.every((status) => state.trackingStatuses.includes(status));
  if (allPipelineStages) {
    add('pipeline', 'Em Meus editais', { trackingStatuses: [] });
  } else {
    state.trackingStatuses.forEach((status) =>
      add(`tracking:${status}`, `Acompanhamento: ${TRACKING_FILTER_LABELS[status]}`, {
        trackingStatuses: state.trackingStatuses.filter((item) => item !== status),
      }),
    );
  }
  if (!state.hideDiscarded) {
    add('showDiscarded', 'Mostra descartados', { hideDiscarded: true });
  }
  if (state.favoritesOnly) {
    add('favoritesOnly', 'Só favoritos', { favoritesOnly: false });
  }
  return chips;
}
