import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod/v4';
import { RequestInputError } from '../utils/requestInput';
import type { TendersDb } from '../collector/database';
import { PncpClient, PncpRequestError, type PncpDetailList } from '../collector/pncpClient';
import { tenderDetailCache, tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import type { DetailCacheType } from '../domains';
import { toBrasiliaIso } from './dates';
import { hasMunicipalNoticeDocumentsSource, readMunicipalDocuments } from './municipalDocuments';
import { isOfficialDocumentUrl } from './officialDocuments';
import { pncpAppReference } from '../collector/pncpAppReferences';
import { hasNiteroiNoticeDocuments, readNiteroiNoticeDocuments, readTcePrNoticePncpLink } from './municipalNoticeDocuments';
import { isTcePrNoticeLink } from '../collector/tcePrSource';
import { pncpMainApiBaseUrl, publicPncpLink } from '../pncpEndpoints';

// Itens e arquivos de um edital, buscados na API principal do PNCP quando a
// tela de detalhe pede, com cache de 24 h em licitacoes.cache_detalhe (global:
// dado público). Na hora do pedido não há espera longa: se o PNCP falhar, volta
// a cópia guardada (marcada como desatualizada) ou um erro claro.

export const DETAIL_PAGE_SIZE = 500;
/** Páginas por pedido da tela (até 1.000 itens); acima disso, `hasMore` e o link do PNCP. */
export const MAX_DETAIL_PAGES = 2;
const CACHE_HOURS = 24;

// A mensagem chega à tela: sem o nome da fonte (plano .plans/licitacoes-base-nacional.md, parte 7).
const PNCP_UNAVAILABLE = 'Não foi possível buscar os dados da compra agora. Tente de novo em instantes.';

/** O que a API usa do cliente do PNCP (os testes trocam por um simulado). */
export type PncpDetailSource = Pick<PncpClient, 'fetchDetailList'>;

/** Cliente para o pedido da tela: 10 s por tentativa, uma repetição curta e sem pausa entre pedidos. */
export function createPncpDetailSource(): PncpClient {
  return new PncpClient({
    baseUrl: pncpMainApiBaseUrl(),
    pageSize: DETAIL_PAGE_SIZE,
    requestIntervalMs: 0,
    timeoutMs: 10_000,
    maxAttempts: 2,
    rateLimitBackoffMs: 1_000,
    maxRetryDelayMs: 2_000,
  });
}

const LIST_BY_CACHE_TYPE: Record<DetailCacheType, PncpDetailList> = { ITENS: 'itens', ARQUIVOS: 'arquivos' };

interface CachedDetail {
  records: unknown[];
  hasMore: boolean;
  linkedPurchase?: string;
}

const cachedDetailSchema = z.object({ records: z.array(z.unknown()), hasMore: z.boolean(), linkedPurchase: z.string().optional() });

const flexibleNumber = z
  .union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/).transform(Number)])
  .nullish()
  .transform((value) => value ?? null);
const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value?.trim() ? value.trim() : null));

const pncpItemSchema = z.object({
  numeroItem: z.number().int(),
  descricao: optionalText,
  materialOuServicoNome: optionalText,
  quantidade: flexibleNumber,
  unidadeMedida: optionalText,
  valorUnitarioEstimado: flexibleNumber,
  valorTotal: flexibleNumber,
  orcamentoSigiloso: z.boolean().nullish(),
  situacaoCompraItemNome: optionalText,
  criterioJulgamentoNome: optionalText,
});

const pncpFileSchema = z.object({
  sequencialDocumento: z.number().int(),
  titulo: optionalText,
  tipoDocumentoNome: optionalText,
  url: z.string().trim().min(1),
  dataPublicacaoPncp: optionalText,
  statusAtivo: z.boolean().nullish(),
});

export interface NoticeItem {
  number: number;
  description: string | null;
  kind: string | null;
  quantity: number | null;
  unit: string | null;
  estimatedUnitValue: number | null;
  estimatedTotalValue: number | null;
  confidentialBudget: boolean;
  situationName: string | null;
  judgmentCriterionName: string | null;
}

export interface NoticeFile {
  sequence: number;
  title: string | null;
  typeName: string | null;
  url: string;
  publishedAt: string | null;
}

export interface NoticeDetailList<T> {
  records: T[];
  /** O PNCP ainda não tem a compra (ex.: publicada há poucos minutos). */
  foundOnPncp: boolean;
  foundInSource?: boolean;
  /** Há mais registros do que a tela traz; o resto fica no link do PNCP. */
  hasMore: boolean;
  /** Cópia guardada usada porque o PNCP não respondeu. */
  stale: boolean;
  fetchedAt: string | null;
  pncpLink: string | null;
}

