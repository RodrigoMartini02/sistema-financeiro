import { and, eq, inArray } from 'drizzle-orm';
import { publicPncpLink } from '../pncpEndpoints';
import { type TendersDb } from '../collector/database';
import { brasiliaDate } from '../collector/dates';
import { mapPncpRecord, type TenderNoticeRow } from '../collector/mapping';
import type { TenderContractRow } from '../collector/contractMapping';
import { isCoveredSphere, type TenderReadScope } from '../config/coverage';
import { PNCP_CONTRACT_KEY_PATTERN } from '../contractStore/layout';
import { tenderFavorites, tenderNotices, tenderTrackings } from '../db/schema';
import { COMMITMENT_CONTRACT_TYPE, TENDER_MODALITY_IDS } from '../domains';
import { RequestInputError } from '../utils/requestInput';
import { contractPncpLink, contractTypeLabel, type ContractListItem, type ContractSearchFilters } from './contractSearch';
import { favoriteKeysAmong } from './contractFavorites';
import { toBrasiliaIso } from './dates';
import { noticeSituationLabel, numberGroupsOf, type NoticeListItem, type NoticeSearchFilters, type SearchRequester } from './noticeSearch';
import { mapLivePncpContract, PncpLiveUnavailable, readPncpLiveContract, readPncpLiveNotice, readPncpLivePage } from './pncpLiveClient';
import { interactiveTermForms, keywordComparisonKey, type SearchNumberReference } from './searchText';

const PAGE_BUDGET = 4;
const PARALLEL_REQUESTS = 4;
const PNCP_NOTICE_CONTROL = /^\d{14}-1-\d{6}\/\d{4}$/;

type Query = { path: Parameters<typeof readPncpLivePage>[0]; params: Record<string, string> };
type LiveNoticeItem = Omit<NoticeListItem, 'id' | 'pncpControlNumber'> & { id: number | null; pncpControlNumber: string };
type Criteria = NoticeSearchFilters['criteria'] | ContractSearchFilters['criteria'];
type Order = NoticeSearchFilters['sort'] | ContractSearchFilters['sort'];

function dateParams(year: number | null, from: string | null, to: string | null) {
  const start = from ?? (year === null ? null : `${year}-01-01`);
  const end = to ?? (year === null ? null : `${year}-12-31`);
  if (!start || !end || start > end || (Date.parse(end) - Date.parse(start)) / 86_400_000 > 366) return null;
  return { dataInicial: start.replace(/-/g, ''), dataFinal: end.replace(/-/g, '') };
}

function portalQueries(dataset: 'edital' | 'contrato', criteria: Criteria, year: number | null, numbers: string[],
  reference: SearchNumberReference | undefined): Query[] {
  const identifier = reference?.letteredNumber ?? (reference?.field === 'control' ? reference.value : numbers[0]);
  const terms = identifier ? [identifier] : criteria.termsMode === 'E' ? criteria.terms.slice(0, 1) : criteria.terms;
  const params = {
    tipos_documento: dataset, status: 'todos', ordenacao: '-data', tam_pagina: '50',
    ...(year === null ? {} : { anos: String(year) }),
    ...(criteria.states.length === 1 ? { ufs: criteria.states[0]! } : {}),
  };
  return terms.length
    ? terms.map((term) => ({ path: '/api/search/', params: { ...params, q: keywordComparisonKey(term) } }))
    : [{ path: '/api/search/', params }];
}

function noticeQueries(filters: NoticeSearchFilters): Query[] {
  const { criteria } = filters;
  const year = filters.purchaseYear ?? filters.numberReference?.year ?? null;
  const range = dateParams(year, filters.publishedFrom, filters.publishedTo);
  const geography: Record<string, string> = {};
  if (criteria.agencyCnpjs.length === 1) geography.cnpj = criteria.agencyCnpjs[0]!;
  if (criteria.cityIbgeCodes.length === 1) geography.codigoMunicipioIbge = criteria.cityIbgeCodes[0]!;
  if (criteria.states.length === 1) geography.uf = criteria.states[0]!;
  if (range && Object.keys(geography).length > 0) {
    const modalities = criteria.modalities.length ? criteria.modalities : TENDER_MODALITY_IDS;
    return modalities.map((id) => ({ path: '/api/consulta/v1/contratacoes/publicacao',
      params: { ...range, ...geography, codigoModalidadeContratacao: String(id), tamanhoPagina: '50' } }));
  }
  return portalQueries('edital', criteria, year, filters.numberGroups, filters.numberReference);
}

