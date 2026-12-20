import { and, asc, count, desc, eq, exists, gte, lt, lte, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { publicPncpLink } from '../pncpEndpoints';
import { alias } from 'drizzle-orm/pg-core';
import { noticeCoverageCondition, type TenderReadScope } from '../config/coverage';
import type { TendersDb } from '../collector/database';
import { addCalendarDays } from '../collector/dates';
import { tenderFavorites, tenderNotices, tenderNoticeSourceRefs, tenderTrackings } from '../db/schema';
import {
  TENDER_SITUATIONS,
  TRACKING_STATUSES,
  TRACKING_FILTER_NONE,
  type NoticeSort,
  type SearchTermsMode,
  type TrackingFilter,
  type TrackingStatus,
} from '../domains';
import { toBrasiliaIso } from './dates';
import { ownNewSearchMatch } from './savedSearchMatches';
import { interactiveTermForms, type SearchNumberReference } from './searchText';
import { untimedRead, type MeasureRead } from '../utils/serverTiming';
import { pageLookahead, paginationTotals, type ListRead } from '../utils/listRead';

const SITUATION_NAMES = new Map<number, string>(TENDER_SITUATIONS.map((situation) => [situation.id, situation.name]));

/** Nome da situação para a tela (`TENDER_SITUATIONS`); situação fora da lista fica com o nome gravado. */
export function noticeSituationLabel(id: number | null, storedName: string | null): string | null {
  return (id !== null ? SITUATION_NAMES.get(id) : undefined) ?? storedName;
}

// Busca de editais da tela. Os critérios em comum com a busca salva passam
// pelas funções do banco (migration 0076): licitacoes.fn_edital_atende_criterios
// e licitacoes.fn_edital_aberto, as mesmas que formam licitacoes.fn_edital_bate.
// Assim a busca da tela e a busca salva dão o mesmo resultado por construção.

/** Critérios que a busca da tela e a busca salva têm em comum. */
export interface NoticeCriteria {
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  modalities: number[];
  /** Decimal em texto (ex.: "150000.50"); null = sem limite. */
  minValue: string | null;
  maxValue: string | null;
  includeWithoutValue: boolean;
  /** null = SRP indiferente. */
  priceRegistration: boolean | null;
}

export const EMPTY_CRITERIA: NoticeCriteria = {
  terms: [],
  termsMode: 'E',
  excludedTerms: [],
  states: [],
  cityIbgeCodes: [],
  agencyCnpjs: [],
  modalities: [],
  minValue: null,
  maxValue: null,
  includeWithoutValue: false,
  priceRegistration: null,
};

/** Filtros da tela, além dos critérios. Datas em AAAA-MM-DD (dias de Brasília). */
export interface NoticeSearchFilters {
  criteria: NoticeCriteria;
  publishedFrom: string | null;
  publishedTo: string | null;
  closingFrom: string | null;
  closingTo: string | null;
  /** Esfera do órgão (`GOVERNMENT_SPHERES`), em maiúsculas; vazio = todas. Filtro da tela: fica fora da busca salva. */
  spheres: string[];
  /** Situação da contratação no PNCP (`TENDER_SITUATIONS`); vazio = todas. Filtro da tela: fica fora da busca salva. */
  situations: number[];
  openOnly: boolean;
  trackingStatuses: TrackingFilter[];
  hideDiscarded: boolean;
  /** Só os favoritos de quem busca (migration 0078). */
  favoritesOnly: boolean;
  newInMySearches?: boolean;
  expandPositiveTerms?: boolean;
  /** Grupos de dígitos do "Número, processo ou controle PNCP" (`numberGroupsOf`); vazio = sem filtro. */
  numberGroups: string[];
  numberReference?: SearchNumberReference;
  /** Ano da compra no PNCP; null = qualquer ano. */
  purchaseYear: number | null;
  sort: NoticeSort;
  page: number;
  perPage: number;
}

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
  /** Favorito de quem busca (cada pessoa tem os seus). */
  isFavorite: boolean;
  /** Trecho do objeto com os termos entre << e >>; null sem termos de busca. */
  highlightedExcerpt: string | null;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export type ListResponse<T> = Omit<Paginated<T>, 'total' | 'totalPages'> &
  Partial<Pick<Paginated<T>, 'total' | 'totalPages'>> & { hasNext?: boolean };

/** Edital da busca, com o apelido `e` usado nas chamadas às funções do banco. */
export const searchedNotice = alias(tenderNotices, 'e');
const noticeRow = sql.identifier('e');
/** Acompanhamento do edital na conta da requisição (left join). */
const accountTracking = alias(tenderTrackings, 't');

const BRASILIA_TIME_ZONE = 'America/Sao_Paulo';
const HEADLINE_OPTIONS = 'StartSel=<<, StopSel=>>, MinWords=15, MaxWords=35, MaxFragments=2, FragmentDelimiter=" … "';

/** Consulta de texto pelos termos (com singular e plural); NULL quando não há termos. */
export function termsQuery(terms: string[], mode: SearchTermsMode, expandPositiveTerms = false): SQL {
  if (terms.length === 0) {
    return sql`NULL::tsquery`;
  }
  const postgresQuery = (group: string[], groupMode: SearchTermsMode) =>
    sql`licitacoes.fn_tsquery_termos(${sql.param(group)}::text[], ${groupMode})`;
  if (!expandPositiveTerms) return postgresQuery(terms, mode);

  const groups = terms.map(interactiveTermForms);
  if (groups.every((group) => group.length === 1)) return postgresQuery(terms, mode);
  if (mode === 'OU') return postgresQuery([...new Set(groups.flat())], mode);
  // Cada flexão é alternativa do mesmo termo, inclusive numa consulta em modo E.
  return sql`(${sql.join(groups.map((group) => postgresQuery(group, 'OU')), sql` && `)})`;
}

/** Critérios da busca, pela mesma função do banco que a busca salva usa. */
export function criteriaCondition(criteria: NoticeCriteria, query = termsQuery(criteria.terms, criteria.termsMode)): SQL {
  return sql`licitacoes.fn_edital_atende_criterios(
    ${noticeRow},
    ${query},
    ${termsQuery(criteria.excludedTerms, 'OU')},
    ${sql.param(criteria.states)}::bpchar[],
    ${sql.param(criteria.cityIbgeCodes)}::text[],
    ${sql.param(criteria.agencyCnpjs)}::text[],
    ${sql.param(criteria.modalities)}::smallint[],
    ${criteria.minValue}::numeric,
    ${criteria.maxValue}::numeric,
    ${criteria.includeWithoutValue}::boolean,
    ${criteria.priceRegistration}::boolean)`;
}

/** Edital ainda recebendo proposta (prazo não vencido e situação 1). */
export const openCondition = sql`licitacoes.fn_edital_aberto(${noticeRow})`;

export function startOfBrasiliaDay(date: string): SQL {
  return sql`(${date}::date)::timestamp AT TIME ZONE ${BRASILIA_TIME_ZONE}`;
}

function startOfNextBrasiliaDay(date: string): SQL {
  return sql`(${date}::date + 1)::timestamp AT TIME ZONE ${BRASILIA_TIME_ZONE}`;
}

/**
 * Grupos de dígitos do número digitado, sem os zeros à esquerda e sem repetir
 * ("PE 352/2026" vira ["352", "2026"]), pela mesma regra de licitacoes.fn_grupos_digitos.
 */
export function numberGroupsOf(text: string): string[] {
  const groups = (text.match(/\d+/g) ?? []).map((group) => group.replace(/^0+/, '') || '0');
  return [...new Set(groups)];
}

// As mesmas expressões dos índices da migration 0079, para o banco usá-los:
// mudar uma exige mudar a outra.
const PURCHASE_NUMBER_GROUPS = sql`licitacoes.fn_grupos_digitos(coalesce(${searchedNotice.purchaseNumber}, '') || ' ' || coalesce(${searchedNotice.purchaseYear}::text, ''))`;
const PROCESS_NUMBER_GROUPS = sql`licitacoes.fn_grupos_digitos(coalesce(${searchedNotice.processNumber}, '') || ' ' || coalesce(${searchedNotice.purchaseYear}::text, ''))`;
const NUMBER_FIELD_GROUPS = {
  number: [PURCHASE_NUMBER_GROUPS],
  process: [PROCESS_NUMBER_GROUPS],
  numberOrProcess: [PURCHASE_NUMBER_GROUPS, PROCESS_NUMBER_GROUPS],
  legacy: [PURCHASE_NUMBER_GROUPS, PROCESS_NUMBER_GROUPS, sql`licitacoes.fn_grupos_digitos(${searchedNotice.pncpControlNumber})`],
};

/** Todos os grupos num mesmo campo: número da compra + ano, processo + ano ou controle PNCP. */
function numberCondition(groups: string[], reference: SearchNumberReference | undefined): SQL {
  if (reference?.field === 'control') return eq(searchedNotice.pncpControlNumber, reference.value);
  const matches = NUMBER_FIELD_GROUPS[reference?.field ?? 'legacy'].map((field) => sql`${field} @> ${sql.param(groups)}::text[]`);
  return sql`(${sql.join(matches, sql` OR `)})`;
}

export async function listNoticePurchaseReferences(
  db: TendersDb, groups: string[], year: number | null, criteria: { states: string[]; cityIbgeCodes: string[]; agencyCnpjs: string[] },
): Promise<string[]> {
  const noticeConditions = and(
    sql`${PURCHASE_NUMBER_GROUPS} @> ${sql.param(groups)}::text[]`,
    year === null ? undefined : eq(searchedNotice.purchaseYear, year),
    criteria.states.length ? inArray(searchedNotice.state, criteria.states) : undefined,
    criteria.cityIbgeCodes.length ? inArray(searchedNotice.cityIbgeCode, criteria.cityIbgeCodes) : undefined,
    criteria.agencyCnpjs.length ? inArray(searchedNotice.agencyCnpj, criteria.agencyCnpjs) : undefined,
  );
  const rows = await db.select({
    control: searchedNotice.pncpControlNumber, source: tenderNoticeSourceRefs.source, id: tenderNoticeSourceRefs.nativeId,
  }).from(searchedNotice).leftJoin(tenderNoticeSourceRefs, eq(tenderNoticeSourceRefs.noticeId, searchedNotice.id))
    .where(noticeConditions);
  return [...new Set(rows.flatMap(({ control, source, id }) =>
    [...(control ? [control] : []), ...(source && id ? [`${source}:${id}`] : [])]))];
}

/** Conta e pessoa da busca: o acompanhamento é da conta, o favorito é da pessoa. */
export interface SearchRequester {
  accountId: number;
  userId: number;
}

/** O edital da busca (`e`) é favorito de quem busca. */
function favoriteOf(db: TendersDb, requester: SearchRequester): SQL {
  return exists(
    db
      .select({ found: sql`1` })
      .from(tenderFavorites)
      .where(
        and(
          eq(tenderFavorites.accountId, requester.accountId),
          eq(tenderFavorites.userId, requester.userId),
          eq(tenderFavorites.noticeId, searchedNotice.id),
        ),
      ),
  );
}

function filterConditions(filters: NoticeSearchFilters, favorite: SQL, query: SQL): SQL[] {
  const tracking = accountTracking;
  const conditions: SQL[] = [criteriaCondition(filters.criteria, query)];
  if (filters.openOnly) {
    conditions.push(openCondition);
  }
  if (filters.favoritesOnly) {
    conditions.push(favorite);
  }
  if (filters.numberGroups.length > 0) {
    conditions.push(numberCondition(filters.numberGroups, filters.numberReference));
  }
  if (filters.purchaseYear !== null) {
    conditions.push(eq(searchedNotice.purchaseYear, filters.purchaseYear));
  }
  if (filters.spheres.length > 0) {
    // Em maiúsculas dos dois lados, como o Dashboard agrupa a esfera; sem esfera (nula), o edital fica de fora.
    conditions.push(sql`upper(btrim(${searchedNotice.governmentSphere})) IN (${sql.join(filters.spheres.map((sphere) => sql`${sphere}`), sql`, `)})`);
  }
  if (filters.situations.length > 0) {
    conditions.push(inArray(searchedNotice.situationId, filters.situations));
  }
  if (filters.publishedFrom) {
    conditions.push(sql`${searchedNotice.publishedAt} >= ${startOfBrasiliaDay(filters.publishedFrom)}`);
  }
  if (filters.publishedTo) {
    conditions.push(sql`${searchedNotice.publishedAt} < ${startOfNextBrasiliaDay(filters.publishedTo)}`);
  }
  if (filters.closingFrom) {
    conditions.push(sql`${searchedNotice.proposalClosesAt} >= ${startOfBrasiliaDay(filters.closingFrom)}`);
  }
  if (filters.closingTo) {
    conditions.push(sql`${searchedNotice.proposalClosesAt} < ${startOfNextBrasiliaDay(filters.closingTo)}`);
  }

  const statuses = filters.trackingStatuses.filter((status): status is TrackingStatus => status !== TRACKING_FILTER_NONE);
  const wantsUntracked = filters.trackingStatuses.includes(TRACKING_FILTER_NONE);
  const trackingFilter = or(
    statuses.length > 0 ? inArray(tracking.status, statuses) : undefined,
    statuses.includes('INTERESSE') ? and(isNull(tracking.status), favorite) : undefined,
    wantsUntracked ? isNull(tracking.status) : undefined,
  );
  if (trackingFilter) {
    conditions.push(trackingFilter);
  }
  // Pedir os descartados explicitamente vence o "ocultar descartados".
  if (filters.hideDiscarded && !statuses.includes('DESCARTADO')) {
    const notDiscarded = or(isNull(tracking.status), ne(tracking.status, 'DESCARTADO'));
    if (notDiscarded) {
      conditions.push(notDiscarded);
    }
  }
  return conditions;
}

function sortOrder(sort: NoticeSort, consulta: SQL): SQL[] {
  const tieBreak = asc(searchedNotice.id);
  switch (sort) {
    case 'publishedDesc':
      return [sql`${searchedNotice.publishedAt} DESC NULLS LAST`, tieBreak];
    case 'valueDesc':
      return [sql`${searchedNotice.estimatedTotalValue} DESC NULLS LAST`, tieBreak];
    case 'valueAsc':
      return [sql`${searchedNotice.estimatedTotalValue} ASC NULLS LAST`, tieBreak];
    case 'relevance':
      return [sql`ts_rank_cd(${searchedNotice.searchVector}, ${consulta}) DESC`, tieBreak];
    case 'closingAsc':
      return [sql`${searchedNotice.proposalClosesAt} ASC NULLS LAST`, tieBreak];
  }
}

const noticeListFields = {
  id: searchedNotice.id,
  pncpControlNumber: searchedNotice.pncpControlNumber,
  procurementObject: searchedNotice.procurementObject,
  agencyCnpj: searchedNotice.agencyCnpj,
  agencyName: searchedNotice.agencyName,
  state: searchedNotice.state,
  cityName: searchedNotice.cityName,
  cityIbgeCode: searchedNotice.cityIbgeCode,
  modalityId: searchedNotice.modalityId,
  modalityName: searchedNotice.modalityName,
  situationId: searchedNotice.situationId,
  situationName: searchedNotice.situationName,
  isPriceRegistration: searchedNotice.isPriceRegistration,
  estimatedTotalValue: searchedNotice.estimatedTotalValue,
  publishedAt: searchedNotice.publishedAt,
  proposalOpensAt: searchedNotice.proposalOpensAt,
  proposalClosesAt: searchedNotice.proposalClosesAt,
  pncpLink: searchedNotice.pncpLink,
  sourceSystemLink: searchedNotice.sourceSystemLink,
};

type NoticeListRow = Omit<NoticeListItem, 'tracking' | 'estimatedTotalValue' | 'highlightedExcerpt'> & {
  estimatedTotalValue: string | null;
  trackingStatus: TrackingStatus | null;
  trackingUpdatedAt: string | null;
  highlightedExcerpt?: string | null;
};

function toNoticeListItem({ trackingStatus, trackingUpdatedAt, ...row }: NoticeListRow): NoticeListItem {
  return {
    ...row,
    situationName: noticeSituationLabel(row.situationId, row.situationName),
    state: row.state?.trim() ?? null,
    estimatedTotalValue: row.estimatedTotalValue === null ? null : Number(row.estimatedTotalValue),
    publishedAt: toBrasiliaIso(row.publishedAt),
    proposalOpensAt: toBrasiliaIso(row.proposalOpensAt),
    proposalClosesAt: toBrasiliaIso(row.proposalClosesAt),
    pncpLink: publicPncpLink(row.pncpLink),
    tracking: trackingStatus ? { status: trackingStatus, updatedAt: toBrasiliaIso(trackingUpdatedAt) } : null,
    isFavorite: row.isFavorite === true,
    highlightedExcerpt: row.highlightedExcerpt ?? null,
  };
}

const TRACKING_BOARD_LIMIT = 100;
const DEADLINE_STAGES: TrackingStatus[] = ['INTERESSE', 'ANALISAR', 'PARTICIPAR'];

interface TrackingBoardColumn {
  status: TrackingStatus;
  items: NoticeListItem[];
  total: number;
}

export async function readTrackingBoard(
  db: TendersDb, requester: SearchRequester, coverage: TenderReadScope | undefined, deadlineStart: string | null,
): Promise<TrackingBoardColumn[]> {
  const stages = deadlineStart ? DEADLINE_STAGES : TRACKING_STATUSES;
  const tracked = db.select({
    noticeId: tenderTrackings.noticeId,
    stage: tenderTrackings.status,
    updatedAt: sql<string | null>`${tenderTrackings.updatedAt}`.as('tracking_updated_at'),
  }).from(tenderTrackings).where(and(
    eq(tenderTrackings.accountId, requester.accountId),
    deadlineStart ? inArray(tenderTrackings.status, DEADLINE_STAGES) : undefined,
  ));
  const untrackedFavorites = db.select({
    noticeId: tenderFavorites.noticeId,
    stage: sql<TrackingStatus>`'INTERESSE'::varchar`,
    updatedAt: sql<string | null>`NULL::timestamptz`,
  }).from(tenderFavorites)
    .leftJoin(accountTracking, and(
      eq(accountTracking.accountId, requester.accountId),
      eq(accountTracking.noticeId, tenderFavorites.noticeId),
    ))
    .where(and(
      eq(tenderFavorites.accountId, requester.accountId),
      eq(tenderFavorites.userId, requester.userId),
      isNull(accountTracking.noticeId),
    ));
  const entries = db.$with('board_entries').as(tracked.unionAll(untrackedFavorites));
  const order = sql`${searchedNotice.proposalClosesAt} ASC NULLS LAST, ${searchedNotice.id} ASC`;
  const ranked = db.$with('board_ranked').as(db.select({
    noticeId: entries.noticeId,
    stage: entries.stage,
    updatedAt: entries.updatedAt,
    position: sql<number>`row_number() OVER (PARTITION BY ${entries.stage} ORDER BY ${order})`.as('stage_position'),
    total: sql<number>`count(*) OVER (PARTITION BY ${entries.stage})`.mapWith(Number).as('stage_total'),
  }).from(entries)
    .innerJoin(searchedNotice, eq(searchedNotice.id, entries.noticeId))
    .where(and(
      noticeCoverageCondition(coverage, searchedNotice.governmentSphere),
      deadlineStart ? and(
        openCondition,
        gte(searchedNotice.proposalClosesAt, startOfBrasiliaDay(deadlineStart)),
        lt(searchedNotice.proposalClosesAt, startOfBrasiliaDay(addCalendarDays(deadlineStart, 7))),
      ) : undefined,
    )));
  const rows = await db.with(entries, ranked).select({
    ...noticeListFields,
    stage: ranked.stage,
    total: ranked.total,
    trackingStatus: sql<TrackingStatus | null>`CASE WHEN ${ranked.updatedAt} IS NOT NULL THEN ${ranked.stage} END`,
    trackingUpdatedAt: ranked.updatedAt,
    isFavorite: sql<boolean>`${favoriteOf(db, requester)}`,
  }).from(ranked)
    .innerJoin(searchedNotice, eq(searchedNotice.id, ranked.noticeId))
    .where(lte(ranked.position, TRACKING_BOARD_LIMIT))
    .orderBy(ranked.stage, ranked.position);

  const columns = new Map<TrackingStatus, TrackingBoardColumn>(
    stages.map((status) => [status, { status, items: [], total: 0 }]),
  );
  for (const { stage, total, ...row } of rows) {
    const column = columns.get(stage);
    if (!column) continue;
    column.total = total;
    column.items.push(toNoticeListItem(row));
  }
  return [...columns.values()];
}

/** Busca paginada da tela, com o acompanhamento da conta e o favorito da pessoa em cada edital. */
export function searchNotices(
  db: TendersDb, requester: SearchRequester, filters: NoticeSearchFilters, coverage?: TenderReadScope, measure?: MeasureRead,
): Promise<Paginated<NoticeListItem>>;
export function searchNotices(
  db: TendersDb, requester: SearchRequester, filters: NoticeSearchFilters, coverage: TenderReadScope | undefined,
  measure: MeasureRead, read: ListRead,
): Promise<ListResponse<NoticeListItem>>;
export async function searchNotices(
  db: TendersDb,
  requester: SearchRequester,
  filters: NoticeSearchFilters,
  coverage?: TenderReadScope,
  measure: MeasureRead = untimedRead,
  read: ListRead = 'full',
): Promise<ListResponse<NoticeListItem>> {
  const tracking = accountTracking;
  const trackingOfAccount = and(eq(tracking.noticeId, searchedNotice.id), eq(tracking.accountId, requester.accountId));
  const favorite = favoriteOf(db, requester);
  const consulta = termsQuery(filters.criteria.terms, filters.criteria.termsMode, filters.expandPositiveTerms);
  const where = and(noticeCoverageCondition(coverage, searchedNotice.governmentSphere), ...filterConditions(filters, favorite, consulta),
    filters.newInMySearches ? ownNewSearchMatch({ ...requester, onlyActive: true }) : undefined);
  const excerpt =
    filters.criteria.terms.length > 0
      ? sql<string | null>`ts_headline('licitacoes.pt_unaccent', ${searchedNotice.procurementObject}, ${consulta}, ${HEADLINE_OPTIONS})`
      : sql<string | null>`NULL`;

  const { page, perPage } = filters;
  const readTotal = async () => {
    const [result] = await db.select({ total: count() }).from(searchedNotice).leftJoin(tracking, trackingOfAccount).where(where);
    return result?.total ?? 0;
  };
  if (read === 'total') {
    const total = await measure('total', readTotal);
    return { items: [], page, perPage, ...paginationTotals(total, perPage) };
  }

  const selectRows = (condition: SQL | undefined, order: SQL[], limit: number, offset: number) => db
      .select({
        ...noticeListFields,
        trackingStatus: tracking.status,
        trackingUpdatedAt: tracking.updatedAt,
        isFavorite: sql<boolean>`${favorite}`,
        highlightedExcerpt: excerpt,
      })
      .from(searchedNotice)
      .leftJoin(tracking, trackingOfAccount)
      .where(condition)
      .orderBy(...order)
      .limit(limit)
      .offset(offset);
  const readRows = async () => {
    const limit = read === 'page' ? perPage + 1 : perPage;
    if (read !== 'page' || page !== 1 || filters.sort !== 'publishedDesc') {
      return selectRows(where, sortOrder(filters.sort, consulta), limit, (page - 1) * perPage);
    }
    // Os editais sem data vêm por último. A primeira leitura pode usar a ordem do índice de publicação.
    const published = await selectRows(and(where, isNotNull(searchedNotice.publishedAt)),
      [desc(searchedNotice.publishedAt), asc(searchedNotice.id)], limit, 0);
    if (published.length === limit || filters.publishedFrom || filters.publishedTo) return published;
    return selectRows(where, sortOrder(filters.sort, consulta), limit, 0);
  };
  const [rows, exact] = await Promise.all([
    measure('page', readRows),
    read === 'full' ? measure('total', readTotal) : undefined,
  ]);

  const lookahead = read === 'page' ? pageLookahead(rows.length, page, perPage) : undefined;
  return {
    items: rows.slice(0, perPage).map(toNoticeListItem),
    page,
    perPage,
    ...paginationTotals(exact ?? lookahead?.total, perPage),
    ...(lookahead ? { hasNext: lookahead.hasNext } : {}),
  };
}

/** Filtros para contar e listar só pelos critérios (prévia e "abertos que batem"): abertos, sem filtro de acompanhamento. */
export function criteriaOnlyFilters(criteria: NoticeCriteria, perPage: number): NoticeSearchFilters {
  return {
    criteria,
    publishedFrom: null,
    publishedTo: null,
    closingFrom: null,
    closingTo: null,
    spheres: [],
    situations: [],
    openOnly: true,
    trackingStatuses: [],
    hideDiscarded: false,
    favoritesOnly: false,
    numberGroups: [],
    purchaseYear: null,
    sort: 'closingAsc',
    page: 1,
    perPage,
  };
}
