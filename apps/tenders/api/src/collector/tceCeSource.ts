import { payloadHash } from './mapping';
import { normalizeCnpj } from './federalMapping';
import { readMunicipalFile, requestMunicipalFile } from './municipalSourceIo';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

export const TCE_CE_SIM = 'https://api-dados-abertos.tce.ce.gov.br/sim/';
const PAGE_SIZE = 1_000;
const MAX_PAGES = 50;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const ENDPOINTS = {
  notices: {
    path: 'processos_administrativos_contratacoes',
    date: 'data_realizacao_autuacao_licitacao',
    fields: ['numero_licitacao', 'data_emissao_edital', 'descricao_objeto_licitacao', 'valor_orcado_estimado',
      'modalidade_processo_administrativo', 'numero_id_contratacao_pncp'],
  },
  contracts: {
    path: 'contratos',
    date: 'data_contrato',
    fields: ['numero_contrato', 'tipo_contrato', 'modalide_contrato', 'numero_contrato_original',
      'data_inicio_vigencia_contrato', 'data_fim_vigencia_contrato', 'descricao_objeto_contrato', 'valor_total_contrato',
      'data_autuacao_processo_adm', 'numero_processo_adm', 'numero_id_contrato_pncp'],
  },
} as const;
const PUBLICATIONS = 'publicacoes_processos_administrativos_contratacoes';

/** O SIM publica o controle do PNCP também como uma sequência contínua de dígitos. */
export function normalizeSimPncpControl(raw: unknown, kind: '1' | '2'): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  const match = /^(\d{14})-([12])-(\d{6,10})\/(20\d{2})$/.exec(value)
    ?? /^(\d{14})([12])(\d{6,10})(20\d{2})$/.exec(value);
  if (!match || match[2] !== kind || normalizeCnpj(match[1]) !== match[1] || Number(match[3]) < 1) return null;
  return `${match[1]}-${kind}-${match[3]}/${match[4]}`;
}

function isSourceRow(value: unknown): value is SourceRow {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function querySim(path: string, params: URLSearchParams, fetcher: typeof fetch): Promise<SourceRow[]> {
  const response = await requestMunicipalFile(`${TCE_CE_SIM}${path}?${params}`, fetcher);
  const body: unknown = JSON.parse((await readMunicipalFile(response, MAX_RESPONSE_BYTES)).toString('utf8'));
  if (!isSourceRow(body) || body['name'] !== `dv_${path}` || !Array.isArray(body['elements']) ||
    body['__errors__'] !== undefined || !body['elements'].every(isSourceRow)) {
    throw new Error('O SIM do TCE-CE retornou uma estrutura inesperada.');
  }
  return body['elements'];
}

function yearOfDate(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) ? value.slice(0, 4) : undefined;
}

function numberOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function reference(date: unknown, number: unknown): string | undefined {
  const trimmed = numberOf(number);
  return yearOfDate(date) && trimmed ? `${String(date).slice(0, 10)}/${trimmed}` : undefined;
}

async function* readPages(
  path: string, dateField: string, year: string, code: string, fetcher: typeof fetch,
): AsyncGenerator<SourceRow[]> {
  const pages = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({ codigo_municipio: code, data_inicio: `${year}0101`, data_fim: `${year}1231`,
      '$count': String(PAGE_SIZE), '$start_index': String(page * PAGE_SIZE) });
    const rows = await querySim(path, params, fetcher);
    if (rows.length > PAGE_SIZE || rows.some((row) => row['codigo_municipio'] !== code || yearOfDate(row[dateField]) !== year)) {
      throw new Error('Página, município ou ano divergente no SIM do TCE-CE.');
    }
    if (rows.length === 0) return;
    const fingerprint = payloadHash(rows.map((row) => payloadHash(row)).sort());
    if (pages.has(fingerprint)) throw new Error('O SIM do TCE-CE repetiu uma página.');
    pages.add(fingerprint);
    yield rows;
    if (rows.length < PAGE_SIZE) return;
  }
  throw new Error('O SIM do TCE-CE ainda tem páginas pendentes no recorte.');
}

async function readPublicationDates(year: string, code: string, fetcher: typeof fetch): Promise<Map<string, string>> {
  const dates = new Map<string, string>();
  for await (const page of readPages(PUBLICATIONS, 'data_realizacao_licitacao', year, code, fetcher)) {
    for (const row of page) {
      const key = reference(row['data_realizacao_licitacao'], row['numero_licitacao']);
      const value = row['data_publicacao_edital'];
      if (!key || typeof value !== 'string' || !yearOfDate(value)) continue;
      const day = value.slice(0, 10);
      if (!dates.has(key) || day < dates.get(key)!) dates.set(key, day);
    }
  }
  return dates;
}

export async function* readTceCeSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch): AsyncGenerator<SourceRow[]> {
  const { municipality, year } = window;
  if (municipality.state !== 'CE' || !/^23\d{5}$/.test(municipality.code) || !/^(19|20)\d{2}$/.test(String(year))) {
    throw new Error('Recorte inválido para o SIM do TCE-CE.');
  }
  const cities = await querySim('municipios', new URLSearchParams({ codigo_municipio_ibge: municipality.code }), fetcher);
  const code = cities[0]?.['codigo_municipio'];
  if (cities.length !== 1 || cities[0]?.['codigo_municipio_ibge'] !== municipality.code || typeof code !== 'string' || !/^\d{3}$/.test(code)) {
    throw new Error('Município sem código inequívoco no SIM do TCE-CE.');
  }
  const endpoint = ENDPOINTS[dataset];
  const publicationDates = dataset === 'notices' ? await readPublicationDates(String(year), code, fetcher) : undefined;
  const fields = ['codigo_municipio', endpoint.date, ...endpoint.fields];
  for await (const page of readPages(endpoint.path, endpoint.date, String(year), code, fetcher)) {
    yield page.map((raw) => {
      const row = Object.fromEntries(fields.filter((field) => raw[field] !== undefined).map((field) => [field, raw[field]]));
      const key = reference(raw[endpoint.date], raw['numero_licitacao']);
      const day = key ? publicationDates?.get(key) : undefined;
      return day ? { ...row, data_publicacao_edital: day } : row;
    });
  }
}
