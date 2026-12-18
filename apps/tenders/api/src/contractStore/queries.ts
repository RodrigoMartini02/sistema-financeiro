import { listValue, type DuckDBConnection } from '@duckdb/node-api';
import { COMMITMENT_CONTRACT_TYPE, type ContractSort } from '../domains';
import { addCalendarDays } from '../collector/dates';
import {
  SqlParameters,
  activeContractCondition,
  contractCriteriaCondition,
  relevanceOrder,
  supplierPruneCondition,
  type ContractListDataset,
  type PhrasedContractCriteria,
} from './criteria';
import { isCatalogSphere, type CatalogSphere, type TenderReadScope } from '../config/coverage';
import { contractCoverageCondition, integerOf, sqlLiteral } from './duckdb';
import { contractListRowSchema, INITIAL_CONTRACT_PAGE_ROWS, type ContractListRow } from './initialPage';
import { columnList, fromStoreRecord, isContractKey, type StoredContract } from './layout';
import { untimedRead, type MeasureRead } from '../utils/serverTiming';
import { pageLookahead, type ListRead } from '../utils/listRead';
import type { SearchNumberReference } from '../services/searchText';
import { DOM_SC_PURCHASE_PREFIX } from '../collector/domScLinks';

// As consultas que a API e os avisos fazem no armazém de contratos (plano
// .plans/licitacoes-contratos-no-r2.md, Parte R2). Rodam numa conexão do leitor
// (reader.ts): a lista da tela, o detalhe, o total das buscas salvas e os
// contratos que vencem numa janela de dias. Os critérios vêm de criteria.ts, e
// tudo o que vem da pessoa entra como parâmetro. As chaves dos contratos
// (favoritos) entram como literais, depois de conferidas contra o formato: com
// literais o DuckDB usa os mínimos e máximos dos arquivos para pular os que não
// têm o contrato, e com parâmetros, não.

/** Colunas da lista, as mesmas em `vigentes` e em `contratos`. */
const LIST_COLUMNS = Object.keys(contractListRowSchema.shape).join(', ');
const RECENT_CONTRACT_ORDER = 'data_publicacao_pncp DESC NULLS LAST, numero_controle_pncp ASC';

export interface ContractListQuery {
  /**
   * `vigentes`: só os vigentes (arquivos por faixa de vencimento); `contratos`: todos, inclusive encerrados e sem vencimento;
   * `fornecedor`: todos, em arquivos ordenados pelo CNPJ do fornecedor (só sem critério de texto; ver contractListDataset).
   */
  dataset: ContractListDataset;
  /** Relação de arquivos da revisão em uso, já restringida ao CNPJ. */
  source?: string;
  phrased: PhrasedContractCriteria;
  documentMatches?: import('../services/contractDiarySearch').ContractDocumentMatches;
  /** Dia (AAAA-MM-DD, Brasília) a partir do qual o contrato é vigente; null = sem filtro de vigência. */
  activeOn: string | null;
  /** Só estes contratos (os favoritos da pessoa); null = qualquer um. */
  keys: readonly string[] | null;
  contractTypes: readonly number[];
  excludeCommitments?: boolean;
  /** Esfera do órgão em maiúsculas (`F`, `E`, `M`, `D`); vazio = todas. */
  spheres: readonly string[];
  /** Grupos de dígitos do "Número, processo ou controle PNCP"; vazio = sem filtro. */
  numberGroups: readonly string[];
  numberReference?: SearchNumberReference;
  purchaseReferences?: readonly string[];
  supplierSearch?: {
    text: string;
    numberGroups: readonly string[];
    originReferences: readonly string[];
  };
  contractYear: number | null;
  /** Publicados a partir deste dia (inclusive) e antes deste (exclusive), em Brasília. */
  publishedFrom: string | null;
  publishedBefore: string | null;
  expiryFrom: string | null;
  expiryTo: string | null;
  sort: ContractSort;
  page: number;
  perPage: number;
}