function contractPublicationQuery(filters: ContractSearchFilters, year: number | null): Query | null {
  const range = dateParams(year, filters.publishedFrom, filters.publishedTo);
  const agency = filters.criteria.agencyCnpjs.length === 1 ? filters.criteria.agencyCnpjs[0] : undefined;
  return range ? { path: '/api/consulta/v1/contratos',
    params: { ...range, ...(agency ? { cnpjOrgao: agency } : {}), tamanhoPagina: '20' } } : null;
}

export type OfficialSearchRequirement = 'location' | 'agency' | 'publication';

export function noticeOfficialRequirements(filters: NoticeSearchFilters): OfficialSearchRequirement[] {
  if (PNCP_NOTICE_CONTROL.test(filters.numberReference?.value ?? '')) return [];
  const { criteria } = filters;
  const year = filters.purchaseYear ?? filters.numberReference?.year ?? null;
  const requirements: OfficialSearchRequirement[] = [];
  if (![criteria.states, criteria.cityIbgeCodes, criteria.agencyCnpjs].some((values) => values.length === 1)) requirements.push('location');
  if (!dateParams(year, filters.publishedFrom, filters.publishedTo)) requirements.push('publication');
  return requirements;
}

function contractPublicationYear(filters: ContractSearchFilters) {
  // O ano do edital de origem pode ser diferente do ano do contrato.
  const control = filters.numberReference?.value ?? '';
  return filters.contractYear ?? (PNCP_NOTICE_CONTROL.test(control) ? null : filters.numberReference?.year ?? null);
}

export function contractOfficialRequirements(filters: ContractSearchFilters): OfficialSearchRequirement[] {
  if (PNCP_CONTRACT_KEY_PATTERN.test(filters.numberReference?.value ?? '')) return [];
  const requirements: OfficialSearchRequirement[] = [];
  if (filters.criteria.agencyCnpjs.length !== 1) requirements.push('agency');
  if (!contractPublicationQuery(filters, contractPublicationYear(filters))) requirements.push('publication');
  return requirements;
}

async function readQueries<T>(queries: Query[], normalize: (data: unknown, indexed: boolean) => T | null, fetcher: typeof fetch,
  signal = AbortSignal.timeout(10_000)) {
  const rows: T[] = [];
  let successfulPages = 0;
  let partial = false;
  for (let next = 0; next < queries.length && !signal.aborted; next += PARALLEL_REQUESTS) {
    const batch = queries.slice(next, next + PARALLEL_REQUESTS);
    const results = await Promise.all(batch.map(async ({ path, params }) => {
      const indexed = path === '/api/search/';
      const items: T[] = [];
      let pages = 0;
      let incomplete = false;
      try {
        for (let page = 1; page <= PAGE_BUDGET; page += 1) {
          const pageSignal = page === 1 ? signal : AbortSignal.any([signal, AbortSignal.timeout(2_000)]);
          const response = await readPncpLivePage(path, new URLSearchParams({ ...params, pagina: String(page) }), pageSignal, fetcher);
          pages += 1;
          for (const raw of response.items) {
            const item = normalize(raw, indexed);
            if (item) items.push(item);
            else incomplete = true;
          }
          if (!response.hasNext) return { pages, items, incomplete };
        }
      } catch (error) {
        if (!(error instanceof PncpLiveUnavailable)) throw error;
      }
      return { pages, items, incomplete: true };
    }));
    for (const result of results) {
      successfulPages += result.pages;
      partial ||= result.incomplete;
      rows.push(...result.items);
    }
  }
  if (!successfulPages) throw new PncpLiveUnavailable();
  return { rows, partial: partial || signal.aborted };
}

function indexedData(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const control = typeof row['numero_controle_pncp'] === 'string' ? row['numero_controle_pncp'] : '';
  const [agency, , sequence, year] = control.split(/[-/]/);
  const labeled = (id: unknown, name: unknown) => ({ id, nome: name });
  const dateTime = (...values: unknown[]) => {
    const value = values.find((item): item is string => typeof item === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(item));
    return value?.length === 16 ? `${value}:00` : value;
  };
  const common = {
    numeroControlePNCP: control, processo: row['processo'],
    orgaoEntidade: { cnpj: row['orgao_cnpj'] ?? agency, razaoSocial: row['orgao_nome'], esferaId: row['esfera_id'] },
    unidadeOrgao: { codigoIbge: typeof row['codigo_ibge'] === 'number' ? String(row['codigo_ibge']) : row['codigo_ibge'],
      ufSigla: row['uf'], municipioNome: row['municipio_nome'],
      codigoUnidade: row['unidade_codigo'], nomeUnidade: row['unidade_nome'] },
    dataPublicacaoPncp: dateTime(row['data_publicacao_pncp']),
  };
  return { row, labeled, dateTime, common, year: year ? Number(year) : undefined, sequence: sequence ? Number(sequence) : undefined };
}