function mapItems(records: unknown[]): NoticeItem[] {
  return records.flatMap((record) => {
    const parsed = pncpItemSchema.safeParse(record);
    if (!parsed.success) {
      return [];
    }
    const item = parsed.data;
    return [
      {
        number: item.numeroItem,
        description: item.descricao,
        kind: item.materialOuServicoNome,
        quantity: item.quantidade,
        unit: item.unidadeMedida,
        estimatedUnitValue: item.valorUnitarioEstimado,
        estimatedTotalValue: item.valorTotal,
        confidentialBudget: item.orcamentoSigiloso === true,
        situationName: item.situacaoCompraItemNome,
        judgmentCriterionName: item.criterioJulgamentoNome,
      },
    ];
  });
}

function mapFiles(records: unknown[]): NoticeFile[] {
  return records.flatMap((record) => {
    const parsed = pncpFileSchema.safeParse(record);
    if (!parsed.success || parsed.data.statusAtivo === false) {
      return [];
    }
    const file = parsed.data;
    return [
      {
        sequence: file.sequencialDocumento,
        title: file.titulo,
        typeName: file.tipoDocumentoNome,
        url: file.url,
        publishedAt: toBrasiliaIso(file.dataPublicacaoPncp),
      },
    ];
  });
}

/** Todas as páginas até o limite: página cheia (500) indica que pode haver mais. */
async function fetchFromPncp(
  source: PncpDetailSource,
  list: PncpDetailList,
  purchase: { agencyCnpj: string; year: number; sequence: number },
  signal?: AbortSignal,
): Promise<CachedDetail | null> {
  const records: unknown[] = [];
  for (let page = 1; page <= MAX_DETAIL_PAGES; page += 1) {
    signal?.throwIfAborted();
    const pageRecords = await source.fetchDetailList(list, purchase, page);
    signal?.throwIfAborted();
    if (pageRecords === null) {
      return page === 1 ? null : { records, hasMore: false };
    }
    records.push(...pageRecords);
    if (pageRecords.length < DETAIL_PAGE_SIZE) {
      return { records, hasMore: false };
    }
  }
  return { records, hasMore: true };
}