/** Only the unfiltered first page can use the published rows. */
export function initialContractPageSphere(query: ContractListQuery): CatalogSphere | undefined {
  const [sphere] = query.spheres;
  const { criteria } = query.phrased;
  if (query.spheres.length !== 1 || !isCatalogSphere(sphere)
    || query.dataset !== 'contratos' || query.sort !== 'publishedDesc' || query.page !== 1
    || query.perPage >= INITIAL_CONTRACT_PAGE_ROWS || query.activeOn !== null || query.keys !== null
    || !query.excludeCommitments || query.contractTypes.length > 0 || query.numberGroups.length > 0 || query.supplierSearch
    || query.contractYear !== null || query.publishedFrom !== null || query.publishedBefore !== null
    || query.expiryFrom !== null || query.expiryTo !== null
    || criteria.terms.length > 0 || criteria.excludedTerms.length > 0 || criteria.states.length > 0
    || criteria.cityIbgeCodes.length > 0 || criteria.agencyCnpjs.length > 0
    || criteria.categories.length > 0 || criteria.supplierCnpjs.length > 0
    || criteria.minValue !== null || criteria.maxValue !== null) {
    return undefined;
  }
  return sphere;
}

/** Read the opening page from the files selected for the next publication. */
export async function queryInitialContractRows(
  connection: DuckDBConnection, source: string, sphere: CatalogSphere,
): Promise<ContractListRow[]> {
  const result = await connection.runAndReadAll(
    `SELECT ${LIST_COLUMNS} FROM ${source}
       WHERE upper(trim(esfera)) = $sphere AND tipo_contrato_id IS DISTINCT FROM $commitment
       ORDER BY ${RECENT_CONTRACT_ORDER} LIMIT ${INITIAL_CONTRACT_PAGE_ROWS}`,
    { sphere, commitment: COMMITMENT_CONTRACT_TYPE },
  );
  return result.getRowObjectsJson() as unknown as ContractListRow[];
}

export type { ContractListRow } from './initialPage';

/** Os 4 campos de número: número do contrato + ano, processo + ano, controle do contrato e da compra. */
const NUMBER_GROUP_COLUMNS = ['grupos_numero', 'grupos_processo', 'grupos_controle', 'grupos_compra'];
const NUMBER_COLUMNS_FOR_REFERENCE = {
  number: ['grupos_numero'],
  process: ['grupos_processo'],
  numberOrProcess: ['grupos_numero', 'grupos_processo'],
  legacy: NUMBER_GROUP_COLUMNS,
};

function contractNumberCondition(query: ContractListQuery, params: SqlParameters): string {
  const reference = query.numberReference;
  if (reference?.field === 'control') {
    const identifier = params.add(reference.value);
    return `(numero_controle_pncp = ${identifier} OR numero_controle_compra = ${identifier})`;
  }
  const groups = params.add(listValue([...query.numberGroups]));
  const columns = NUMBER_COLUMNS_FOR_REFERENCE[reference?.field ?? 'legacy'];
  const conditions = columns.map((column) => `list_has_all(${column}, ${groups})`);
  const domScPurchase = `(starts_with(numero_controle_compra, '${DOM_SC_PURCHASE_PREFIX}') AND list_has_all(grupos_compra, ${groups}))`;
  if (reference?.purchaseLabel) {
    const references = query.purchaseReferences ?? [];
    return references.length === 0 ? domScPurchase
      : `(${domScPurchase} OR list_contains(${params.add(listValue([...references]))}, numero_controle_compra))`;
  }
  if (reference?.field === 'numberOrProcess') conditions.push(domScPurchase);
  const matches = `(${conditions.join(' OR ')})`;
  if (!reference?.letteredNumber) return matches;
  return `(${matches} AND lower(trim(numero_contrato)) IN (${params.add(reference.letteredNumber)}, ${params.add(reference.value)}))`;
}

/** Lista de chaves como literais SQL; chave fora do formato não pode ser consultada e fica de fora. */
function keyLiterals(keys: readonly string[]): string {
  return keys.filter(isContractKey).map(sqlLiteral).join(', ');
}

