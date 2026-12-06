import { PETROPOLIS_PORTAL } from '../collector/municipalSources';
import { isSacopDetailLink, readSacopDocuments } from '../collector/tceMaSacopSource';
import { RequestInputError } from '../utils/requestInput';

const portal = new URL(PETROPOLIS_PORTAL);
const documentPrefix = `${portal.pathname}/files/`;
const detailPath = new RegExp(`^${portal.pathname}/(?:licitacoes|contratos)/view/\\d{1,12}$`);

export function isPetropolisSourceDetail(link: string | null): link is string {
  const url = link ? URL.parse(link) : null;
  return url !== null && url.origin === portal.origin && detailPath.test(url.pathname);
}

export function municipalPdfLinksFromHtml(html: string): string[] {
  const urls = new Set<string>();
  for (const [, href] of html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi)) {
    if (!href) continue;
    const url = URL.parse(href.replaceAll('&amp;', '&'), PETROPOLIS_PORTAL);
    if (url?.origin === portal.origin && url.pathname.startsWith(documentPrefix) && /\.pdf$/i.test(url.pathname)) {
      urls.add(url.toString());
    }
  }
  return [...urls];
}

/** Links públicos resolvidos sob demanda no portal oficial, sem espelhar os PDFs. */
export async function readMunicipalDocumentLinks(link: string | null, fetcher: typeof fetch = fetch): Promise<string[]> {
  try {
    if (isSacopDetailLink(link, 'notices')) return (await readSacopDocuments(link, 'notices', fetcher)).map(({ url }) => url);
    if (!isPetropolisSourceDetail(link)) return [];
    const response = await fetcher(link, { signal: AbortSignal.timeout(5_000), redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return municipalPdfLinksFromHtml(await response.text());
  } catch {
    throw new RequestInputError('O portal oficial está indisponível. Tente novamente em instantes.', 503);
  }
}
