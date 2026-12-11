import { readMunicipalFile, requestMunicipalFile } from './municipalSourceIo';
import { payloadHash } from './mapping';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

export const TCE_MA_MURAL = 'https://sinc-contrata.apps.tcema.tc.br/mural';
const TCE_MA_PUBLIC_API = 'https://sinc-contrata-api.apps.tcema.tc.br';
const TCE_MA_PUBLIC_MURAL = 'https://contrata-mural.apps.tcema.tc.br';
const DOCUMENT_ID = /^[A-Za-z0-9_-]{10,100}$/;
const MAX_BYTES = 8 * 1024 * 1024;
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const ENDPOINTS = {
  notices: {
    resource: 'procedimento', year: 'anoProcedimento',
    fields: ['idProcedimento', 'cnpjProcedimento', 'nomeEntidadeProcedimento', 'numeroProcesso', 'numeroProcedimento',
      'nomeTipoProcedimento', 'objeto', 'valorEstimado', 'valorSigiloso', 'dataPublicacao', 'dataSessao',
      'idContratacaoPncp', 'statusMuralStr'],
  },
  contracts: {
    resource: 'contrato', year: 'anoContrato',
    fields: ['idContrato', 'cnpjContratante', 'nomeEntidadeContratante', 'numeroProcesso', 'numeroContrato',
      'objeto', 'valor', 'dataAssinatura', 'dataInicio', 'dataFim', 'dataPublicacao', 'idContratoPncp',
      'entidadeIdProcedimento', 'anoProcedimento', 'idProcedimento', 'nomeContratado', 'contratado'],
  },
} as const;

function object(value: unknown): value is SourceRow {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function tceMaRecordLink(dataset: MunicipalDataset, row: SourceRow): string {
  const document = row['idGdriveUploadDocumento'];
  if (typeof document === 'string' && DOCUMENT_ID.test(document)) {
    return `${TCE_MA_PUBLIC_API}/arquivo/download?${new URLSearchParams({ gDriveId: document })}`;
  }
  const value = row['id'];
  const resource = ENDPOINTS[dataset].resource;
  return typeof value === 'string' && UUID.test(value) ? `${TCE_MA_MURAL}/visualizar-${resource}/${value}` : `${TCE_MA_MURAL}/${resource}`;
}

export function tceMaPdfLink(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  if (url?.origin === TCE_MA_PUBLIC_MURAL && !url.username && !url.password && !url.search && !url.hash) {
    return /^\/api\/v1\/mural\/documentos\/[A-Za-z0-9_-]{10,100}\/download$/.test(url.pathname) ? url.href : null;
  }
  if (!url || url.origin !== TCE_MA_PUBLIC_API || url.username || url.password || url.hash || url.pathname !== '/arquivo/download' ||
    url.searchParams.size !== 1 || !DOCUMENT_ID.test(url.searchParams.get('gDriveId') ?? '')) return null;
  return url.href;
}

export function tceMaPublicContractId(value: string | null): string | null {
  const url = value && URL.parse(value);
  if (!url || url.username || url.password) return null;
  const id = url.origin === TCE_MA_PUBLIC_MURAL && url.pathname === '/contratos'
    ? url.searchParams.get('contrato') : url.origin === 'https://sinc-contrata.apps.tcema.tc.br'
      ? /^\/mural\/visualizar-contrato\/(.+)$/.exec(url.pathname)?.[1] : null;
  return id && UUID.test(id) ? id : null;
}

export async function readTceMaPublicContract(id: string, fetcher: typeof fetch) {
  if (!UUID.test(id)) throw new Error('Referência de contrato do TCE-MA inválida.');
  const base = `${TCE_MA_PUBLIC_MURAL}/api/v1/mural/contratos/${id}`;
  const read = async (path: string) => JSON.parse((await readMunicipalFile(await fetcher(`${base}${path}`, {
    redirect: 'error', signal: AbortSignal.timeout(8_000),
  }), MAX_BYTES)).toString('utf8')) as unknown;
  const header = await read('');
  if (!object(header) || header['id'] !== id) throw new Error('Contrato do TCE-MA divergente.');
  const terms: SourceRow[] = [];
  for (const kind of ['alteracoes', 'substitutivos'] as const) {
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const data = await read(`/${kind}?page=${page}&size=100`);
      if (!object(data) || data['page'] !== page || !Array.isArray(data['items'])
        || !Number.isInteger(data['totalPages']) || !data['items'].every(object)) throw new Error('Página de termos inválida no TCE-MA.');
      terms.push(...data['items'].map((term) => ({ ...term, archiveKind: kind })));
      if (page + 1 >= Number(data['totalPages'])) break;
      if (page === MAX_PAGES - 1) throw new Error('A consulta de termos do TCE-MA excedeu o limite de páginas.');
    }
  }
  return { header, terms };
}