function listConditions(query: ContractListQuery, params: SqlParameters): string[] {
  const conditions = [contractCriteriaCondition(query.phrased, params, query.documentMatches)];
  const prune = supplierPruneCondition(query.phrased.criteria);
  if (prune !== null) {
    conditions.push(prune);
  }
  if (query.activeOn !== null) {
    conditions.push(activeContractCondition(query.activeOn, params));
  }
  if (query.keys !== null) {
    conditions.push(`numero_controle_pncp IN (${keyLiterals(query.keys)})`);
  }
  if (query.contractTypes.length > 0) {
    conditions.push(`list_contains(${params.add(listValue([...query.contractTypes]))}, tipo_contrato_id)`);
  }
  if (query.excludeCommitments && query.contractTypes.length === 0) {
    conditions.push(`tipo_contrato_id IS DISTINCT FROM ${params.add(COMMITMENT_CONTRACT_TYPE)}`);
  }
  if (query.spheres.length > 0) {
    // Em maiúsculas dos dois lados, como o Dashboard agrupa a esfera; contrato sem esfera (nula) fica de fora.
    conditions.push(`list_contains(${params.add(listValue([...query.spheres]))}, upper(trim(esfera)))`);
  }
  if (query.numberGroups.length > 0) {
    const number = contractNumberCondition(query, params);
    const documentKeys = query.documentMatches?.numbers ?? [];
    conditions.push(documentKeys.length ? `(${number} OR list_contains(${params.add(listValue(documentKeys))}, numero_controle_pncp))` : number);
  }
  if (query.supplierSearch) {
    const { text, numberGroups, originReferences } = query.supplierSearch;
    const customerName = "strip_accents(lower(coalesce(orgao_razao_social, '')))";
    const matches = [text.split(/\s+/).map((word) => `contains(${customerName}, ${params.add(word)})`).join(' AND ')];
    if (numberGroups.length > 0) {
      const groups = params.add(listValue([...numberGroups]));
      matches.push(...NUMBER_GROUP_COLUMNS.map((column) => `list_has_all(${column}, ${groups})`));
      const identifier = params.add(text);
      for (const column of ['numero_contrato', 'processo', 'numero_controle_pncp', 'numero_controle_compra']) {
        matches.push(`contains(lower(${column}), ${identifier})`);
      }
      const cnpj = text.replace(/\D/g, '');
      if (cnpj.length === 14) matches.push(`orgao_cnpj = ${params.add(cnpj)}`);
    }
    if (originReferences.length > 0) {
      matches.push(`list_contains(${params.add(listValue([...originReferences]))}, numero_controle_compra)`);
    }
    conditions.push(`(${matches.join(' OR ')})`);
  }
  if (query.contractYear !== null) {
    conditions.push(`ano_contrato = ${Math.trunc(query.contractYear)}`);
  }
  if (query.publishedFrom !== null) {
    conditions.push(`data_publicacao_pncp >= ${params.add(query.publishedFrom)}`);
  }
  if (query.publishedBefore !== null) {
    conditions.push(`data_publicacao_pncp < ${params.add(query.publishedBefore)}`);
  }
  if (query.expiryFrom !== null) {
    conditions.push(`vencimento >= ${params.add(query.expiryFrom)}::DATE`);
  }
  if (query.expiryTo !== null) {
    conditions.push(`vencimento <= ${params.add(query.expiryTo)}::DATE`);
  }
  return conditions;
}

export async function queryContractOriginReferences(connection: DuckDBConnection, query: ContractListQuery): Promise<string[]> {
  if (query.keys !== null && keyLiterals(query.keys) === '') return [];
  const params = new SqlParameters();
  const scope = listConditions({ ...query, supplierSearch: undefined }, params).join(' AND ');
  const result = await connection.runAndReadAll(
    `SELECT DISTINCT numero_controle_compra FROM ${query.source ?? query.dataset}
       WHERE numero_controle_compra IS NOT NULL AND ${scope}`,
    params.values,
  );
  return result.getRows().flatMap(([reference]) => typeof reference === 'string' ? [reference] : []);
}

/** Ordem da lista; o número de controle desempata, para a paginação não repetir nem perder contrato. */
function orderBy(query: ContractListQuery, params: SqlParameters): string {
  const tieBreak = 'numero_controle_pncp ASC';
  switch (query.sort) {
    case 'expiryAsc':
      return `vencimento ASC NULLS LAST, ${tieBreak}`;
    case 'publishedDesc':
      return RECENT_CONTRACT_ORDER;
    case 'valueDesc':
      return `valor_global DESC NULLS LAST, ${tieBreak}`;
    case 'valueAsc':
      return `valor_global ASC NULLS LAST, ${tieBreak}`;
    case 'relevance': {
      const relevance = relevanceOrder(query.phrased, params);
      return relevance === null ? `vencimento ASC NULLS LAST, ${tieBreak}` : `${relevance}, vencimento ASC NULLS LAST, ${tieBreak}`;
    }
  }
}

