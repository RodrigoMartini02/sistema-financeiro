import { parse } from 'csv-parse/sync';
import { readMunicipalFile, readMunicipalVersion, readMunicipalZipEntry, requestMunicipalFile, type MunicipalSourceOptions } from './municipalSourceIo';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

const ROOT = 'https://dados.tce.rs.gov.br';
const AGENCIES_URL = `${ROOT}/dados/auxiliar/orgaos_auditados_rs.csv`;
const MAX_ZIP_BYTES = 4 * 1024 * 1024;
const MAX_CSV_BYTES = 16 * 1024 * 1024;
const BATCH_SIZE = 500;
const TABLES = { notices: 'licitacao', contracts: 'contrato' } as const;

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