function noticeRecord(raw: unknown, indexed: boolean): TenderNoticeRow | null {
  const data = indexed ? indexedData(raw) : null;
  const mapped = mapPncpRecord(data ? {
    ...data.common, objetoCompra: data.row['description'], anoCompra: data.row['ano'] ?? data.year, numeroCompra: data.row['numero'],
    sequencialCompra: data.row['numero_sequencial'] ?? data.sequence, modalidadeId: data.row['modalidade_licitacao_id'], modalidadeNome: data.row['modalidade_licitacao_nome'],
    situacaoCompraId: data.row['situacao_id'], situacaoCompraNome: data.row['situacao_nome'], srp: data.row['srp'],
    valorTotalEstimado: data.row['valor_total_estimado'], linkSistemaOrigem: data.row['link_sistema_origem'],
    dataAberturaProposta: data.dateTime(data.row['data_inicio_recebimento_propostas'], data.row['data_inicio_vigencia']),
    dataEncerramentoProposta: data.dateTime(data.row['data_fim_recebimento_propostas'], data.row['data_fim_vigencia']),
  } : raw);
  return mapped.ok && PNCP_NOTICE_CONTROL.test(mapped.row.pncpControlNumber) ? mapped.row : null;
}

function contractRecord(raw: unknown, indexed: boolean): TenderContractRow | null {
  const data = indexed ? indexedData(raw) : null;
  const date = (value: unknown) => typeof value === 'string' ? value.slice(0, 10) : undefined;
  const mapped = mapLivePncpContract(data ? {
    ...data.common, objetoContrato: data.row['description'], anoContrato: data.row['ano'] ?? data.year,
    sequencialContrato: data.row['numero_sequencial'] ?? data.sequence,
    numeroContratoEmpenho: data.row['numero_contrato_empenho'] ?? data.row['numero'], numeroControlePncpCompra: data.row['numero_controle_pncp_compra'],
    tipoContrato: data.labeled(data.row['tipo_contrato_id'], data.row['tipo_contrato_nome']),
    categoriaProcesso: data.labeled(data.row['categoria_processo_id'], data.row['categoria_processo_nome']),
    tipoPessoa: data.row['fornecedor_tipo_pessoa'], niFornecedor: data.row['fornecedor_ni'], nomeRazaoSocialFornecedor: data.row['fornecedor_nome'],
    valorGlobal: data.row['valor_global'], dataAssinatura: date(data.row['data_assinatura']),
    dataVigenciaInicio: date(data.row['data_inicio_vigencia']), dataVigenciaFim: date(data.row['data_fim_vigencia']),
  } : raw);
  return mapped.ok && PNCP_CONTRACT_KEY_PATTERN.test(mapped.row.pncpControlNumber) ? mapped.row : null;
}

function matchesOne<T>(choices: readonly T[], value: T | null | undefined) {
  return choices.length === 0 || (value != null && choices.includes(value));
}

function withinDate(date: string | null | undefined, from: string | null, to: string | null) {
  const day = date?.slice(0, 10);
  return (!from || Boolean(day && day >= from)) && (!to || Boolean(day && day <= to));
}

function matchesText(criteria: Criteria, text: string) {
  const normalized = keywordComparisonKey(text);
  const contains = (term: string) => interactiveTermForms(term).some((form) => normalized.includes(keywordComparisonKey(form)));
  const included = !criteria.terms.length || (criteria.termsMode === 'E' ? criteria.terms.every(contains) : criteria.terms.some(contains));
  return included && !criteria.excludedTerms.some((term) => normalized.includes(keywordComparisonKey(term)));
}

