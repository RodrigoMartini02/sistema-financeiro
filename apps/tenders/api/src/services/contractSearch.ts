import { eq, inArray, sql } from 'drizzle-orm';
import { pncpPageUrl } from '../pncpEndpoints';
import { sphereForScope, type TenderReadScope } from '../config/coverage';
import { addCalendarDays, brasiliaDate } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import { parseMunicipalNoticeReference } from '../collector/municipalSources';
import { contractListDataset, phraseContractCriteria } from '../contractStore/criteria';
import { contractOriginOf, PURCHASE_CONTROL_NUMBER } from '../contractStore/layout';
import { initialContractPageSphere, queryContractExpiryCounts, queryContractOriginReferences, queryContractPage, type ContractListRow } from '../contractStore/queries';
import { querySupplierContracts, type ContractStoreAccess } from '../contractStore/reader';
import { postgresSearchPhrases } from '../contractStore/textSearch';
import { tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import { CONTRACT_TYPES, type ContractSort, type SearchTermsMode } from '../domains';
import { favoriteKeysAmong, listFavoriteKeys } from './contractFavorites';
import { toBrasiliaIso } from './dates';
import { listNoticePurchaseReferences, numberGroupsOf, termsQuery, type ListResponse, type Paginated, type SearchRequester } from './noticeSearch';
import { untimedRead, type MeasureRead } from '../utils/serverTiming';
import { pageLookahead, paginationTotals, type ListRead } from '../utils/listRead';
import type { SearchNumberReference } from './searchText';
import type { ObjectStorage } from '../objectStorage';
import { contractDocumentMatches } from './contractDiarySearch';

// Busca de contratos da tela "Contratos a vencer" (planos
// .plans/licitacoes-contratos-a-vencer.md, Parte B, e
// .plans/licitacoes-contratos-no-r2.md, Parte R2). Os contratos moram no
// armazém do R2 (contractStore) e a busca roda lá, no DuckDB; o Postgres
// responde só o que é da pessoa (favoritos) e o que é regra do texto (as frases
// de cada termo, com singular e plural, e o trecho destacado das linhas da
// página). Os critérios em comum com a busca salva e os avisos ficam em
// contractStore/criteria.ts, e dão o mesmo resultado por construção. A tela
// mostra só os vigentes; com "Só favoritos", aparecem também os favoritos
// vencidos, e com "Incluir encerrados", todos, inclusive os sem vencimento. O
// tipo de contrato e os encerrados são só da tela: a busca salva e os avisos
// continuam com os vigentes.

/** O que as buscas de contratos usam: o Postgres, o armazém e o relógio. */
export interface ContractContext {
  db: TendersDb;
  coverage?: TenderReadScope;
  contractStore: ContractStoreAccess;
  pncpLiveFetch?: typeof fetch;
  userFiles?: ObjectStorage | null;
  now: () => Date;
}

/** Critérios que a busca da tela e a busca salva de contratos têm em comum. */
export interface ContractCriteria {
  terms: string[];
  termsMode: SearchTermsMode;
  excludedTerms: string[];
  states: string[];
  cityIbgeCodes: string[];
  agencyCnpjs: string[];
  categories: number[];
  supplierCnpjs: string[];
  /** Valor global em texto decimal (ex.: "150000.50"); null = sem limite. */
  minValue: string | null;
  maxValue: string | null;
  includeWithoutValue: boolean;
}

export const EMPTY_CONTRACT_CRITERIA: ContractCriteria = {
  terms: [],
  termsMode: 'E',
  excludedTerms: [],
  states: [],
  cityIbgeCodes: [],
  agencyCnpjs: [],
  categories: [],
  supplierCnpjs: [],
  minValue: null,
  maxValue: null,
  includeWithoutValue: false,
};

/** Filtros da tela, além dos critérios. Datas em AAAA-MM-DD (dias de Brasília). */
export interface ContractSearchFilters {
  criteria: ContractCriteria;
  publishedFrom: string | null;
  publishedTo: string | null;
  expiryFrom: string | null;
  expiryTo: string | null;
  /** Só os favoritos de quem busca, inclusive os vencidos. */
  favoritesOnly: boolean;
  /** Também os encerrados e os sem vencimento; sem ele, só os vigentes. */
  includeClosed: boolean;
  /** Tipos de contrato (`CONTRACT_TYPES`); vazio = todos. */
  contractTypes: number[];
  excludeCommitments?: boolean;
  expiryCountsOnly?: boolean;
  allowInitialPage?: boolean;
  expandPositiveTerms?: boolean;
  /** Esfera do órgão (`GOVERNMENT_SPHERES`), em maiúsculas; vazio = todas. Filtro da tela: fica fora da busca salva. */
  spheres: string[];
  /** Grupos de dígitos do "Número, processo ou controle PNCP" (`numberGroupsOf`); vazio = sem filtro. */
  numberGroups: string[];
  numberReference?: SearchNumberReference;
  supplierSearch?: string;
  /** Ano do contrato no PNCP; null = qualquer ano. */
  contractYear: number | null;
  sort: ContractSort;
  page: number;
  perPage: number;
}

export interface ContractListItem {
  /** Número de controle do PNCP: o identificador do contrato nas rotas, nos favoritos e nos avisos. */
  pncpControlNumber: string;
  contractObject: string;
  agencyCnpj: string | null;
  agencyName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  categoryId: number | null;
  categoryName: string | null;
  contractTypeId: number | null;
  /** Nome curto do tipo (`CONTRACT_TYPES`); tipo fora da lista, o nome que veio. */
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
  /** Favorito de quem busca (cada pessoa tem os seus). */
  isFavorite: boolean;
  /** Trecho do objeto com os termos entre << e >>; null sem termos de busca. */
  highlightedExcerpt: string | null;
  /** Página do contrato no PNCP; null nos contratos federais do Compras.gov.br, que não têm. */
  pncpLink: string | null;
}

const HEADLINE_OPTIONS = 'StartSel=<<, StopSel=>>, MinWords=15, MaxWords=35, MaxFragments=2, FragmentDelimiter=" … "';

/**
 * Página do contrato no site do PNCP (conferida no piloto: rota `contratos/:cnpj/:ano/:sequencial`). O contrato federal do
 * Compras.gov.br não tem página pública do documento: sem link.
 */
export function contractPncpLink(key: string, agencyCnpj: string | null, year: number, sequence: number): string | null {
  return agencyCnpj && contractOriginOf(key) === 'NATIONAL' ? pncpPageUrl(`/app/contratos/${agencyCnpj}/${year}/${sequence}`) : null;
}

const CONTRACT_TYPE_NAMES = new Map<number, string>(CONTRACT_TYPES.map((type) => [type.id, type.name]));

/** Nome curto do tipo para a tela; tipo fora da lista fica com o nome gravado. */
export function contractTypeLabel(id: number | null, storedName: string | null): string | null {
  return (id !== null ? CONTRACT_TYPE_NAMES.get(id) : undefined) ?? storedName;
}

/**
 * Trecho do objeto de cada linha da página com os termos entre << e >>, pelo
 * ts_headline do Postgres (a regra do texto é a dele). Só as linhas da página
 * passam por aqui; sem termos, nenhum trecho.
 */
async function highlightedExcerpts(
  db: TendersDb, criteria: ContractCriteria, objects: readonly string[], expandPositiveTerms: boolean | undefined,
): Promise<Array<string | null>> {
  if (criteria.terms.length === 0 || objects.length === 0) {
    return objects.map(() => null);
  }
  const result = await db.execute<{ trecho: string | null }>(sql`
    SELECT ts_headline('licitacoes.pt_unaccent', t.objeto, q.consulta, ${HEADLINE_OPTIONS}) AS trecho
      FROM unnest(${sql.param([...objects])}::text[]) WITH ORDINALITY AS t(objeto, ord)
     CROSS JOIN (SELECT ${termsQuery(criteria.terms, criteria.termsMode, expandPositiveTerms)} AS consulta) q
     ORDER BY t.ord`);
  return result.rows.map((row) => row.trecho ?? null);
}

function toListItem(row: ContractListRow, isFavorite: boolean, highlightedExcerpt: string | null): ContractListItem {
  return {
    pncpControlNumber: row.numero_controle_pncp,
    contractObject: row.objeto,
    agencyCnpj: row.orgao_cnpj,
    agencyName: row.orgao_razao_social,
    state: row.uf,
    cityName: row.municipio_nome,
    cityIbgeCode: row.municipio_ibge,
    categoryId: row.categoria_id,
    categoryName: row.categoria_nome,
    contractTypeId: row.tipo_contrato_id,
    contractTypeName: contractTypeLabel(row.tipo_contrato_id, row.tipo_contrato_nome),
    supplierName: row.fornecedor_nome,
    supplierDocument: row.fornecedor_documento,
    globalValue: row.valor_global === null ? null : Number(row.valor_global),
    termStart: row.vigencia_inicio,
    originalTermEnd: row.vigencia_fim_original,
    expiresOn: row.vencimento,
    publishedAt: toBrasiliaIso(row.data_publicacao_pncp),
    isExtended: row.vencimento !== row.vigencia_fim_original,
    isFavorite,
    highlightedExcerpt,
    pncpLink: contractPncpLink(row.numero_controle_pncp, row.orgao_cnpj, row.ano_contrato, row.sequencial_contrato),
  };
}

/**
 * Busca paginada da tela, com o favorito da pessoa em cada contrato. A consulta
 * do armazém e a contagem usam uma só vaga da fila do leitor; o 503 do
 * armazém sem cópia pronta e o limite de tempo sobem como ContractStoreUnavailableError
 * e ContractStoreTimeoutError.
 */
type ContractExpiryCounts = { expiryCounts?: Array<{ days: number; count: number }> };

/** O número publicado pelo órgão pode ser diferente do sequencial usado no controle do PNCP. */
async function matchingOriginReferences(db: TendersDb, references: string[], groups: readonly string[]): Promise<string[]> {
  const matched = new Set<string>();
  const matches = (number: string | null, year: number | null) => {
    if (!number) return false;
    const indexed = numberGroupsOf(`${number} ${year ?? ''}`);
    return groups.every((group) => indexed.includes(group));
  };
  const municipal = new Set(references);
  for (let offset = 0; offset < references.length; offset += 500) {
    const batch = references.slice(offset, offset + 500);
    const pncp = batch.filter((reference) => PURCHASE_CONTROL_NUMBER.test(reference));
    const native = batch.flatMap((reference) => parseMunicipalNoticeReference(reference)?.nativeId ?? []);
    const [nationalNotices, municipalNotices] = await Promise.all([
      pncp.length ? db.select({ reference: tenderNotices.pncpControlNumber, number: tenderNotices.purchaseNumber, year: tenderNotices.purchaseYear })
        .from(tenderNotices).where(inArray(tenderNotices.pncpControlNumber, pncp)) : [],
      native.length ? db.select({ source: tenderNoticeSourceRefs.source, id: tenderNoticeSourceRefs.nativeId, number: tenderNotices.purchaseNumber, year: tenderNotices.purchaseYear })
        .from(tenderNoticeSourceRefs).innerJoin(tenderNotices, eq(tenderNotices.id, tenderNoticeSourceRefs.noticeId))
        .where(inArray(tenderNoticeSourceRefs.nativeId, native)) : [],
    ]);
    for (const { reference, number, year } of nationalNotices) {
      if (reference && matches(number, year)) matched.add(reference);
    }
    for (const { source, id, number, year } of municipalNotices) {
      const reference = `${source}:${id}`;
      if (municipal.has(reference) && matches(number, year)) matched.add(reference);
    }
  }
  return [...matched];
}

export function searchContracts(
  context: ContractContext, requester: SearchRequester, filters: ContractSearchFilters, measure?: MeasureRead,
): Promise<Paginated<ContractListItem> & ContractExpiryCounts>;
export function searchContracts(
  context: ContractContext, requester: SearchRequester, filters: ContractSearchFilters, measure: MeasureRead, read: ListRead,
): Promise<ListResponse<ContractListItem> & ContractExpiryCounts>;
export async function searchContracts(
  context: ContractContext,
  requester: SearchRequester,
  filters: ContractSearchFilters,
  measure: MeasureRead = untimedRead,
  read: ListRead = 'full',
): Promise<ListResponse<ContractListItem> & ContractExpiryCounts> {
  const sphere = sphereForScope(context.coverage);
  if (sphere && filters.spheres.length > 0 && !filters.spheres.includes(sphere)) {
    return { items: [], page: filters.page, perPage: filters.perPage, total: 0, totalPages: 0 };
  }
  const spheres = sphere ? [sphere] : filters.spheres;
  const today = brasiliaDate(context.now());
  const phrases = postgresSearchPhrases(context.db);
  const positivePhrases = filters.expandPositiveTerms ? postgresSearchPhrases(context.db, true) : phrases;
  const phrased = await measure('terms', () => phraseContractCriteria(phrases, filters.criteria, positivePhrases));
  const keys = filters.favoritesOnly ? await measure('favorite_filter', () => listFavoriteKeys(context.db, requester)) : null;
  // Só os vigentes; "Só favoritos" mostra também os favoritos vencidos, e "Incluir encerrados", todos.
  const allContracts = filters.favoritesOnly || filters.includeClosed;
  const supplierText = filters.supplierSearch?.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

  const query: Parameters<typeof queryContractPage>[1] = {
      dataset: contractListDataset(phrased, { allContracts, numberGroups: filters.numberGroups, spheres, supplierSearch: supplierText }),
      phrased,
      documentMatches: await contractDocumentMatches(context.userFiles, filters),
      activeOn: allContracts ? null : today,
      keys,
      contractTypes: filters.contractTypes,
      excludeCommitments: filters.excludeCommitments,
      spheres,
      numberGroups: filters.numberGroups,
      numberReference: filters.numberReference,
      purchaseReferences: filters.numberReference?.purchaseLabel
        ? await measure('origin_notice_search', () => listNoticePurchaseReferences(
          context.db, filters.numberGroups, filters.numberReference?.year ?? null, filters.criteria,
        ))
        : undefined,
      supplierSearch: supplierText ? { text: supplierText, numberGroups: numberGroupsOf(supplierText), originReferences: [] } : undefined,
      contractYear: filters.contractYear,
      publishedFrom: filters.publishedFrom,
      // O dia final vale inteiro: as publicações são datas e horas de Brasília em texto.
      publishedBefore: filters.publishedTo === null ? null : addCalendarDays(filters.publishedTo, 1),
      expiryFrom: filters.expiryFrom,
      expiryTo: filters.expiryTo,
      sort: filters.sort,
      page: filters.page,
      perPage: filters.perPage,
  };
  if (filters.expiryCountsOnly) {
    const expiryCounts = await querySupplierContracts(context.contractStore, filters.criteria.supplierCnpjs,
      (connection, source) => queryContractExpiryCounts(connection, { ...query, source }, today), measure, 'expiry');
    return { items: [], total: 0, totalPages: 0, page: filters.page, perPage: filters.perPage, expiryCounts };
  }
  let initialRows: readonly ContractListRow[] | undefined;
  if (read === 'page') {
    const initialSphere = filters.allowInitialPage ? initialContractPageSphere(query) : undefined;
    if (initialSphere) {
      initialRows = await measure('initial_page', async () => context.contractStore.readInitialPage?.(initialSphere));
    } else {
      await context.contractStore.readInitialPage?.(undefined);
    }
  }
  const { rows, total, hasNext } = initialRows
    ? { rows: initialRows.slice(0, filters.perPage), ...pageLookahead(initialRows.length, filters.page, filters.perPage) }
    : await querySupplierContracts(context.contractStore, filters.criteria.supplierCnpjs, async (connection, source) => {
      const scopedQuery = { ...query, source };
      const search = scopedQuery.supplierSearch;
      if (search?.numberGroups.length) {
        const originReferences = await measure('origin_notice_search', async () =>
          matchingOriginReferences(context.db, await queryContractOriginReferences(connection, scopedQuery), search.numberGroups));
        scopedQuery.supplierSearch = { ...search, originReferences };
      }
      return queryContractPage(connection, scopedQuery, measure, read);
    }, measure, read);
  const paging = { page: filters.page, perPage: filters.perPage, ...paginationTotals(total, filters.perPage) };
  if (rows.length === 0) return { ...paging, items: [], hasNext };

  const [favorites, excerpts] = await Promise.all([
    measure('favorites', () => favoriteKeysAmong(context.db, requester, rows.map((row) => row.numero_controle_pncp))),
    measure('excerpts', () => highlightedExcerpts(context.db, filters.criteria, rows.map((row) => row.objeto), filters.expandPositiveTerms)),
  ]);
  return {
    ...paging,
    items: rows.map((row, index) => toListItem(row, favorites.has(row.numero_controle_pncp), excerpts[index] ?? null)),
    hasNext,
  };
}

/** Filtros para contar e listar só pelos critérios (prévia da busca salva): vigentes, pelo vencimento. */
export function contractCriteriaOnlyFilters(criteria: ContractCriteria, perPage: number): ContractSearchFilters {
  return {
    criteria,
    publishedFrom: null,
    publishedTo: null,
    expiryFrom: null,
    expiryTo: null,
    favoritesOnly: false,
    includeClosed: false,
    contractTypes: [],
    spheres: [],
    numberGroups: [],
    contractYear: null,
    sort: 'expiryAsc',
    page: 1,
    perPage,
  };
}