/**
 * Uma página da lista e o total que bate com os filtros. O total sai da própria
 * página quando ela é a última (menos linhas que o tamanho da página); senão,
 * uma segunda consulta conta.
 */
export function queryContractPage(
  connection: DuckDBConnection, query: ContractListQuery, measure?: MeasureRead,
): Promise<{ rows: ContractListRow[]; total: number }>;
export function queryContractPage(
  connection: DuckDBConnection, query: ContractListQuery, measure: MeasureRead, read: ListRead,
): Promise<{ rows: ContractListRow[]; total?: number; hasNext?: boolean }>;
export async function queryContractPage(
  connection: DuckDBConnection,
  query: ContractListQuery,
  measure: MeasureRead = untimedRead,
  read: ListRead = 'full',
): Promise<{ rows: ContractListRow[]; total?: number; hasNext?: boolean }> {
  if (query.keys !== null && keyLiterals(query.keys) === '') {
    return { rows: [], total: 0 };
  }
  const source = query.source ?? query.dataset;
  const readTotal = async () => {
    const countParams = new SqlParameters();
    const countWhere = listConditions(query, countParams).join(' AND ');
    const countResult = await measure('total', () => connection.runAndReadAll(
      `SELECT count(*)::INTEGER FROM ${source} WHERE ${countWhere}`,
      countParams.values,
    ));
    return integerOf(countResult.getRows()[0]?.[0]);
  };
  if (read === 'total') return { rows: [], total: await readTotal() };

  const offset = (query.page - 1) * query.perPage;
  const limit = query.perPage + (read === 'page' ? 1 : 0);
  const pageParams = new SqlParameters();
  const pageWhere = listConditions(query, pageParams).join(' AND ');
  const pageOrder = orderBy(query, pageParams);
  const pageBounds = `LIMIT ${Math.trunc(limit)} OFFSET ${Math.trunc(offset)}`;
  const orderAndPage = `WHERE ${pageWhere} ORDER BY ${pageOrder} ${pageBounds}`;
  // O acervo guarda uma linha por chave. Selecionar as chaves primeiro evita
  // ordenar levando os objetos, fornecedores e demais campos dos cartões.
  const pageSql = !query.source && read === 'page' && query.dataset === 'contratos' && query.sort === 'publishedDesc'
    ? `WITH selecionados AS MATERIALIZED (
        SELECT numero_controle_pncp FROM contratos ${orderAndPage}
      ) SELECT ${LIST_COLUMNS} FROM contratos SEMI JOIN selecionados USING (numero_controle_pncp)
        ORDER BY ${pageOrder}`
    : `SELECT ${LIST_COLUMNS} FROM ${source} ${orderAndPage}`;
  const pageResult = await measure('page', () => connection.runAndReadAll(pageSql, pageParams.values));
  const rows = pageResult.getRowObjectsJson() as unknown as ContractListRow[];
  if (read === 'page') {
    return { rows: rows.slice(0, query.perPage), ...pageLookahead(rows.length, query.page, query.perPage) };
  }
  if (rows.length < query.perPage && (rows.length > 0 || offset === 0)) {
    return { rows, total: offset + rows.length };
  }

  return { rows, total: await readTotal() };
}

const EXPIRY_FILTER_DAYS = [30, 90, 180, 365] as const;

export async function queryContractExpiryCounts(connection: DuckDBConnection, query: ContractListQuery, today: string) {
  if (query.keys !== null && keyLiterals(query.keys) === '') {
    return EXPIRY_FILTER_DAYS.map((days) => ({ days, count: 0 }));
  }
  const params = new SqlParameters();
  const where = listConditions({ ...query, activeOn: today, expiryFrom: null, expiryTo: null }, params).join(' AND ');
  const counts = EXPIRY_FILTER_DAYS.map((days) => `count(*) FILTER (
    WHERE vencimento <= ${params.add(addCalendarDays(today, days))}::DATE
  )::INTEGER`);
  const result = await connection.runAndReadAll(`SELECT ${counts.join(', ')} FROM ${query.source ?? query.dataset} WHERE ${where}`, params.values);
  const row = result.getRows()[0];
  return EXPIRY_FILTER_DAYS.map((days, index) => ({ days, count: integerOf(row?.[index]) }));
}