export function tceMaPublicDocument(value: unknown): string | null {
  return typeof value === 'string' && DOCUMENT_ID.test(value) ? `${TCE_MA_PUBLIC_MURAL}/api/v1/mural/documentos/${value}/download` : null;
}

export function tceMaNoticeId(window: MunicipalWindow, agency: unknown, year: unknown, procedure: unknown): string | null {
  if ((typeof agency !== 'number' && typeof agency !== 'string') || !/^\d+$/.test(String(agency)) ||
    (typeof year !== 'number' && typeof year !== 'string') || !/^20\d{2}$/.test(String(year)) ||
    typeof procedure !== 'string' || !procedure.trim()) return null;
  return payloadHash([window.municipality.code, String(agency), String(year), procedure.trim()]);
}

export function tceMaCompanyDocument(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const digits = value.replace(/[^0-9]/g, '');
  return /^\d{14}$/.test(digits) ? digits : undefined;
}

export async function* readTceMaSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch): AsyncGenerator<SourceRow[]> {
  const { municipality, year } = window;
  if (municipality.state !== 'MA' || !/^21\d{5}$/.test(municipality.code) || !Number.isInteger(year) || year < 2000 || year > 2099) {
    throw new Error('Recorte inválido para o mural SINC-Contrata do TCE-MA.');
  }
  const endpoint = ENDPOINTS[dataset];
  const ids = new Set<string>();
  let expectedTotal: number | undefined;
  const fields = ['id', 'entidadeId', 'enteIdEnvio', 'idGdriveUploadDocumento', endpoint.year, ...endpoint.fields];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const search = new URLSearchParams({ enteId: municipality.code, [endpoint.year]: String(year), page: String(page), size: String(PAGE_SIZE) });
    const response = await requestMunicipalFile(`${TCE_MA_PUBLIC_API}/${endpoint.resource}/filtrar/mural?${search}`, fetcher);
    const result: unknown = JSON.parse((await readMunicipalFile(response, MAX_BYTES)).toString('utf8'));
    if (!object(result) || !Array.isArray(result['content'])) throw new Error('Estrutura inesperada no mural do TCE-MA.');
    const total = result['totalElements'];
    const rows: unknown[] = result['content'];
    if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 || (expectedTotal !== undefined && total !== expectedTotal) ||
      result['number'] !== page || result['numberOfElements'] !== rows.length || result['size'] !== PAGE_SIZE ||
      result['totalPages'] !== Math.ceil(total / PAGE_SIZE) || rows.length !== Math.min(PAGE_SIZE, Math.max(0, total - page * PAGE_SIZE))) {
      throw new Error('Página ou total inconsistente no mural do TCE-MA.');
    }
    expectedTotal = total;
    const sanitized = rows.map((row) => {
      if (!object(row) || String(row['enteIdEnvio']) !== municipality.code || String(row[endpoint.year]) !== String(year) ||
        typeof row['id'] !== 'string' || !UUID.test(row['id']) || ids.has(row['id'])) {
        throw new Error('Município, exercício ou registro divergente no mural do TCE-MA.');
      }
      ids.add(row['id']);
      const data = Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]]));
      if (dataset === 'contracts') {
        const cnpj = tceMaCompanyDocument(row['contratado']);
        if (cnpj) data['contratado'] = cnpj;
        else delete data['contratado'];
      }
      if (data['valorSigiloso'] === true) delete data['valorEstimado'];
      return data;
    });
    if (sanitized.length) yield sanitized;
    if (ids.size === total) return;
  }
  throw new Error('O mural do TCE-MA ainda tem páginas pendentes no recorte.');
}
