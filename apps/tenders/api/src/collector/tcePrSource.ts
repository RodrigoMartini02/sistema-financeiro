import { promisify } from 'node:util';
import { crc32, inflateRaw } from 'node:zlib';
import { SaxesParser } from 'saxes';
import { payloadHash } from './mapping';
import { readMunicipalFile, readMunicipalVersion, readMunicipalZipEntry, requestMunicipalFile, type MunicipalSourceOptions } from './municipalSourceIo';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

const PIT = 'https://pit.tce.pr.gov.br';
export const TCE_PR_CATALOG = `${PIT}/Dados/DadosConsulta/Consulta`;
const MAX_ZIP_BYTES = 16 * 1024 * 1024;
const MAX_XML_BYTES = 48 * 1024 * 1024;
const PAGE_SIZE = 500;
const ZIP_PREFIX_BYTES = 64 * 1024;
const inflate = promisify(inflateRaw);

const TABLES = {
  notices: {
    element: 'Licitacao', id: 'idLicitacao', year: 'nrAnoLicitacao',
    fields: ['nrLicitacao', 'nrEditalOrigem', 'nranoEditalOrigem', 'dsModalidadeLicitacao', 'dtEdital', 'dtAbertura',
      'vlLicitacao', 'dsTipoSituacaoLicitacao'],
  },
  contracts: {
    element: 'Contrato', id: 'idContrato', year: 'nrAnoContrato',
    fields: ['nrContrato', 'nmContratado', 'nrDocContratado', 'vlContrato', 'dtAssinatura', 'dtInicio', 'dtFim',
      'dsTipoAtoContrato'],
  },
} as const;

export function tcePrRecordLink(row: SourceRow, dataset: MunicipalDataset, year: number): string | null {
  const id = row[TABLES[dataset].id];
  const entity = row['idPessoa'];
  if (typeof id !== 'string' || !/^\d{1,12}$/.test(id) || typeof entity !== 'string' || !/^\d{1,12}$/.test(entity)) return null;
  const params = dataset === 'notices'
    ? new URLSearchParams({ IdEntidade: entity, IdLicitacao: id, NrAnoLicitacao: String(year) })
    : new URLSearchParams({ IdContrato: id, IdEntidade: entity });
  return `${PIT}/${dataset === 'notices' ? 'Licitacao/LicitacaoDetalhes' : 'Contrato/ContratoDetalhes'}/Detalhes?${params}`;
}

export function isTcePrNoticeLink(link: string | null): boolean {
  if (link === TCE_PR_CATALOG) return true;
  const url = link ? URL.parse(link) : null;
  return Boolean(url && url.origin === PIT && !url.username && !url.password && !url.hash
    && url.pathname === '/Licitacao/LicitacaoDetalhes/Detalhes'
    && url.searchParams.size === 3
    && /^\d{1,12}$/.test(url.searchParams.get('IdEntidade') ?? '')
    && /^\d{1,12}$/.test(url.searchParams.get('IdLicitacao') ?? '')
    && /^20\d{2}$/.test(url.searchParams.get('NrAnoLicitacao') ?? ''));
}

function combineContractParties(rows: SourceRow[]): SourceRow[] {
  const contracts = new Map<string, { record: SourceRow; parties: Map<string, SourceRow> }>();
  for (const { nmContratado, nrDocContratado, ...record } of rows) {
    // SIM-AM exports one row per contractor with the same contract ID and total.
    const key = payloadHash(record);
    const contract = contracts.get(key) ?? { record, parties: new Map() };
    if (nmContratado !== undefined || nrDocContratado !== undefined) {
      const party = { nmContratado, nrDocContratado };
      contract.parties.set(payloadHash(party), party);
    }
    contracts.set(key, contract);
  }
  return [...contracts.values()].map(({ record, parties }) => {
    const ordered = [...parties].sort(([left], [right]) => left.localeCompare(right)).map(([, party]) => party);
    return ordered.length > 1 ? { ...record, contratados: ordered } : { ...record, ...ordered[0] };
  });
}

export function parseTcePrTable(xml: Buffer, window: MunicipalWindow, dataset: MunicipalDataset): SourceRow[] {
  const table = TABLES[dataset];
  const municipality = window.municipality.code.slice(0, 6);
  const rows: SourceRow[] = [];
  const parser = new SaxesParser();
  let depth = 0;
  const fields = ['cdIBGE', 'idPessoa', 'nmEntidade', 'dsObjeto', table.id, table.year, ...table.fields];
  parser.on('doctype', () => { throw new Error('Declaração DOCTYPE inesperada no XML do TCE-PR.'); });
  parser.on('text', (value) => {
    if (value.trim()) throw new Error('Texto fora dos campos esperados no XML do TCE-PR.');
  });
  parser.on('cdata', () => { throw new Error('CDATA inesperado no XML do TCE-PR.'); });
  parser.on('opentag', ({ name, attributes }) => {
    depth += 1;
    if (depth === 1 && name === 'root') return;
    if (depth !== 2 || name !== table.element) throw new Error('Tabela inesperada no XML do TCE-PR.');
    if (attributes['cdIBGE'] !== municipality || attributes[table.year] !== String(window.year)) {
      throw new Error('Município ou exercício divergente no XML do TCE-PR.');
    }
    const row: SourceRow = {};
    for (const field of fields) {
      const value = attributes[field]?.trim();
      if (!value) continue;
      if (field === 'nrDocContratado' && value.replace(/\D/g, '').length !== 14) continue;
      row[field] = value;
    }
    rows.push(row);
  });
  parser.on('closetag', () => { depth -= 1; });
  const encoding = xml[0] === 0xff && xml[1] === 0xfe ? 'utf-16le'
    : xml[0] === 0xfe && xml[1] === 0xff ? 'utf-16be' : 'utf-8';
  parser.write(new TextDecoder(encoding, { fatal: true }).decode(xml)).close();
  return dataset === 'contracts' ? combineContractParties(rows) : rows;
}