function matchesNumbers(groups: string[], reference: SearchNumberReference | undefined, controls: Array<string | null>,
  year: number | null | undefined, number: string | null | undefined, process: string | null | undefined) {
  if (!groups.length) return true;
  if (reference?.field === 'control') return controls.includes(reference.value);
  if (reference?.letteredNumber && ![reference.letteredNumber, reference.value].includes(number?.trim().toLowerCase() ?? '')) return false;
  const numberWithYear = `${number ?? ''} ${year ?? ''}`;
  const processWithYear = `${process ?? ''} ${year ?? ''}`;
  const fields = {
    number: [numberWithYear],
    process: [processWithYear],
    numberOrProcess: [numberWithYear, processWithYear],
    legacy: [numberWithYear, processWithYear, ...controls],
  };
  return fields[reference?.field ?? 'legacy'].some((value) => {
    const found = numberGroupsOf(value ?? '');
    return groups.every((group) => found.includes(group));
  });
}

async function readExact<T>(work: () => Promise<T>) {
  try {
    return { rows: [await work()], partial: false };
  } catch (error) {
    if (error instanceof RequestInputError && error.status === 404) return { rows: [], partial: false };
    throw error;
  }
}

function matchesCommon(criteria: Criteria, row: TenderNoticeRow | TenderContractRow, object: string, value: string | null | undefined,
  scope: TenderReadScope | undefined, spheres: string[]) {
  const limitedValue = criteria.minValue !== null || criteria.maxValue !== null;
  const valueMatches = !limitedValue || (value == null ? criteria.includeWithoutValue : (
    (criteria.minValue === null || Number(value) >= Number(criteria.minValue)) && (criteria.maxValue === null || Number(value) <= Number(criteria.maxValue))));
  return isCoveredSphere(scope, row.governmentSphere) && matchesOne(spheres, row.governmentSphere?.trim().toUpperCase()) &&
    matchesOne(criteria.states, row.state) && matchesOne(criteria.cityIbgeCodes, row.cityIbgeCode) &&
    matchesOne(criteria.agencyCnpjs, row.agencyCnpj) && valueMatches && matchesText(criteria, object);
}

function pageOf<T extends { pncpControlNumber: string }>(rows: T[], page: number, perPage: number, partial: boolean) {
  const start = (page - 1) * perPage;
  return { items: rows.slice(start, start + perPage), page, perPage, hasNext: start + perPage < rows.length,
    total: partial ? undefined : rows.length, totalPages: partial ? undefined : Math.ceil(rows.length / perPage), source: 'pncp' as const, partial };
}

function sortKey(sort: Order, publishedAt: string | null, deadline: string | null, value: number | null): number {
  if (sort === 'relevance') return 0;
  if (sort === 'closingAsc' || sort === 'expiryAsc') return deadline ? Date.parse(deadline.length === 10 ? `${deadline}T00:00:00-03:00` : deadline) : Infinity;
  if (sort === 'valueAsc') return value ?? Infinity;
  if (sort === 'valueDesc') return value === null ? Infinity : -value;
  return publishedAt ? -Date.parse(publishedAt) : Infinity;
}

function sortLive<T extends { pncpControlNumber: string; publishedAt: string | null }>(items: T[], sort: Order,
  deadline: (item: T) => string | null, value: (item: T) => number | null) {
  if (sort === 'relevance') return items;
  return items.sort((a, b) => sortKey(sort, a.publishedAt, deadline(a), value(a)) - sortKey(sort, b.publishedAt, deadline(b), value(b)) ||
    a.pncpControlNumber.localeCompare(b.pncpControlNumber));
}

