import { readMunicipalFile } from '../collector/municipalSourceIo';
import type { StoredContract } from '../contractStore/layout';
import { RequestInputError } from '../utils/requestInput';
import type { OfficialDocument } from './officialDocuments';

const FEDERAL_PORTAL = 'https://contratos.comprasnet.gov.br';
const CONTRACTS_PAGE = `${FEDERAL_PORTAL}/transparencia/contratos`;
const RESPONSE_LIMIT = 2 * 1024 * 1024;

export function isFederalDocumentLink(url: URL): boolean {
  return url.origin === FEDERAL_PORTAL && !url.username && !url.password && !url.search && !url.hash
    && /^\/transparencia\/arquivos\/[1-9]\d{0,11}\/download$/.test(url.pathname);
}

function plainText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim() : '';
}

function federalContractNumber(raw: string | null): string | null {
  const number = raw?.trim().toUpperCase() ?? '';
  if (/^\d{4}NE\d{6}$/.test(number)) return number;
  const match = /^(\d{1,5})\/(\d{4})$/.exec(number);
  return match ? `${match[1]!.padStart(5, '0')}/${match[2]}` : null;
}

function filesFromTable(table: string): OfficialDocument[] {
  const files = new Map<string, OfficialDocument>();
  for (const [, row] of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const link = row?.match(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    const url = link?.[1] ? URL.parse(link[1], FEDERAL_PORTAL) : null;
    if (!url || !isFederalDocumentLink(url) || files.has(url.href)) continue;
    const date = row?.match(/\b(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2}:\d{2})\b/);
    files.set(url.href, {
      sequence: files.size + 1,
      url: url.href,
      title: plainText(link?.[2]) || null,
      typeName: null,
      publishedAt: date ? `${date[3]}-${date[2]}-${date[1]}T${date[4]}-03:00` : null,
    });
  }
  return [...files.values()];
}

/** A consulta pública devolve a coluna Arquivos com os links marcados como públicos pelo órgão. */
export async function readFederalDocuments(
  contract: Pick<StoredContract, 'unitCode' | 'contractNumber' | 'processNumber' | 'supplierDocument'>,
  fetcher: typeof fetch = fetch,
): Promise<OfficialDocument[]> {
  const unit = contract.unitCode;
  const number = federalContractNumber(contract.contractNumber);
  if (!unit || !/^\d{1,8}$/.test(unit) || !number) return [];

  const signal = AbortSignal.timeout(8_000);
  try {
    const page = await fetcher(CONTRACTS_PAGE, { signal, redirect: 'error' });
    const cookies = page.headers.getSetCookie().map((cookie) => cookie.split(';', 1)[0]).join('; ');
    const html = (await readMunicipalFile(page, RESPONSE_LIMIT)).toString('utf8');
    const token = html.match(/<meta\b[^>]*\bname="csrf-token"\s+content="([a-z\d]{20,100})"/i)?.[1];
    if (!token || !cookies) throw new Error('A consulta pública não iniciou a sessão.');

    const query = new URLSearchParams({ unidade: unit, numero: number });
    const result = await fetcher(`${CONTRACTS_PAGE}/search?${query}`, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: {
        Accept: 'application/json',
        Cookie: cookies,
        Referer: CONTRACTS_PAGE,
        'X-CSRF-TOKEN': token,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: new URLSearchParams({ draw: '1', start: '0', length: '20' }),
    });
    const { data, recordsFiltered } = JSON.parse((await readMunicipalFile(result, RESPONSE_LIMIT)).toString('utf8')) as {
      data?: unknown;
      recordsFiltered?: unknown;
    };
    if (!Array.isArray(data) || typeof recordsFiltered !== 'number') throw new Error('Resultado inesperado da consulta pública.');
    if (recordsFiltered > data.length) return [];
    const process = contract.processNumber?.replace(/\W/g, '');
    const supplier = contract.supplierDocument?.replace(/\D/g, '');
    const rows = data.filter((row: unknown) => Array.isArray(row)
      && plainText(row[1]).match(/^\d+/)?.[0] === unit
      && federalContractNumber(plainText(row[5])) === number
      && (process ? plainText(row[16]).replace(/\W/g, '') === process
        : !supplier || plainText(row[15]).split(' - ')[0]?.replace(/\D/g, '') === supplier));
    if (rows.length !== 1) return [];
    const table: unknown = rows[0][37];
    return typeof table === 'string' ? filesFromTable(table) : [];
  } catch {
    throw new RequestInputError('Não foi possível consultar os arquivos do portal oficial agora.', 503);
  }
}
