import { parse } from 'csv-parse/sync';
import { readMunicipalFile, readMunicipalVersion, readMunicipalZipEntry, requestMunicipalFile, type MunicipalSourceOptions } from './municipalSourceIo';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

const ROOT = 'https://dados.tce.rs.gov.br';
const AGENCIES_URL = `${ROOT}/dados/auxiliar/orgaos_auditados_rs.csv`;
const MAX_ZIP_BYTES = 4 * 1024 * 1024;
const MAX_CSV_BYTES = 16 * 1024 * 1024;
const BATCH_SIZE = 500;
const TABLES = { notices: 'licitacao', contracts: 'contrato' } as const;
const DETAIL_FIELDS = {
  notices: { entry: 'P10_ID_LICITACAO', keys: ['CD_ORGAO', 'NR_LICITACAO', 'ANO_LICITACAO', 'CD_TIPO_MODALIDADE'], document: 'documento_lic.csv' },
  contracts: { entry: 'P23_ID_CONTRATO', keys: ['CD_ORGAO', 'NR_CONTRATO', 'ANO_CONTRATO', 'TP_INSTRUMENTO'], document: 'documento_con.csv' },
} as const;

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

export function tceRsDetailLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  if (!url || url.origin !== 'https://portal.tce.rs.gov.br' || url.username || url.password ||
    url.pathname !== '/aplicprod/f' || !/^50500:(10|23):/.test(url.searchParams.get('p') ?? '')) return null;
  return url.href;
}

function tceRsDocumentReference(link: string | null, dataset: MunicipalDataset) {
  const detail = tceRsDetailLink(link);
  if (!detail) return null;
  const [, , , , , , keys, data] = new URL(detail).searchParams.get('p')?.split(':') ?? [];
  const fields = keys?.split(',') ?? [];
  const values = data?.split(',') ?? [];
  const entry = values[fields.indexOf(DETAIL_FIELDS[dataset].entry)];
  const agency = values[fields.indexOf('F50500_CD_ORGAO')];
  return entry && /^\d{1,12}$/.test(entry) && agency && /^\d{1,10}$/.test(agency) ? { entry, agency } : null;
}

export function isTceRsDocumentLink(url: URL): boolean {
  return url.origin === 'https://portal.tce.rs.gov.br' && !url.username && !url.password && !url.search && !url.hash
    && /^\/app\/silicon-download\/documento_(?:contrato|licitacao)\/[1-9]\d{0,11}$/.test(url.pathname);
}

async function readTceRsDocumentBundle(link: string | null, dataset: MunicipalDataset, fetcher: typeof fetch) {
  const reference = tceRsDocumentReference(link, dataset);
  if (!reference) return null;
  const table = TABLES[dataset];
  const { keys, document } = DETAIL_FIELDS[dataset];
  const response = await fetcher(`${ROOT}/dados/licitacon/${table}/orgao/${reference.agency}.csv.zip`, {
    signal: AbortSignal.timeout(8_000),
    redirect: 'error',
  });
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  const archive = await readMunicipalFile(response, MAX_ZIP_BYTES);
  const records = rowsFromCsv(await readMunicipalZipEntry(archive, `${table}.csv`, MAX_CSV_BYTES), [...keys, 'LINK_LICITACON_CIDADAO']);
  const record = records.find((row) => typeof row['LINK_LICITACON_CIDADAO'] === 'string'
    && tceRsDocumentReference(row['LINK_LICITACON_CIDADAO'], dataset)?.entry === reference.entry);
  if (!record) return null;
  const files = rowsFromCsv(await readMunicipalZipEntry(archive, document, MAX_CSV_BYTES), [...keys, 'ARQUIVO_URL_DOWNLOAD']);
  return { archive, record, files: files.filter((row) => keys.every((key) => row[key] === record[key])) };
}

function documentFromRsRow(row: SourceRow, table: 'contrato' | 'licitacao') {
  const url = typeof row['ARQUIVO_URL_DOWNLOAD'] === 'string' ? URL.parse(row['ARQUIVO_URL_DOWNLOAD']) : null;
  if (!url || !isTceRsDocumentLink(url) || !url.pathname.includes(`/documento_${table}/`)) return null;
  const timestamp = String(row['ARQUIVO_TIMESTAMP'] ?? '').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  const publishedAt = timestamp ? `${timestamp[1]}-${timestamp[2]}-${timestamp[3]}T${timestamp[4]}:${timestamp[5]}:${timestamp[6]}-03:00` : null;
  return { url: url.href, kind: null, title: String(row['NOME_ARQUIVO_DOCUMENTO'] ?? '').trim() || null, publishedAt };
}