/** O contrato inteiro pela chave; null quando não está no armazém. */
export async function readContract(connection: DuckDBConnection, key: string): Promise<StoredContract | null> {
  if (!isContractKey(key)) {
    return null;
  }
  const result = await connection.runAndReadAll(
    `SELECT ${columnList('contratos')} FROM contratos WHERE numero_controle_pncp = ${sqlLiteral(key)} LIMIT 1`,
  );
  const row = result.getRowObjectsJson()[0];
  return row ? fromStoreRecord(row) : null;
}

/** Latest confirmed dates from the published store, in one read for the live PNCP candidates. */
export async function readContractCurrentDates(connection: DuckDBConnection, keys: string[]) {
  const unique = [...new Set(keys)].filter(isContractKey);
  if (!unique.length) return new Map<string, { expiresOn: string | null; originalTermEnd: string | null; termStart: string | null }>();
  const result = await connection.runAndReadAll(
    `SELECT numero_controle_pncp, vencimento, vigencia_fim_original, vigencia_inicio
      FROM contratos WHERE numero_controle_pncp IN (${unique.map(sqlLiteral).join(', ')})
      AND vencimento IS DISTINCT FROM vigencia_fim_original`,
  );
  return new Map((result.getRowObjectsJson() as unknown as Array<{ numero_controle_pncp: string; vencimento: string | null;
    vigencia_fim_original: string | null; vigencia_inicio: string | null }>).map((row) => [row.numero_controle_pncp, {
    expiresOn: row.vencimento, originalTermEnd: row.vigencia_fim_original, termStart: row.vigencia_inicio,
  }]));
}

export async function contractExists(connection: DuckDBConnection, key: string): Promise<boolean> {
  if (!isContractKey(key)) {
    return false;
  }
  const result = await connection.runAndReadAll(`SELECT 1 FROM contratos WHERE numero_controle_pncp = ${sqlLiteral(key)} LIMIT 1`);
  return result.getRows().length > 0;
}

/** Quantos vigentes batem com os critérios (o total "vigentes agora" das buscas salvas). */
export async function countActiveContracts(
  connection: DuckDBConnection,
  phrased: PhrasedContractCriteria,
  today: string,
  coverage?: TenderReadScope,
): Promise<number> {
  return (await countActiveAndNewContracts(connection, phrased, today, coverage)).active;
}

export async function countActiveAndNewContracts(
  connection: DuckDBConnection,
  phrased: PhrasedContractCriteria,
  today: string,
  coverage?: TenderReadScope,
): Promise<{ active: number; newCount: number }> {
  const params = new SqlParameters();
  const where = [contractCriteriaCondition(phrased, params), activeContractCondition(today, params), contractCoverageCondition(coverage)].join(' AND ');
  const result = await connection.runAndReadAll(
    `SELECT count(*)::INTEGER, count(*) FILTER (
      WHERE data_publicacao_pncp >= ${params.add(addCalendarDays(today, -1))}
    )::INTEGER FROM vigentes WHERE ${where}`, params.values,
  );
  const row = result.getRows()[0];
  return { active: integerOf(row?.[0]), newCount: integerOf(row?.[1]) };
}

/** Contrato que vence numa janela de dias, para os avisos. */
export interface ExpiringContract {
  controlNumber: string;
  /** AAAA-MM-DD. */
  expiresOn: string;
  contractObject: string;
}

/** Janela de dias depois de hoje (Brasília), inclusive nos dois lados. */
export interface DayWindow {
  from: number;
  to: number;
}

async function readExpiring(
  connection: DuckDBConnection,
  today: string,
  window: DayWindow,
  condition: (params: SqlParameters) => string,
  coverage?: TenderReadScope,
): Promise<ExpiringContract[]> {
  const params = new SqlParameters();
  const day = params.add(today);
  const where = [
    `vencimento BETWEEN ${day}::DATE + ${Math.trunc(window.from)} AND ${day}::DATE + ${Math.trunc(window.to)}`,
    condition(params),
    contractCoverageCondition(coverage),
  ].join(' AND ');
  const result = await connection.runAndReadAll(
    `SELECT numero_controle_pncp, vencimento, objeto FROM vigentes WHERE ${where} ORDER BY vencimento, numero_controle_pncp`,
    params.values,
  );
  return result.getRowObjectsJson().map((row) => ({
    controlNumber: String(row['numero_controle_pncp']),
    expiresOn: String(row['vencimento']),
    contractObject: String(row['objeto']),
  }));
}

