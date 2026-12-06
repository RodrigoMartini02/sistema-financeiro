import { payloadHash } from './mapping';
import { readMunicipalFile, requestMunicipalFile } from './municipalSourceIo';
import type { MunicipalDataset, MunicipalWindow, SourceRow } from './municipalSources';
import { tceMaCompanyDocument } from './tceMaSource';

export const TCE_MA_SACOP = 'https://sacop-mural.apps.tcema.tc.br';
export const LAST_SACOP_YEAR = 2021;
const API = '/api/v1/mural';
const PAGE_SIZE = 100;
const MAX_PAGES = 100;
const MAX_BYTES = 8 * 1024 * 1024;
const RESOURCE = { notices: 'licitacoes', contracts: 'contratos' } as const;

function object(value: unknown): SourceRow | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as SourceRow : undefined;
}

function numericId(value: unknown): string | undefined {
  return (typeof value === 'number' || typeof value === 'string') && /^[1-9]\d{0,11}$/.test(String(value)) ? String(value) : undefined;
}

export function sacopNoticeId(value: unknown): string | null {
  const id = numericId(value);
  return id ? payloadHash(id) : null;
}

export function sacopDetailLink(dataset: MunicipalDataset, value: unknown): string {
  const id = numericId(value);
  return id ? `${TCE_MA_SACOP}${API}/${RESOURCE[dataset]}/${id}` : `${TCE_MA_SACOP}/${RESOURCE[dataset]}`;
}

export function isSacopDetailLink(link: string | null | undefined, dataset: MunicipalDataset): link is string {
  if (!link) return false;
  const url = URL.parse(link);
  const expected = new RegExp(`^${API}/${RESOURCE[dataset]}/[1-9]\\d{0,11}$`);
  return !!url && url.origin === TCE_MA_SACOP && !url.username && !url.password && !url.search && !url.hash && expected.test(url.pathname);
}

export async function readSacopDocuments(detailLink: string, dataset: MunicipalDataset, fetcher: typeof fetch = fetch) {
  if (!isSacopDetailLink(detailLink, dataset)) return [];
  const response = await fetcher(`${detailLink}/documentos`, { redirect: 'error', signal: AbortSignal.timeout(5_000) });
  const payload = object(JSON.parse((await readMunicipalFile(response, MAX_BYTES)).toString('utf8')));
  if (!Array.isArray(payload?.['items']) || payload['total'] !== payload['items'].length) {
    throw new Error('Lista de documentos inconsistente no SACOP do TCE-MA.');
  }
  return payload['items'].flatMap((value: unknown) => {
    const row = object(value);
    const id = numericId(row?.['id']);
    if (!id) return [];
    const kind = object(row?.['tipoDocumento'])?.['nome'];
    return [{ url: `${TCE_MA_SACOP}${API}/documentos/${id}/download`, kind: typeof kind === 'string' ? kind : null }];
  });
}

export async function* readTceMaSacopSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch): AsyncGenerator<SourceRow[]> {
  const { municipality, year } = window;
  if (municipality.state !== 'MA' || !/^21\d{5}$/.test(municipality.code) || !Number.isInteger(year) || year > LAST_SACOP_YEAR) {
    throw new Error('Recorte inválido para o SACOP do TCE-MA.');
  }
  const ids = new Set<string>();
  let expected: number | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const search = new URLSearchParams({ enteId: municipality.code, exercicio: String(year), page: String(page), size: String(PAGE_SIZE) });
    if (dataset === 'notices') search.set('exibir', 'ENVIADOS');
    const response = await requestMunicipalFile(`${TCE_MA_SACOP}${API}/${RESOURCE[dataset]}?${search}`, fetcher);
    const body = object(JSON.parse((await readMunicipalFile(response, MAX_BYTES)).toString('utf8')));
    const total = body?.['total'];
    const rows: unknown = body?.['items'];
    if (!body || !Array.isArray(rows) || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0 ||
      (expected !== undefined && total !== expected) || body['page'] !== page || body['size'] !== PAGE_SIZE ||
      body['totalPages'] !== Math.ceil(total / PAGE_SIZE) || rows.length !== Math.min(PAGE_SIZE, Math.max(0, total - page * PAGE_SIZE))) {
      throw new Error('Página ou total inconsistente no SACOP do TCE-MA.');
    }
    expected = total;
    const sanitized = rows.map((value: unknown) => {
      const row = object(value);
      const unit = object(row?.['unidade']);
      const id = numericId(row?.['id']);
      if (!row || !id || ids.has(id) || String(unit?.['enteId']) !== municipality.code || String(row['exercicio']) !== String(year)) {
        throw new Error('Município, exercício ou registro divergente no SACOP do TCE-MA.');
      }
      ids.add(id);
      const supplier = object(row['fornecedor']);
      const linkedNotice = object(row['licitacao']);
      return {
        id, objeto: row['objeto'], unidade: unit?.['nome'], cnpj: tceMaCompanyDocument(unit?.['cnpj']),
        numeroProcesso: row['numeroAnoProcesso'] ?? linkedNotice?.['numeroAnoProcesso'],
        numeroInstrumento: row['numeroInstrumento'], anoInstrumento: row['anoInstrumento'],
        tipoProcedimento: object(row['modalidade'])?.['nome'] ?? object(row['tipoProcedimento'])?.['nome'],
        dataAbertura: row['dataAbertura'], status: object(row['status'])?.['nome'], valorTotalDespesa: row['valorTotalDespesa'],
        numeroContrato: row['numeroContrato'], anoContrato: row['anoContrato'], dataAssinatura: row['dataAssinatura'], valorContrato: row['valorContrato'],
        fornecedor: supplier?.['nome'], cnpjFornecedor: tceMaCompanyDocument(supplier?.['cpfCnpj']),
        licitacao: numericId(linkedNotice?.['id']),
      };
    });
    if (sanitized.length > 0) yield sanitized;
    if (ids.size === total) return;
  }
  throw new Error('O SACOP do TCE-MA ainda tem páginas pendentes no recorte.');
}
