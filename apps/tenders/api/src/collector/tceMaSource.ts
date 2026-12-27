import { readMunicipalFile, requestMunicipalFile, type MunicipalSourceOptions } from './municipalSourceIo';
import { payloadHash } from './mapping';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';

export const TCE_MA_MURAL = 'https://sinc-contrata.apps.tcema.tc.br/mural';
const TCE_MA_PUBLIC_API = 'https://sinc-contrata-api.apps.tcema.tc.br';
const TCE_MA_PUBLIC_MURAL = 'https://contrata-mural.apps.tcema.tc.br';
const DOCUMENT_ID = /^[A-Za-z0-9_-]{10,100}$/;
const MAX_BYTES = 8 * 1024 * 1024;
/** Uma página só até 2.000 registros: em páginas menores o mural repete registros (ele ignora a ordenação). */
const PAGE_SIZE = 2000;
const MAX_PAGES = 100;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const ENDPOINTS = {
  notices: {
    resource: 'procedimento', year: 'anoProcedimento', entity: 'nomeEnteProcedimento',
    fields: ['idProcedimento', 'cnpjProcedimento', 'nomeEntidadeProcedimento', 'numeroProcesso', 'numeroProcedimento',
      'nomeTipoProcedimento', 'objeto', 'valorEstimado', 'valorSigiloso', 'dataPublicacao', 'dataSessao',
      'idContratacaoPncp', 'statusMuralStr'],
  },
  contracts: {
    resource: 'contrato', year: 'anoContrato', entity: 'nomeEnteContratante',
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

/** O que a leitura do mural aceitou fora do padrão: vai para os detalhes da execução. */
export enum TceMaSourceAdjustment {
  /** Enviado por outro município, mas o procedimento (ou o contratante) é o município pedido. */
  OtherSender = 'otherSenderAccepted',
  /** Reenvio do mesmo edital: ficou só o envio mais recente. */
  ResentDiscarded = 'resentDiscarded',
}

interface MuralRow {
  data: SourceRow;
  id: string;
  sentAt: number;
  noticeKey: string | null;
}

/** Nome comparável: sem acentos, sem diferença de maiúsculas e sem espaços extras. */
function comparableName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toUpperCase();
  return name || null;
}

function submittedAt(value: unknown): number {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

/** A mesma chave do `tceMaNoticeId`: o código do procedimento sem espaços nas pontas (um reenvio já veio com TAB). */
function noticeKey(row: SourceRow): string | null {
  const procedure = row['idProcedimento'];
  if (typeof procedure !== 'string' || !procedure.trim()) return null;
  return [String(row['entidadeId']), String(row['anoProcedimento']), procedure.trim()].join('|');
}

/** Reenvio do mesmo edital: fica o envio mais recente; sem data, conta como o mais antigo; no empate, o maior UUID. */
function latestSubmission(current: MuralRow, candidate: MuralRow): MuralRow {
  if (current.sentAt !== candidate.sentAt) return candidate.sentAt > current.sentAt ? candidate : current;
  return candidate.id.toLowerCase() > current.id.toLowerCase() ? candidate : current;
}

function withoutResubmissions(rows: MuralRow[]): MuralRow[] {
  const latest = new Map<string, MuralRow>();
  for (const row of rows) {
    if (row.noticeKey === null) continue;
    const current = latest.get(row.noticeKey);
    latest.set(row.noticeKey, current ? latestSubmission(current, row) : row);
  }
  return rows.filter((row) => row.noticeKey === null || latest.get(row.noticeKey) === row);
}

/**
 * Lê o mural do município inteiro antes de entregar (plano .plans/tce-ma-mural-fora-do-padrao.md): o mural ignora a
 * ordenação e, em páginas pequenas, repete registros; e o mesmo edital pode ter sido enviado duas vezes.
 */
export async function* readTceMaSource(
  window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch, options: Pick<MunicipalSourceOptions, 'onAdjustment'> = {},
): AsyncGenerator<SourceRow[]> {
  const { municipality, year } = window;
  if (municipality.state !== 'MA' || !/^21\d{5}$/.test(municipality.code) || !Number.isInteger(year) || year < 2000 || year > 2099) {
    throw new Error('Recorte inválido para o mural SINC-Contrata do TCE-MA.');
  }
  const endpoint = ENDPOINTS[dataset];
  const municipalityName = comparableName(municipality.name);
  const ids = new Set<string>();
  const collected: MuralRow[] = [];
  let expectedTotal: number | undefined;
  let otherSender = 0;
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
    for (const row of rows) {
      if (!object(row) || String(row[endpoint.year]) !== String(year) ||
        typeof row['id'] !== 'string' || !UUID.test(row['id']) || ids.has(row['id'])) {
        throw new Error('Município, exercício ou registro divergente no mural do TCE-MA.');
      }
      if (String(row['enteIdEnvio']) !== municipality.code) {
        if (!municipalityName || comparableName(row[endpoint.entity]) !== municipalityName) {
          throw new Error('Município, exercício ou registro divergente no mural do TCE-MA.');
        }
        otherSender += 1;
      }
      ids.add(row['id']);
      const data = Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]]));
      if (dataset === 'contracts') {
        const cnpj = tceMaCompanyDocument(row['contratado']);
        if (cnpj) data['contratado'] = cnpj;
        else delete data['contratado'];
      }
      if (data['valorSigiloso'] === true) delete data['valorEstimado'];
      collected.push({ data, id: row['id'], sentAt: submittedAt(row['dataEnvio']), noticeKey: dataset === 'notices' ? noticeKey(row) : null });
    }
    if (ids.size !== total) continue;

    const kept = dataset === 'notices' ? withoutResubmissions(collected) : collected;
    if (otherSender) options.onAdjustment?.(TceMaSourceAdjustment.OtherSender, otherSender);
    if (kept.length < collected.length) options.onAdjustment?.(TceMaSourceAdjustment.ResentDiscarded, collected.length - kept.length);
    for (let offset = 0; offset < kept.length; offset += PAGE_SIZE) {
      yield kept.slice(offset, offset + PAGE_SIZE).map((row) => row.data);
    }
    return;
  }
  throw new Error('O mural do TCE-MA ainda tem páginas pendentes no recorte.');
}