export async function readTceRsDocuments(link: string | null, dataset: MunicipalDataset, fetcher: typeof fetch) {
  const bundle = await readTceRsDocumentBundle(link, dataset, fetcher);
  return bundle?.files.flatMap((row) => documentFromRsRow(row, TABLES[dataset]) ?? []) ?? [];
}

export async function readTceRsContractEvidence(link: string, fetcher: typeof fetch) {
  const bundle = await readTceRsDocumentBundle(link, 'contracts', fetcher);
  if (!bundle) return null;
  const keys = ['NR_LICITACAO', 'ANO_LICITACAO', 'CD_TIPO_MODALIDADE'];
  const fullKeys = [...DETAIL_FIELDS.contracts.keys, ...keys];
  const alters = rowsFromCsv(await readMunicipalZipEntry(bundle.archive, 'alteracao.csv', MAX_CSV_BYTES), [...fullKeys, 'SQ_EVENTO']);
  const files = bundle.files.flatMap((row) => {
    if (!fullKeys.every((key) => key in row && key in bundle.record && row[key] === bundle.record[key])) return [];
    const file = documentFromRsRow(row, 'contrato');
    return file ? [{ ...file, event: String(row['ID_EVENTO_CONTRATO'] ?? ''), documentKind: String(row['CD_TIPO_DOCUMENTO'] ?? '') }] : [];
  });
  return {
    record: bundle.record,
    files,
    alters: alters.filter((row) => fullKeys.every((key) => key in bundle.record && row[key] === bundle.record[key])),
  };
}

export async function* readTceRsSource(
  window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch, options: MunicipalSourceOptions = {},
): AsyncGenerator<SourceRow[]> {
  const code = window.agencyCode;
  if (!code || !/^\d{1,10}$/.test(code)) throw new Error('Informe o código oficial do órgão municipal no TCE-RS.');
  const table = TABLES[dataset];
  const response = await requestMunicipalFile(`${ROOT}/dados/licitacon/${table}/orgao/${code}.csv.zip`, fetcher, options.previousVersion);
  if (response.status === 304 && options.previousVersion) {
    options.onVersion?.(options.previousVersion, true);
    return;
  }
  const archive = await readMunicipalFile(response, MAX_ZIP_BYTES);
  const agencies = rowsFromCsv(await readMunicipalFile(await requestMunicipalFile(AGENCIES_URL, fetcher), MAX_CSV_BYTES),
    ['CD_ORGAO', 'ESFERA', 'CD_MUNICIPIO_IBGE', 'CNPJ']);
  const agency = agencies.find((row) => row['CD_ORGAO'] === code);
  if (agency?.['ESFERA'] !== 'MUNICIPAL' || agency['CD_MUNICIPIO_IBGE'] !== window.municipality.code) {
    throw new Error('Órgão fora do município ou esfera configurados no TCE-RS.');
  }
  const year = dataset === 'notices' ? 'ANO_LICITACAO' : 'ANO_CONTRATO';
  const number = dataset === 'notices' ? 'NR_LICITACAO' : 'NR_CONTRATO';
  const kind = dataset === 'notices' ? 'CD_TIPO_MODALIDADE' : 'TP_INSTRUMENTO';
  const rows = rowsFromCsv(await readMunicipalZipEntry(archive, `${table}.csv`, MAX_CSV_BYTES), ['CD_ORGAO', year, number, kind, 'DS_OBJETO']);
  if (rows.some((row) => row['CD_ORGAO'] !== code || !/^\d{4}$/.test(String(row[year])))) {
    throw new Error('O pacote do TCE-RS contém órgão ou ano inválido.');
  }
  const scoped = rows.filter((row) => Number(row[year]) === window.year);
  for (let start = 0; start < scoped.length; start += BATCH_SIZE) {
    yield scoped.slice(start, start + BATCH_SIZE).map((row) => ({ ...row, agencyCnpj: agency['CNPJ'] }));
  }
  options.onVersion?.(readMunicipalVersion(response.headers), false);
}