async function readNoticeDetailList(
  db: TendersDb,
  source: PncpDetailSource,
  noticeId: number,
  type: DetailCacheType,
  refresh?: AbortSignal,
): Promise<NoticeDetailList<unknown>> {
  const [notice] = await db
    .select({
      agencyCnpj: tenderNotices.agencyCnpj,
      year: tenderNotices.purchaseYear,
      sequence: tenderNotices.purchaseSequence,
      pncpLink: tenderNotices.pncpLink,
      pncpControlNumber: tenderNotices.pncpControlNumber,
      sourceLink: tenderNotices.sourceSystemLink,
      agencyName: tenderNotices.agencyName,
      cityIbgeCode: tenderNotices.cityIbgeCode,
      modalityId: tenderNotices.modalityId,
      purchaseNumber: tenderNotices.purchaseNumber,
      purchaseYear: tenderNotices.purchaseYear,
      procurementObject: tenderNotices.procurementObject,
    })
    .from(tenderNotices)
    .where(eq(tenderNotices.id, noticeId))
    .limit(1);
  if (!notice) {
    throw new RequestInputError('Edital não encontrado', 404);
  }

  let linkedPurchaseLink: string | null = null;
  if (type === 'ARQUIVOS' && notice.pncpControlNumber === null) {
    if (pncpAppReference(notice.sourceLink, 'editais')) {
      linkedPurchaseLink = notice.sourceLink;
    } else if (isTcePrNoticeLink(notice.sourceLink)) {
      const dates = await db.selectDistinct({ sourceDate: tenderNoticeSourceRefs.sourceDate })
        .from(tenderNoticeSourceRefs)
        .where(and(eq(tenderNoticeSourceRefs.noticeId, noticeId), eq(tenderNoticeSourceRefs.source, 'tce-pr')))
        .limit(2);
      if (dates.length === 1 && dates[0]!.sourceDate) {
        linkedPurchaseLink = await readTcePrNoticePncpLink({ ...notice, sourceDate: dates[0]!.sourceDate });
      }
    }
  }
  const linkedPurchase = pncpAppReference(linkedPurchaseLink, 'editais');
  const purchase = notice.pncpControlNumber && notice.agencyCnpj && notice.year !== null && notice.sequence !== null
    ? { agencyCnpj: notice.agencyCnpj, year: notice.year, sequence: notice.sequence } : linkedPurchase;
  const pncpLink = publicPncpLink(notice.pncpLink ?? linkedPurchaseLink);
  const empty = { records: [], foundOnPncp: false, hasMore: false, stale: false, fetchedAt: null, pncpLink };
  const withMunicipalFiles = async (detail: NoticeDetailList<unknown>): Promise<NoticeDetailList<unknown>> => {
    if (type !== 'ARQUIVOS') return detail;
    const municipalNotice = { ...notice, sourceDate: null };
    const niteroi = hasNiteroiNoticeDocuments(municipalNotice);
    if (!niteroi && !hasMunicipalNoticeDocumentsSource(notice.sourceLink)) return detail;
    const officialFiles = mapFiles(detail.records).filter((file) => isOfficialDocumentUrl(file.url));
    const sourceFiles = niteroi
      ? readNiteroiNoticeDocuments(municipalNotice).then((files) => files.map((file) => ({ ...file, kind: file.typeName })))
      : readMunicipalDocuments(notice.sourceLink, 'notices');
    const files = await sourceFiles.catch((error: unknown) => {
      if (officialFiles.length) return [];
      throw error;
    });
    const seen = new Set(officialFiles.map((file) => file.url));
    const extra = files.filter((file) => {
      if (!isOfficialDocumentUrl(file.url) || seen.has(file.url)) return false;
      seen.add(file.url);
      return true;
    });
    const maxSequence = Math.max(0, ...officialFiles.map((file) => file.sequence));
    return {
      ...detail,
      foundInSource: true,
      records: [
        ...detail.records,
        ...extra.map((file, index) => ({
          sequencialDocumento: maxSequence + index + 1,
          titulo: file.title ?? file.kind ?? `Documento oficial ${index + 1}`,
          dataPublicacaoPncp: file.publishedAt ?? null,
          url: file.url,
        })),
      ],
    };
  };
  if (!purchase) {
    return withMunicipalFiles(empty);
  }

  const cacheKey = and(eq(tenderDetailCache.noticeId, noticeId), eq(tenderDetailCache.type, type));
  const [cached] = await db
    .select({
      content: tenderDetailCache.content,
      fetchedAt: tenderDetailCache.fetchedAt,
      fresh: sql<boolean>`${tenderDetailCache.fetchedAt} > now() - make_interval(hours => ${CACHE_HOURS})`,
    })
    .from(tenderDetailCache)
    .where(cacheKey)
    .limit(1);
  const cachedContent = cached ? cachedDetailSchema.safeParse(cached.content) : null;
  const fromCache = (stale: boolean): NoticeDetailList<unknown> | null =>
    cached && cachedContent?.success && (!linkedPurchaseLink || cachedContent.data.linkedPurchase === linkedPurchaseLink)
      ? {
          records: cachedContent.data.records,
          foundOnPncp: true,
          hasMore: cachedContent.data.hasMore,
          stale,
          fetchedAt: toBrasiliaIso(cached.fetchedAt),
          pncpLink,
        }
      : null;

  if (cached?.fresh && !refresh) {
    const fresh = fromCache(false);
    if (fresh) {
      return withMunicipalFiles(fresh);
    }
  }

  let fetched: CachedDetail | null;
  try {
    fetched = await fetchFromPncp(source, LIST_BY_CACHE_TYPE[type], purchase, refresh);
  } catch (error) {
    if (!(error instanceof PncpRequestError)) {
      throw error;
    }
    console.warn('PNCP detail request failed:', { noticeId, type, error: error.message });
    const stale = fromCache(true);
    if (stale) {
      return withMunicipalFiles(stale);
    }
    const municipal = await withMunicipalFiles(empty);
    if (municipal.records.length) return municipal;
    throw new RequestInputError(PNCP_UNAVAILABLE, 503);
  }

  // Compra que o PNCP ainda não conhece: não guarda, para aparecer assim que ele tiver.
  if (fetched === null) {
    return withMunicipalFiles(empty);
  }

  const content = linkedPurchaseLink ? { ...fetched, linkedPurchase: linkedPurchaseLink } : fetched;
  const [stored] = await db
    .insert(tenderDetailCache)
    .values({ noticeId, type, content })
    .onConflictDoUpdate({
      target: [tenderDetailCache.noticeId, tenderDetailCache.type],
      set: { content, fetchedAt: sql`now()` },
    })
    .returning({ fetchedAt: tenderDetailCache.fetchedAt });
  return withMunicipalFiles({
    records: fetched.records,
    foundOnPncp: true,
    hasMore: fetched.hasMore,
    stale: false,
    fetchedAt: toBrasiliaIso(stored?.fetchedAt),
    pncpLink,
  });
}

export async function getNoticeItems(db: TendersDb, source: PncpDetailSource, noticeId: number, refresh?: AbortSignal): Promise<NoticeDetailList<NoticeItem>> {
  const detail = await readNoticeDetailList(db, source, noticeId, 'ITENS', refresh);
  return { ...detail, records: mapItems(detail.records) };
}

export async function getNoticeFiles(db: TendersDb, source: PncpDetailSource, noticeId: number, refresh?: AbortSignal): Promise<NoticeDetailList<NoticeFile>> {
  const detail = await readNoticeDetailList(db, source, noticeId, 'ARQUIVOS', refresh);
  return { ...detail, records: mapFiles(detail.records) };
}
