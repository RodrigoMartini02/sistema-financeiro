import { parse } from 'csv-parse/sync';
import { fromBuffer, type ZipFile } from 'yauzl';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

const ROOT = 'https://dados.tce.rs.gov.br';
const AGENCIES_URL = `${ROOT}/dados/auxiliar/orgaos_auditados_rs.csv`;
const MAX_ZIP_BYTES = 4 * 1024 * 1024;
const MAX_CSV_BYTES = 16 * 1024 * 1024;
const BATCH_SIZE = 500;
const SOURCE_TIMEOUT_MS = 30_000;

export interface SourceVersion {
  etag?: string;
  lastModified?: string;
}

export interface MunicipalSourceOptions {
  previousVersion?: SourceVersion;
  onVersion?: (version: SourceVersion, unchanged: boolean) => void;
}

const TABLES = { notices: 'licitacao', contracts: 'contrato' } as const;

async function request(url: string, fetcher: typeof fetch, version?: SourceVersion): Promise<Response> {
  const headers = new Headers();
  if (version?.etag) headers.set('If-None-Match', version.etag);
  if (version?.lastModified) headers.set('If-Modified-Since', version.lastModified);
  return fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS) });
}

async function readBounded(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error(`TCE-RS retornou HTTP ${response.status}, sem corpo ou com arquivo acima do limite do piloto.`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('O arquivo do TCE-RS excedeu o limite do piloto.');
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Abre uma única tabela, sem extrair caminhos ou arquivos auxiliares do ZIP. */
function openTable(buffer: Buffer, name: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return reject(error ?? new Error('ZIP do TCE-RS inválido.'));
      const fail = (cause: Error) => {
        zip.close();
        reject(cause);
      };
      zip.on('error', fail);
      zip.once('end', () => fail(new Error(`O pacote do TCE-RS está sem ${name}.`)));
      zip.on('entry', (entry) => {
        if (entry.fileName.toLowerCase() !== name) return zip.readEntry();
        if (entry.uncompressedSize > MAX_CSV_BYTES) return fail(new Error('A tabela do TCE-RS excedeu o limite do piloto.'));
        readTableEntry(zip, entry).then((contents) => {
          zip.close();
          resolve(contents);
        }, fail);
      });
      zip.readEntry();
    });
  });
}

async function readTableEntry(zip: ZipFile, entry: import('yauzl').Entry): Promise<Buffer> {
  const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) => {
    zip.openReadStream(entry, (error, readable) => {
      if (error || !readable) reject(error ?? new Error('Tabela inacessível no ZIP do TCE-RS.'));
      else resolve(readable);
    });
  });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_CSV_BYTES) throw new Error('A tabela expandida do TCE-RS excedeu o limite.');
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, size);
}

function rowsFromCsv(buffer: Buffer, required: readonly string[]): SourceRow[] {
  let csv: string;
  try {
    csv = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    csv = new TextDecoder('windows-1252').decode(buffer);
  }
  let foundHeader = false;
  const rows = parse(csv, {
    bom: true, skip_empty_lines: true, max_record_size: 256 * 1024,
    columns: (header: string[]) => {
      foundHeader = required.every((field) => header.includes(field));
      if (!foundHeader || new Set(header).size !== header.length) throw new Error('Cabeçalho inesperado no catálogo do TCE-RS.');
      return header;
    },
  }) as SourceRow[];
  if (!foundHeader) throw new Error('Catálogo do TCE-RS sem cabeçalho.');
  return rows;
}

function readVersion(headers: Headers): SourceVersion {
  const etag = headers.get('etag');
  const lastModified = headers.get('last-modified');
  return {
    ...(etag && /^(?:W\/)?"[^"\r\n]{1,150}"$/.test(etag) ? { etag } : {}),
    ...(lastModified && Number.isFinite(Date.parse(lastModified)) ? { lastModified: new Date(lastModified).toUTCString() } : {}),
  };
}

export function tceRsDetailLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  if (!url || url.origin !== 'https://portal.tce.rs.gov.br' || url.username || url.password ||
    url.pathname !== '/aplicprod/f' || !/^50500:(10|23):/.test(url.searchParams.get('p') ?? '')) return null;
  return url.href;
}

export async function* readTceRsSource(
  window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch, options: MunicipalSourceOptions = {},
): AsyncGenerator<SourceRow[]> {
  const code = window.agencyCode;
  if (!code || !/^\d{1,10}$/.test(code)) throw new Error('Informe o código oficial do órgão municipal no TCE-RS.');
  const table = TABLES[dataset];
  const response = await request(`${ROOT}/dados/licitacon/${table}/orgao/${code}.csv.zip`, fetcher, options.previousVersion);
  if (response.status === 304 && options.previousVersion) {
    options.onVersion?.(options.previousVersion, true);
    return;
  }
  const archive = await readBounded(response, MAX_ZIP_BYTES);
  const agencies = rowsFromCsv(await readBounded(await request(AGENCIES_URL, fetcher), MAX_CSV_BYTES),
    ['CD_ORGAO', 'ESFERA', 'CD_MUNICIPIO_IBGE', 'CNPJ']);
  const agency = agencies.find((row) => row['CD_ORGAO'] === code);
  if (agency?.['ESFERA'] !== 'MUNICIPAL' || agency['CD_MUNICIPIO_IBGE'] !== window.municipality.code) {
    throw new Error('Órgão fora do município ou esfera configurados no TCE-RS.');
  }
  const year = dataset === 'notices' ? 'ANO_LICITACAO' : 'ANO_CONTRATO';
  const number = dataset === 'notices' ? 'NR_LICITACAO' : 'NR_CONTRATO';
  const kind = dataset === 'notices' ? 'CD_TIPO_MODALIDADE' : 'TP_INSTRUMENTO';
  const rows = rowsFromCsv(await openTable(archive, `${table}.csv`), ['CD_ORGAO', year, number, kind, 'DS_OBJETO']);
  if (rows.some((row) => row['CD_ORGAO'] !== code || !/^\d{4}$/.test(String(row[year])))) {
    throw new Error('O pacote do TCE-RS contém órgão ou ano inválido.');
  }
  const scoped = rows.filter((row) => Number(row[year]) === window.year);
  for (let start = 0; start < scoped.length; start += BATCH_SIZE) {
    yield scoped.slice(start, start + BATCH_SIZE).map((row) => ({ ...row, agencyCnpj: agency['CNPJ'] }));
  }
  options.onVersion?.(readVersion(response.headers), false);
}
