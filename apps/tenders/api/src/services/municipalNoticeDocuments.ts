import { z } from 'zod/v4';
import { pncpAppLinkOfControl } from '../collector/pncpAppReferences';
import { MunicipalSource, municipalSourceProfiles } from '../collector/municipalSources';
import { readMunicipalFile } from '../collector/municipalSourceIo';
import { isTcePrNoticeLink, TCE_PR_CATALOG } from '../collector/tcePrSource';
import { RequestInputError } from '../utils/requestInput';
import type { OfficialDocument } from './officialDocuments';
import { pncpConsultaBaseUrl } from '../pncpEndpoints';

export interface MunicipalNoticeDocumentContext {
  sourceLink: string | null;
  agencyName: string | null;
  cityIbgeCode: string | null;
  modalityId: number | null;
  purchaseNumber: string | null;
  purchaseYear: number | null;
  procurementObject: string;
  sourceDate: string | null;
}

const NITEROI = 'https://niteroi.rj.gov.br';
const SOURCE_MAX_BYTES = 2 * 1024 * 1024;

function textFromHtml(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/&(?:amp|nbsp);/g, ' ').replace(/\s+/g, ' ').trim();
}

function comparable(value: string | null): string {
  return textFromHtml(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/[^a-z\d]+/g, ' ').trim();
}

function noticeNumber(value: string | null, year: number): string | null {
  const match = /^(\d{1,12})(?:\/(20\d{2}))?$/.exec(value?.trim() ?? '');
  if (!match || (match[2] && Number(match[2]) !== year)) return null;
  return match[1]!.replace(/^0+(?=\d)/, '');
}

const pncpPage = z.object({
  totalPaginas: z.number().int().nonnegative(),
  data: z.array(z.unknown()),
});
const pncpNotice = z.object({
  numeroControlePNCP: z.string(),
  numeroCompra: z.string(),
  anoCompra: z.number(),
  dataPublicacaoPncp: z.string(),
  objetoCompra: z.string(),
  orgaoEntidade: z.object({ cnpj: z.string().regex(/^\d{14}$/), razaoSocial: z.string(), esferaId: z.string() }),
  unidadeOrgao: z.object({ codigoIbge: z.string() }),
});

/** O PIT informa publicação e data. O mesmo edital pode oferecer o arquivo pelo PNCP. */
export async function readTcePrNoticePncpLink(notice: MunicipalNoticeDocumentContext, fetcher: typeof fetch = fetch): Promise<string | null> {
  if (!isTcePrNoticeLink(notice.sourceLink)) return null;
  const { cityIbgeCode, purchaseYear, sourceDate, modalityId } = notice;
  if (!cityIbgeCode || !/^41\d{5}$/.test(cityIbgeCode) || !purchaseYear || !sourceDate || !modalityId) return null;
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(sourceDate) || Number(sourceDate.slice(0, 4)) !== purchaseYear) return null;
  const number = noticeNumber(notice.purchaseNumber, purchaseYear);
  const agency = comparable(notice.agencyName);
  const procurementObject = comparable(notice.procurementObject);
  if (!number || !agency || !procurementObject) return null;

  const day = sourceDate.replaceAll('-', '');
  const query = new URLSearchParams({
    dataInicial: day, dataFinal: day, codigoModalidadeContratacao: String(modalityId),
    codigoMunicipioIbge: cityIbgeCode, pagina: '1', tamanhoPagina: '50',
  });
  const url = `${pncpConsultaBaseUrl()}/v1/contratacoes/publicacao?${query}`;
  const signal = AbortSignal.timeout(5_000);
  try {
    const response = await fetcher(url, { signal, redirect: 'error' });
    if (response.status === 204) return null;
    const page = pncpPage.parse(JSON.parse((await readMunicipalFile(response, SOURCE_MAX_BYTES)).toString('utf8')));
    if (page.totalPaginas > 1) return null;
    const candidates = new Map<string, Set<string>>();
    for (const row of page.data) {
      const parsed = pncpNotice.safeParse(row);
      if (!parsed.success) continue;
      const official = parsed.data;
      if (official.anoCompra !== purchaseYear || official.unidadeOrgao.codigoIbge !== cityIbgeCode || official.orgaoEntidade.esferaId !== 'M'
        || !official.dataPublicacaoPncp.startsWith(sourceDate) || !official.numeroControlePNCP.startsWith(`${official.orgaoEntidade.cnpj}-1-`)
        || comparable(official.orgaoEntidade.razaoSocial) !== agency || comparable(official.objetoCompra) !== procurementObject) continue;
      const link = pncpAppLinkOfControl(official.numeroControlePNCP, 'editais');
      const officialNumber = noticeNumber(official.numeroCompra, purchaseYear);
      if (!link || !officialNumber) continue;
      const matches = candidates.get(officialNumber) ?? new Set<string>();
      matches.add(link);
      candidates.set(officialNumber, matches);
    }
    let matches = candidates.get(number);
    // O PIT distingue o número da licitação do número do edital publicado.
    if (!matches && candidates.size && notice.sourceLink && notice.sourceLink !== TCE_PR_CATALOG) {
      const detail = await fetcher(notice.sourceLink, { signal, redirect: 'error' });
      if (detail.status === 404) {
        await detail.body?.cancel();
        return null;
      }
      const html = (await readMunicipalFile(detail, SOURCE_MAX_BYTES)).toString('utf8');
      const publishedNumber = html.match(/<span\b[^>]*\bid="IddtEdital"[^>]*>\s*(\d+\/20\d{2})\b/i)?.[1];
      const pitNumber = html.match(/<span\b[^>]*\bid="idNrLicitacao"[^>]*>\s*(\d+\/20\d{2})\s*<\/span>/i)?.[1];
      const verifiedNumber = noticeNumber(pitNumber ?? null, purchaseYear);
      if (noticeNumber(publishedNumber ?? null, purchaseYear) === number && verifiedNumber) matches = candidates.get(verifiedNumber);
    }
    return matches?.size === 1 ? [...matches][0]! : null;
  } catch {
    throw new RequestInputError('Não foi possível consultar a publicação oficial do edital agora.', 503);
  }
}

