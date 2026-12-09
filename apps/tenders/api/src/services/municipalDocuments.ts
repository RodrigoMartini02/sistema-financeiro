import { PETROPOLIS_PORTAL, type MunicipalDataset } from '../collector/municipalSources';
import { readMunicipalFile } from '../collector/municipalSourceIo';
import { tceMaPdfLink } from '../collector/tceMaSource';
import { isSacopDetailLink, readSacopDocuments } from '../collector/tceMaSacopSource';
import { tcePePdfLink } from '../collector/tcePeSource';
import { RequestInputError } from '../utils/requestInput';

const portal = new URL(PETROPOLIS_PORTAL);
const documentPrefix = `${portal.pathname}/files/`;
const detailPath = new RegExp(`^${portal.pathname}/(?:licitacoes|contratos)/view/\\d{1,12}$`);

export function isPetropolisSourceDetail(link: string | null): link is string {
  const url = link ? URL.parse(link) : null;
  return url !== null && url.origin === portal.origin && !url.username && !url.password && detailPath.test(url.pathname);
}

export function isPetropolisDocumentLink(url: URL): boolean {
  return url.origin === portal.origin && !url.username && !url.password && !url.hash
    && url.pathname.startsWith(documentPrefix) && /\.pdf$/i.test(url.pathname);
}

export function municipalPdfLinksFromHtml(html: string): string[] {
  const urls = new Set<string>();
  for (const [, href] of html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)) {
    if (!href) continue;
    const url = URL.parse(href.replaceAll('&amp;', '&'), PETROPOLIS_PORTAL);
    if (url && isPetropolisDocumentLink(url)) {
      urls.add(url.toString());
    }
  }
  return [...urls];
}

/** Links públicos resolvidos sob demanda no portal oficial, sem espelhar os PDFs. */
export async function readMunicipalDocumentLinks(link: string | null, fetcher: typeof fetch = fetch): Promise<string[]> {
  const files = await readMunicipalDocuments(link, 'notices', fetcher);
  return files.map(({ url }) => url);
}

export async function readMunicipalDocuments(
  link: string | null,
  dataset: MunicipalDataset,
  fetcher: typeof fetch = fetch,
): Promise<Array<{ url: string; kind: string | null }>> {
  try {
    const direct = tcePePdfLink(link) ?? tceMaPdfLink(link);
    if (direct) return [{ url: direct, kind: null }];
    if (isSacopDetailLink(link, dataset)) return await readSacopDocuments(link, dataset, fetcher);
    if (!isPetropolisSourceDetail(link)) return [];
    const response = await fetcher(link, { signal: AbortSignal.timeout(5_000), redirect: 'error' });
    const html = (await readMunicipalFile(response, 2 * 1024 * 1024)).toString('utf8');
    return municipalPdfLinksFromHtml(html).map((url) => ({ url, kind: null }));
  } catch {
    throw new RequestInputError('O portal oficial está indisponível. Tente novamente em instantes.', 503);
  }
}