export async function searchPncpLiveNotices(db: TendersDb, requester: SearchRequester, filters: NoticeSearchFilters,
  scope: TenderReadScope | undefined, now: Date, fetcher: typeof fetch = fetch) {
  const control = filters.numberReference?.value ?? '';
  const { rows, partial } = PNCP_NOTICE_CONTROL.test(control)
    ? await readExact(() => readPncpLiveNotice(control, fetcher))
    : await readQueries(noticeQueries(filters), noticeRecord, fetcher);
  const { criteria } = filters;
  const found = new Map<string, TenderNoticeRow>();
  for (const row of rows) {
    const closes = toBrasiliaIso(row.proposalClosesAt);
    if (filters.openOnly && (row.situationId !== 1 || !closes || Date.parse(closes) <= now.getTime())) continue;
    if (matchesCommon(criteria, row, row.procurementObject, row.estimatedTotalValue, scope, filters.spheres) &&
      matchesOne(criteria.modalities, row.modalityId) && matchesOne(filters.situations, row.situationId) &&
      (criteria.priceRegistration === null || row.isPriceRegistration === criteria.priceRegistration) &&
      (filters.purchaseYear === null || row.purchaseYear === filters.purchaseYear) &&
      matchesNumbers(filters.numberGroups, filters.numberReference, [row.pncpControlNumber], row.purchaseYear, row.purchaseNumber, row.processNumber) &&
      withinDate(row.publishedAt, filters.publishedFrom, filters.publishedTo) &&
      withinDate(row.proposalClosesAt, filters.closingFrom, filters.closingTo)) found.set(row.pncpControlNumber, row);
  }
  const links = found.size ? await db.select({ id: tenderNotices.id, control: tenderNotices.pncpControlNumber,
    status: tenderTrackings.status, updatedAt: tenderTrackings.updatedAt, favoriteId: tenderFavorites.noticeId })
    .from(tenderNotices)
    .leftJoin(tenderTrackings, and(eq(tenderTrackings.noticeId, tenderNotices.id), eq(tenderTrackings.accountId, requester.accountId)))
    .leftJoin(tenderFavorites, and(eq(tenderFavorites.noticeId, tenderNotices.id), eq(tenderFavorites.accountId, requester.accountId),
      eq(tenderFavorites.userId, requester.userId)))
    .where(inArray(tenderNotices.pncpControlNumber, [...found.keys()])) : [];
  const linked = new Map(links.map((row) => [row.control, row]));
  const items = [...found.values()].flatMap((row): LiveNoticeItem[] => {
    const link = linked.get(row.pncpControlNumber);
    if (filters.hideDiscarded && link?.status === 'DESCARTADO') return [];
    return [{ id: link?.id ?? null, pncpControlNumber: row.pncpControlNumber, procurementObject: row.procurementObject,
      agencyCnpj: row.agencyCnpj ?? null, agencyName: row.agencyName ?? null, cityName: row.cityName ?? null,
      cityIbgeCode: row.cityIbgeCode ?? null, state: row.state ?? null, modalityId: row.modalityId ?? null, modalityName: row.modalityName ?? null,
      situationId: row.situationId ?? null, situationName: noticeSituationLabel(row.situationId ?? null, row.situationName ?? null),
      isPriceRegistration: row.isPriceRegistration ?? null, estimatedTotalValue: row.estimatedTotalValue == null ? null : Number(row.estimatedTotalValue),
      publishedAt: toBrasiliaIso(row.publishedAt), proposalOpensAt: toBrasiliaIso(row.proposalOpensAt), proposalClosesAt: toBrasiliaIso(row.proposalClosesAt),
      pncpLink: publicPncpLink(row.pncpLink ?? null), sourceSystemLink: row.sourceSystemLink ?? null, highlightedExcerpt: null,
      tracking: link?.status ? { status: link.status, updatedAt: toBrasiliaIso(link.updatedAt) } : null, isFavorite: link?.favoriteId != null }];
  });
  return pageOf(sortLive(items, filters.sort, (item) => item.proposalClosesAt, (item) => item.estimatedTotalValue), filters.page, filters.perPage, partial);
}

export async function resolvePncpNotice(db: TendersDb, control: string, scope: TenderReadScope | undefined, fetcher: typeof fetch = fetch) {
  const existing = () => db.select({ id: tenderNotices.id, sphere: tenderNotices.governmentSphere })
    .from(tenderNotices).where(eq(tenderNotices.pncpControlNumber, control)).limit(1);
  const [local] = await existing();
  if (local && isCoveredSphere(scope, local.sphere)) return local.id;
  const notice = await readPncpLiveNotice(control, fetcher);
  if (!isCoveredSphere(scope, notice.governmentSphere)) throw new RequestInputError('Edital fora da esfera selecionada.', 404);
  if (local) return local.id;
  const [inserted] = await db.insert(tenderNotices).values(notice)
    .onConflictDoNothing({ target: tenderNotices.pncpControlNumber }).returning({ id: tenderNotices.id });
  const id = inserted?.id ?? (await existing())[0]?.id;
  if (id === undefined) throw new PncpLiveUnavailable();
  return id;
}

