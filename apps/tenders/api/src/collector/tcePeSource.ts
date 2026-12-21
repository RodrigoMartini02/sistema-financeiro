import type { MunicipalDataset, MunicipalWindow } from './municipalSources';
import { sourceStatusError } from './sourceErrors';

const API = 'https://sistemas.tce.pe.gov.br/DadosAbertos/';
const DOCUMENT_HOSTS = new Set(['sistemas.tce.pe.gov.br', 'sistemas.tcepe.tc.br']);
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 1_000;
type Row = Record<string, unknown>;

export function tcePePdfLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const url = URL.parse(raw.trim());
  if (!url || !DOCUMENT_HOSTS.has(url.hostname) || url.username || url.password || url.port ||
    !['http:', 'https:'].includes(url.protocol) || !/^\/audinArquivos\/licon\/.+\.pdf$/i.test(url.pathname)) return null;
  url.protocol = 'https:';
  return url.href;
}

async function readRows(endpoint: string, params: Record<string, string>, fetcher: typeof fetch): Promise<Row[]> {
  const response = await fetcher(`${API}${endpoint}!json?${new URLSearchParams(params)}`, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw sourceStatusError(`TCE-PE retornou HTTP ${response.status}`, response.status);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('Resposta do TCE-PE excedeu o limite do lote.');
      chunks.push(part.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const encoding = /charset\s*=\s*ISO-8859-1/i.test(response.headers.get('content-type') ?? '') ? 'windows-1252' : 'utf-8';
  const body = (JSON.parse(new TextDecoder(encoding).decode(Buffer.concat(chunks))) as { resposta?: Row }).resposta;
  const rows = body?.['conteudo'];
  const count = Number(body?.['tamanhoResultado']);
  const limit = Number(body?.['limiteResultado']);
  if (body?.['status'] !== 'OK' || body['entidade'] !== endpoint || !Array.isArray(rows) || count !== rows.length ||
    !Number.isSafeInteger(limit) || count >= limit || rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('Resposta incompleta ou incompatível do TCE-PE.');
  }
  return rows as Row[];
}

export async function* readTcePeSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch): AsyncGenerator<Row[]> {
  const { municipality, year } = window;
  let rows: Row[];
  if (dataset === 'notices') {
    const municipalities = await readRows('Municipios', { CODIGOIBGE: municipality.code, UNIDADEFEDERATIVA: municipality.state }, fetcher);
    const code = municipalities.find((row) => row['CODIGOIBGE'] === municipality.code && row['UNIDADEFEDERATIVA'] === municipality.state)?.['CODIGO'];
    if (typeof code !== 'string' || !/^P\d+$/i.test(code.trim())) throw new Error('Município não identificado no TCE-PE.');
    rows = await readRows('LicitacaoUG', { CODIGOMUNICIPIO: code.trim(), ANOMODALIDADE: String(year) }, fetcher);
    if (rows.some((row) => String(row['CODIGOMUNICIPIO']).trim() !== code.trim() || Number(row['ANOMODALIDADE']) !== year)) {
      throw new Error('A consulta de licitações do TCE-PE retornou outro município ou ano.');
    }
  } else {
    rows = await readRows('Contratos', { Municipio: municipality.name, AnoContrato: String(year), Esfera: 'M' }, fetcher);
    const normalize = (value: unknown) => String(value).trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    if (rows.some((row) => normalize(row['Municipio']) !== normalize(municipality.name) || Number(row['AnoContrato']) !== year ||
      String(row['Esfera']).trim() !== 'M')) {
      throw new Error('A consulta de contratos do TCE-PE retornou outro município, ano ou esfera.');
    }
  }
  for (let offset = 0; offset < rows.length; offset += PAGE_SIZE) yield rows.slice(offset, offset + PAGE_SIZE);
}