function niteroiNoticeReference(notice: MunicipalNoticeDocumentContext) {
  if (notice.sourceLink !== municipalSourceProfiles[MunicipalSource.TceRj].url || notice.cityIbgeCode !== '3303302'
    || comparable(notice.agencyName) !== 'prefeitura niteroi' || notice.modalityId !== 6) return null;
  const match = /^PE\s+(\d{1,8})\/(20\d{2})$/i.exec(notice.purchaseNumber?.trim() ?? '');
  if (!match || Number(match[2]) !== notice.purchaseYear) return null;
  return { number: String(Number(match[1])), year: match[2]! };
}

export function hasNiteroiNoticeDocuments(notice: MunicipalNoticeDocumentContext): boolean {
  return niteroiNoticeReference(notice) !== null;
}

export function isNiteroiDocumentLink(url: URL): boolean {
  return url.origin === NITEROI && !url.username && !url.password && !url.search && !url.hash
    && !/%2f|%5c/i.test(url.pathname) && /^\/wp-content\/uploads\/licitacao\/sma\/20\d{2}\/[^/\\]+\.pdf$/i.test(url.pathname);
}

const niteroiPosts = z.array(z.object({
  slug: z.string(),
  title: z.object({ rendered: z.string() }),
  content: z.object({ rendered: z.string(), protected: z.boolean().optional() }),
}));

/** O catálogo estadual identifica a licitação, enquanto a prefeitura publica seus documentos. */
export async function readNiteroiNoticeDocuments(
  notice: MunicipalNoticeDocumentContext,
  fetcher: typeof fetch = fetch,
): Promise<OfficialDocument[]> {
  const reference = niteroiNoticeReference(notice);
  if (!reference) return [];
  const { number, year } = reference;
  const slug = `sma-pregao-eletronico-no-${number}-${year}`;
  const query = new URLSearchParams({ slug, _fields: 'slug,title,content' });
  try {
    const response = await fetcher(`${NITEROI}/wp-json/wp/v2/posts?${query}`, { signal: AbortSignal.timeout(5_000), redirect: 'error' });
    if (response.status === 404) {
      await response.body?.cancel();
      return [];
    }
    const posts = niteroiPosts.parse(JSON.parse((await readMunicipalFile(response, SOURCE_MAX_BYTES)).toString('utf8')));
    const post = posts[0];
    if (posts.length !== 1 || post?.slug !== slug || post.content.protected
      || !new RegExp(`^sma pregao eletronico n(?:o)? ${number} ${year}$`).test(comparable(post.title.rendered))) return [];
    const objectParagraph = post.content.rendered.match(/<p\b[^>]*>\s*<strong>Objeto<\/strong>\s*:\s*([\s\S]*?)<\/p>/i)?.[1];
    const catalogueObject = comparable(notice.procurementObject);
    const publishedObject = comparable(objectParagraph ?? null);
    // O catálogo limita o objeto. Compare o trecho completo que ele reteve.
    if (!catalogueObject || (publishedObject !== catalogueObject
      && (catalogueObject.length < 120 || !publishedObject.startsWith(catalogueObject)))) return [];
    const files = new Map<string, OfficialDocument>();
    for (const [, href, label] of post.content.rendered.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const url = href ? URL.parse(href.replaceAll('&amp;', '&'), NITEROI) : null;
      if (!url || !isNiteroiDocumentLink(url) || !url.pathname.startsWith(`/wp-content/uploads/licitacao/sma/${year}/`) || files.has(url.href)) continue;
      files.set(url.href, { sequence: files.size + 1, title: textFromHtml(label ?? '') || null, typeName: null, publishedAt: null, url: url.href });
    }
    return [...files.values()];
  } catch {
    throw new RequestInputError('Não foi possível consultar os arquivos da prefeitura agora.', 503);
  }
}