/** Os vigentes que vencem nos próximos 90 dias, contados em três janelas e por categoria do processo. */
export interface ExpiringSummary {
  /** Cada contrato uma vez, mesmo que bata com mais de uma fonte. As janelas são acumuladas (a de 60 dias inclui a de 30). */
  within30Days: number;
  within60Days: number;
  within90Days: number;
  /** Os que vencem em até 90 dias, por categoria, a maior primeiro; `categoryId` nulo: contrato sem categoria. */
  byCategory: ExpiringCategoryCount[];
}

export interface ExpiringCategoryCount {
  categoryId: number | null;
  categoryName: string | null;
  count: number;
}

/** Última janela do resumo, em dias depois de hoje (Brasília). */
export const EXPIRING_SUMMARY_DAYS = 90;

/**
 * Resumo dos vigentes que vencem nos próximos 90 dias entre as fontes dadas: os critérios das buscas salvas e as
 * chaves dos favoritos. Uma consulta só, com as fontes em OU, para o contrato que bate com duas fontes contar uma vez.
 */
export async function summarizeExpiring(
  connection: DuckDBConnection,
  today: string,
  sources: { criteria: readonly PhrasedContractCriteria[]; keys: readonly string[] },
  coverage?: TenderReadScope,
): Promise<ExpiringSummary> {
  const params = new SqlParameters();
  const sourceConditions = sources.criteria.map((phrased) => `(${contractCriteriaCondition(phrased, params)})`);
  const literals = keyLiterals(sources.keys);
  if (literals !== '') {
    sourceConditions.push(`numero_controle_pncp IN (${literals})`);
  }
  if (sourceConditions.length === 0) {
    return { within30Days: 0, within60Days: 0, within90Days: 0, byCategory: [] };
  }

  const day = params.add(today);
  const result = await connection.runAndReadAll(
    `SELECT categoria_id, categoria_nome,
            count(*) FILTER (WHERE vencimento <= ${day}::DATE + 30)::INTEGER AS ate_30,
            count(*) FILTER (WHERE vencimento <= ${day}::DATE + 60)::INTEGER AS ate_60,
            count(*)::INTEGER AS ate_90
       FROM vigentes
      WHERE vencimento BETWEEN ${day}::DATE AND ${day}::DATE + ${EXPIRING_SUMMARY_DAYS}
        AND (${sourceConditions.join(' OR ')}) AND ${contractCoverageCondition(coverage)}
      GROUP BY categoria_id, categoria_nome
      ORDER BY ate_90 DESC, categoria_nome`,
    params.values,
  );
  const rows = result.getRows();
  return {
    within30Days: rows.reduce((total, row) => total + integerOf(row[2]), 0),
    within60Days: rows.reduce((total, row) => total + integerOf(row[3]), 0),
    within90Days: rows.reduce((total, row) => total + integerOf(row[4]), 0),
    byCategory: rows.map((row) => ({
      categoryId: row[0] === null ? null : integerOf(row[0]),
      categoryName: row[1] === null ? null : String(row[1]),
      count: integerOf(row[4]),
    })),
  };
}

/** Vigentes que vencem na janela e batem com os critérios (as buscas salvas). */
export function readExpiringByCriteria(
  connection: DuckDBConnection,
  today: string,
  window: DayWindow,
  phrased: PhrasedContractCriteria,
  coverage?: TenderReadScope,
): Promise<ExpiringContract[]> {
  return readExpiring(connection, today, window, (params) => contractCriteriaCondition(phrased, params), coverage);
}

/** Vigentes que vencem na janela entre os contratos indicados (os favoritos). */
export function readExpiringByKeys(
  connection: DuckDBConnection,
  today: string,
  window: DayWindow,
  keys: readonly string[],
  coverage?: TenderReadScope,
): Promise<ExpiringContract[]> {
  const literals = keyLiterals(keys);
  if (literals === '') {
    return Promise.resolve([]);
  }
  return readExpiring(connection, today, window, () => `numero_controle_pncp IN (${literals})`, coverage);
}