async function readLiveContractRows(filters: ContractSearchFilters, today: string, fetcher: typeof fetch, bounded: boolean) {
  const control = filters.numberReference?.value ?? '';
  if (PNCP_CONTRACT_KEY_PATTERN.test(control)) return readExact(() => readPncpLiveContract(control, fetcher));
  const year = contractPublicationYear(filters);
  const publication = contractPublicationQuery(filters, year);
  const portal = portalQueries('contrato', filters.criteria, year, filters.numberGroups, filters.numberReference);
  if (!publication) return readQueries(portal, contractRecord, fetcher);
  const preferPublication = Boolean(publication.params.cnpjOrgao);
  const followingYear = preferPublication && filters.numberReference?.field === 'process' && filters.contractYear === null &&
    filters.publishedFrom === null && filters.publishedTo === null && year !== null && year < Number(today.slice(0, 4))
    ? contractPublicationQuery(filters, year + 1) : null;
  const primary = preferPublication ? [publication, ...(followingYear ? [followingYear] : [])] : portal;
  if (bounded) return readQueries(primary, contractRecord, fetcher);
  const fallback = preferPublication ? portal : [publication];
  try {
    return await readQueries(primary, contractRecord, fetcher, AbortSignal.timeout(preferPublication ? 7_000 : 3_500));
  } catch (error) {
    if (!(error instanceof PncpLiveUnavailable)) throw error;
    const result = await readQueries(fallback, contractRecord, fetcher, AbortSignal.timeout(preferPublication ? 3_000 : 6_500));
    return { ...result, partial: true };
  }
}

export async function searchPncpLiveContracts(db: TendersDb, requester: SearchRequester, filters: ContractSearchFilters,
  scope: TenderReadScope | undefined, now: Date, fetcher: typeof fetch = fetch, bounded = false,
  readCurrentDates?: (keys: string[]) => Promise<Map<string, Pick<TenderContractRow, 'expiresOn' | 'originalTermEnd' | 'termStart'>>>) {
  const today = brasiliaDate(now);
  const { rows, partial } = await readLiveContractRows(filters, today, fetcher, bounded);
  const { criteria } = filters;
  const found = new Map<string, TenderContractRow>();
  const dates = readCurrentDates ? await readCurrentDates(rows.map((row) => row.pncpControlNumber)).catch(() => {
    console.warn('Vigências complementares indisponíveis durante a consulta.');
    return new Map();
  }) : new Map();
  for (const remote of rows) {
    const stored = dates.get(remote.pncpControlNumber);
    const row = stored ? { ...remote, ...stored } : remote;
    if ((!filters.includeClosed && (!row.expiresOn || row.expiresOn < today)) ||
      (filters.excludeCommitments && !filters.contractTypes.length && row.contractTypeId === COMMITMENT_CONTRACT_TYPE)) continue;
    if (matchesCommon(criteria, row, row.contractObject, row.globalValue, scope, filters.spheres) &&
      matchesOne(criteria.categories, row.categoryId) && matchesOne(criteria.supplierCnpjs, row.supplierDocument) &&
      matchesOne(filters.contractTypes, row.contractTypeId) &&
      (filters.contractYear === null || row.contractYear === filters.contractYear) &&
      matchesNumbers(filters.numberGroups, filters.numberReference, [row.pncpControlNumber, row.purchaseControlNumber],
        row.contractYear, row.contractNumber, row.processNumber) &&
      withinDate(row.publishedAt, filters.publishedFrom, filters.publishedTo) &&
      withinDate(row.expiresOn, filters.expiryFrom, filters.expiryTo)) found.set(row.pncpControlNumber, row);
  }
  const favorites = await favoriteKeysAmong(db, requester, [...found.keys()]);
  const items = [...found.values()].map((row): ContractListItem => ({
    pncpControlNumber: row.pncpControlNumber, contractObject: row.contractObject, agencyCnpj: row.agencyCnpj, agencyName: row.agencyName,
    state: row.state, cityName: row.cityName, cityIbgeCode: row.cityIbgeCode, categoryId: row.categoryId, categoryName: row.categoryName,
    contractTypeId: row.contractTypeId, contractTypeName: contractTypeLabel(row.contractTypeId, row.contractTypeName),
    supplierName: row.supplierName, supplierDocument: row.supplierDocument, globalValue: row.globalValue === null ? null : Number(row.globalValue),
    termStart: row.termStart, originalTermEnd: row.originalTermEnd, expiresOn: row.expiresOn, publishedAt: toBrasiliaIso(row.publishedAt),
    isExtended: row.expiresOn !== row.originalTermEnd, isFavorite: favorites.has(row.pncpControlNumber), highlightedExcerpt: null,
    pncpLink: contractPncpLink(row.pncpControlNumber, row.agencyCnpj, row.contractYear, row.contractSequence),
  }));
  const response = pageOf(sortLive(items, filters.sort, (item) => item.expiresOn, (item) => item.globalValue), filters.page, filters.perPage, partial);
  return { ...response, termDates: 'original' as const };
}
