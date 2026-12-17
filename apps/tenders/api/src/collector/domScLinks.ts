const DOM_SC_FILES = 'https://diariomunicipal.sc.gov.br';
const DOM_SC_FILE_CACHE = 'https://s3cache.dom.sc.gov.br';
const DOM_SC_PUBLICATIONS = 'https://static.dom.sc.gov.br';
const PDF_PATH = /^\/atos\/20\d{2}\/(?:0[1-9]|1[0-2])\/\d{10,13}_[\w.-]+\.pdf$/i;

export const DOM_SC_ACT_ID = /^[1-9]\d{0,11}$/;
export const DOM_SC_PURCHASE_NUMBER = /^\d{1,12}\/20\d{2}$/;
export const DOM_SC_SOURCE = 'dom-sc';
export const DOM_SC_PURCHASE_PREFIX = `${DOM_SC_SOURCE}:`;

export function domScActLink(id: string): string {
  return `${DOM_SC_PUBLICATIONS}/?id=${id}&r=site%2FatoView`;
}

export function domScPurchaseNumber(reference: string | null): string | null {
  if (!reference?.startsWith(DOM_SC_PURCHASE_PREFIX)) return null;
  const number = reference.slice(DOM_SC_PURCHASE_PREFIX.length);
  return DOM_SC_PURCHASE_NUMBER.test(number) ? number : null;
}

export function isDomScPdfUrl(url: URL): boolean {
  if (url.search) return false;
  if (url.origin === DOM_SC_FILE_CACHE) return PDF_PATH.test(url.pathname);
  return url.origin === DOM_SC_FILES && url.pathname.startsWith('/arquivosbd/')
    && PDF_PATH.test(url.pathname.slice('/arquivosbd'.length));
}