function rangedRequest(url: string, fetcher: typeof fetch, range: string, options: MunicipalSourceOptions,
  archiveVersion?: string,
) {
  const headers = new Headers({ range, 'Accept-Encoding': 'identity' });
  if (options.previousVersion?.etag) headers.set('If-None-Match', options.previousVersion.etag);
  if (options.previousVersion?.lastModified) headers.set('If-Modified-Since', options.previousVersion.lastModified);
  if (archiveVersion) headers.set('If-Range', archiveVersion);
  return fetcher(url, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
}

function byteInterval(response: Response) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
  return match ? { start: Number(match[1]), end: Number(match[2]), total: Number(match[3]) } : undefined;
}

/** SIM-AM places the main XML first. Fetch it without downloading participant and amendment tables. */
async function readPrimaryTable(url: string, name: string, response: Response, fetcher: typeof fetch): Promise<Buffer> {
  if (response.status !== 206) {
    return readMunicipalZipEntry(await readMunicipalFile(response, MAX_ZIP_BYTES), name, MAX_XML_BYTES);
  }
  const range = byteInterval(response);
  if (!range || range.start !== 0 || !Number.isSafeInteger(range.total) || range.end !== Math.min(range.total, ZIP_PREFIX_BYTES) - 1) {
    throw new Error('Intervalo inicial inválido no ZIP do TCE-PR.');
  }
  const prefix = await readMunicipalFile(response, ZIP_PREFIX_BYTES);
  if (prefix.length !== range.end + 1 || prefix.length < 30 || prefix.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Cabeçalho ZIP inválido no TCE-PR.');
  }
  const flags = prefix.readUInt16LE(6);
  const method = prefix.readUInt16LE(8);
  const checksum = prefix.readUInt32LE(14);
  const compressedSize = prefix.readUInt32LE(18);
  const expandedSize = prefix.readUInt32LE(22);
  const nameEnd = 30 + prefix.readUInt16LE(26);
  const dataStart = nameEnd + prefix.readUInt16LE(28);
  const dataEnd = dataStart + compressedSize;
  if (dataStart > prefix.length || prefix.subarray(30, nameEnd).toString('ascii') !== name ||
    (flags & ~0x0806) !== 0 || (method !== 0 && method !== 8)) {
    // If the provider changes the entry order or layout, use the full parser within the normal bound.
    if (range.total > MAX_ZIP_BYTES) throw new Error('A primeira tabela do pacote do TCE-PR mudou de formato.');
    const full = await requestMunicipalFile(url, fetcher);
    return readMunicipalZipEntry(await readMunicipalFile(full, MAX_ZIP_BYTES), name, MAX_XML_BYTES);
  }
  if (compressedSize > MAX_ZIP_BYTES || expandedSize > MAX_XML_BYTES || dataEnd > range.total) {
    throw new Error('Tabela XML do TCE-PR excedeu o limite ou está incompleta.');
  }
  let compressed = prefix.subarray(dataStart, dataEnd);
  if (dataEnd > prefix.length) {
    const version = readMunicipalVersion(response.headers);
    const validator = version.etag && !version.etag.startsWith('W/') ? version.etag : version.lastModified;
    if (!validator) throw new Error('O ZIP do TCE-PR não informou versão para concluir a leitura.');
    const tail = await rangedRequest(url, fetcher, `bytes=${prefix.length}-${dataEnd - 1}`, {}, validator);
    const interval = byteInterval(tail);
    if (tail.status !== 206 || interval?.start !== prefix.length || interval.end !== dataEnd - 1 || interval.total !== range.total ||
      (version.etag && tail.headers.get('etag') !== version.etag) ||
      (version.lastModified && readMunicipalVersion(tail.headers).lastModified !== version.lastModified)) {
      await tail.body?.cancel();
      throw new Error('O ZIP do TCE-PR mudou durante a leitura da tabela.');
    }
    const remaining = await readMunicipalFile(tail, dataEnd - prefix.length);
    compressed = Buffer.concat([compressed, remaining]);
  }
  if (compressed.length !== compressedSize) throw new Error('Tabela compactada incompleta no TCE-PR.');
  const xml = method === 0 ? compressed : await inflate(compressed, { maxOutputLength: MAX_XML_BYTES });
  if (xml.length !== expandedSize || crc32(xml) !== checksum) throw new Error('A tabela XML do TCE-PR falhou na validação de integridade.');
  return xml;
}

export async function* readTcePrSource(
  window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch, options: MunicipalSourceOptions = {},
): AsyncGenerator<SourceRow[]> {
  const { municipality, year } = window;
  if (municipality.state !== 'PR' || !/^41\d{5}$/.test(municipality.code) || !/^(19|20)\d{2}$/.test(String(year))) {
    throw new Error('Recorte inválido para o TCE-PR.');
  }
  const name = `${year}_${municipality.code.slice(0, 6)}_${TABLES[dataset].element}`;
  const url = `${PIT}/Arquivos/${year}/${name}.zip`;
  const response = await rangedRequest(url, fetcher, `bytes=0-${ZIP_PREFIX_BYTES - 1}`, options);
  if (response.status === 304 && options.previousVersion) {
    options.onVersion?.(options.previousVersion, true);
    return;
  }
  const xml = await readPrimaryTable(url, `${name}.xml`, response, fetcher);
  const rows = parseTcePrTable(xml, window, dataset);
  for (let start = 0; start < rows.length; start += PAGE_SIZE) yield rows.slice(start, start + PAGE_SIZE);
  options.onVersion?.(readMunicipalVersion(response.headers), false);
}
