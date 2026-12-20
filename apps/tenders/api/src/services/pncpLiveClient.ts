import { mapPncpRecord } from '../collector/mapping';
import { mapPncpContract } from '../collector/contractMapping';
import { RequestInputError } from '../utils/requestInput';
import { pncpOrigin } from '../pncpEndpoints';

const NOTICE_CONTROL = /^(\d{14})-1-(\d{6})\/(\d{4})$/;
const CONTRACT_CONTROL = /^(\d{14})-2-(\d{6,10})\/(\d{4})$/;

export class PncpLiveUnavailable extends RequestInputError {
  readonly code = 'PNCP_LIVE_UNAVAILABLE';

  constructor() {
    super('A fonte oficial está indisponível para esta consulta. Tente de novo ou consulte o acervo do FinGerence.', 503);
  }
}

async function readJson(path: string, params: URLSearchParams, signal: AbortSignal, fetcher: typeof fetch, detail = false) {
  try {
    const url = new URL(path, pncpOrigin());
    url.search = params.toString();
    const response = await fetcher(url, { headers: { accept: 'application/json' }, signal, redirect: 'error' });
    if (response.status === 204 || (detail && response.status === 404)) return null;
    if (!response.ok) throw new PncpLiveUnavailable();
    return await response.json() as unknown;
  } catch {
    throw new PncpLiveUnavailable();
  }
}

export async function readPncpLivePage(
  path: '/api/search/' | '/api/consulta/v1/contratacoes/publicacao' | '/api/consulta/v1/contratos',
  query: URLSearchParams, signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<{ items: unknown[]; hasNext: boolean }> {
  const result = await readJson(path, query, signal, fetcher);
  if (result === null) return { items: [], hasNext: false };
  if (typeof result !== 'object') throw new PncpLiveUnavailable();
  if (path === '/api/search/') {
    if (!('items' in result) || !Array.isArray(result.items) || !('total' in result) || typeof result.total !== 'number') {
      throw new PncpLiveUnavailable();
    }
    const end = (Number(query.get('pagina')) - 1) * Number(query.get('tam_pagina')) + result.items.length;
    return { items: result.items, hasNext: end < result.total };
  }
  if (!('data' in result) || !Array.isArray(result.data) || !('paginasRestantes' in result) || typeof result.paginasRestantes !== 'number') {
    throw new PncpLiveUnavailable();
  }
  return { items: result.data, hasNext: result.paginasRestantes > 0 };
}

export async function readPncpLiveNotice(control: string, fetcher: typeof fetch = fetch) {
  const key = NOTICE_CONTROL.exec(control);
  if (!key) throw new RequestInputError('Número de controle do edital inválido.');
  const [, agency, sequence, year] = key;
  const raw = await readJson(`/api/consulta/v1/orgaos/${agency}/compras/${year}/${Number(sequence)}`, new URLSearchParams(),
    AbortSignal.timeout(6_000), fetcher, true);
  const mapped = mapPncpRecord(raw);
  if (raw === null) throw new RequestInputError('Edital indisponível na fonte oficial.', 404);
  if (!mapped.ok || mapped.row.pncpControlNumber !== control) throw new PncpLiveUnavailable();
  return mapped.row;
}

export function mapLivePncpContract(raw: unknown) {
  return mapPncpContract(raw && typeof raw === 'object' && 'numeroControlePNCPCompra' in raw && !('numeroControlePncpCompra' in raw)
    ? { ...raw, numeroControlePncpCompra: raw.numeroControlePNCPCompra }
    : raw);
}

export async function readPncpLiveContract(control: string, fetcher: typeof fetch = fetch) {
  const key = CONTRACT_CONTROL.exec(control);
  if (!key) throw new RequestInputError('Número de controle do contrato inválido.');
  const [, agency, sequence, year] = key;
  const raw = await readJson(`/api/pncp/v1/orgaos/${agency}/contratos/${year}/${Number(sequence)}`, new URLSearchParams(),
    AbortSignal.timeout(6_000), fetcher, true);
  const mapped = mapLivePncpContract(raw);
  if (raw === null) throw new RequestInputError('Contrato indisponível na fonte oficial.', 404);
  if (!mapped.ok || mapped.row.pncpControlNumber !== control) throw new PncpLiveUnavailable();
  return { ...mapped.row, lastCollectedAt: null };
}
