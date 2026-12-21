import type { Municipality } from '../services/domainLists';
import { MunicipalSource, type MunicipalDataset, type MunicipalWindow } from './municipalSources';
import { sourceStatusError } from './sourceErrors';

// TCE-RN, API de dados abertos (https://apidadosabertos.tce.rn.gov.br/swagger).
// As consultas são por unidade jurisdicionada (prefeitura, câmara, fundos), sem
// código do IBGE: a janela leva o identificador da unidade (fonte:IBGE:ano:unidade),
// conferido contra o cadastro de jurisdicionados. As licitações vêm uma linha por
// lote e são agrupadas por licitação; os contratos vêm todos da unidade e ficam os
// do ano. As linhas saem com os campos genéricos do mapeamento (Objeto,
// NumeroEdital...) ao lado dos originais.

export const TCE_RN_API = 'https://apidadosabertos.tce.rn.gov.br';
export const TCE_RN_DOCS = `${TCE_RN_API}/swagger`;
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const TIMEOUT_MS = 120_000;
const PAGE_SIZE = 1_000;
type Row = Record<string, unknown>;

export interface TceRnUnit {
  identificadorUnidade: number;
  codigoOrgao: string;
  nomeOrgao: string;
  cnpj: string | null;
  dataInicioAtividade: string | null;
  dataTerminoAtividade: string | null;
}

const text = (value: unknown): string | null => ['string', 'number'].includes(typeof value) ? String(value).trim() || null : null;
const normalized = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

async function readJson(path: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(`${TCE_RN_API}${path}`, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw sourceStatusError(`TCE-RN retornou HTTP ${response.status}`, response.status);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('Resposta do TCE-RN excedeu o limite do lote.');
      chunks.push(part.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.concat(chunks)));
}

function rowsOf(body: unknown): Row[] {
  if (!Array.isArray(body) || body.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('Resposta incompatível do TCE-RN.');
  }
  return body as Row[];
}

export async function readTceRnUnits(fetcher: typeof fetch = fetch): Promise<TceRnUnit[]> {
  return rowsOf(await readJson('/api/InformacoesBasicasApi/JurisdicionadosTCE/Json', fetcher)).flatMap((row) => {
    const id = Number(row['identificadorUnidade']);
    const code = text(row['codigoOrgao']);
    const name = text(row['nomeOrgao']);
    return Number.isSafeInteger(id) && id > 0 && code && name ? [{
      identificadorUnidade: id,
      codigoOrgao: code,
      nomeOrgao: name,
      cnpj: text(row['cnpj']),
      dataInicioAtividade: text(row['dataInicioAtividade']),
      dataTerminoAtividade: text(row['dataTerminoAtividade']),
    }] : [];
  });
}

/** Grafias do cadastro do TCE-RN que diferem do nome no IBGE. */
const TCE_RN_CITY_ALIASES: Readonly<Record<string, string>> = {
  ARES: 'AREZ',
  'BOA SAUDE': 'JANUARIO CICCO',
  'FERNANDO PEDROSA': 'FERNANDO PEDROZA',
  'LAJES PINTADA': 'LAJES PINTADAS',
  'SEN ELOI DE SOUZA': 'SENADOR ELOI DE SOUZA',
};

/** Compara nomes sem espaços nem preposições ("São José de/do Campestre", "Lagoa d´Anta"). */
const looseCity = (value: string) => normalized(value).split(' ').filter((word) => !['DE', 'DO', 'DA', 'DOS', 'DAS'].includes(word)).join('');

/**
 * Município de uma unidade municipal pelo nome ("PREFEITURA MUNICIPAL DE
 * ACARI", "CÂMARA MUNICIPAL DO NATAL"): o nome termina em "DE|DO|DA <cidade>".
 * Unidades estaduais e consórcios ficam de fora (null).
 */
export function tceRnUnitMunicipality(unit: Pick<TceRnUnit, 'nomeOrgao'>, cities: readonly Municipality[]): Municipality | null {
  const name = normalized(unit.nomeOrgao);
  if (!/\bMUNICIPA(L|IS)\b|\bPREFEITURA\b|^CAMARA\b/.test(name) || /\bCONSORCIO\b|\bESTADO\b/.test(name)) return null;
  const tails = [...name.matchAll(/\b(?:DE|DO|DA|DOS|DAS) (?=(.+)$)/g)].map((match) => match[1] ?? '');
  const keys = new Set(tails.map((tail) => looseCity(TCE_RN_CITY_ALIASES[tail] ?? tail)));
  const matches = cities
    .filter((city) => city.state === 'RN' && keys.has(looseCity(city.name)))
    .sort((left, right) => right.name.length - left.name.length);
  return matches[0] ?? null;
}

/** A unidade estava ativa em algum dia do ano. */
export function tceRnUnitActiveIn(unit: Pick<TceRnUnit, 'dataInicioAtividade' | 'dataTerminoAtividade'>, year: number): boolean {
  const start = unit.dataInicioAtividade?.slice(0, 4);
  const end = unit.dataTerminoAtividade?.slice(0, 4);
  return (!start || Number(start) <= year) && (!end || Number(end) >= year);
}

let unitsCache: Promise<TceRnUnit[]> | undefined;

async function checkedUnit(window: MunicipalWindow, fetcher: typeof fetch): Promise<TceRnUnit> {
  unitsCache ??= readTceRnUnits(fetcher).catch((error: unknown) => {
    unitsCache = undefined;
    throw error;
  });
  const unit = (await unitsCache).find((item) => String(item.identificadorUnidade) === window.agencyCode);
  if (!unit || tceRnUnitMunicipality(unit, [window.municipality])?.code !== window.municipality.code) {
    throw new Error('Unidade do TCE-RN não pertence ao município da janela.');
  }
  return unit;
}

/** "18/03/2024 00:00:00" ou "2024-03-18T00:00:00" → 2024-03-18. */
export function tceRnDay(value: unknown): string | null {
  const raw = text(value);
  const brazilian = raw && /^(\d{2})\/(\d{2})\/(\d{4})/.exec(raw);
  if (brazilian) return `${brazilian[3]}-${brazilian[2]}-${brazilian[1]}`;
  return raw && /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
}

/** Uma linha por licitação (a API repete a licitação em cada lote). */
export function groupTceRnNotices(rows: readonly Row[]): Row[] {
  const notices = new Map<string, Row>();
  for (const row of rows) {
    const key = [text(row['codigoJurisdicionado']), text(row['numeroLicitacao']), text(row['anoLicitacao']), text(row['modalidade'])].join('|');
    const lot = { numeroLote: text(row['numeroLote']), descricaoLote: text(row['descricaoLote']), valorReferencia: text(row['valorReferencia']) };
    const notice = notices.get(key);
    if (notice) {
      (notice['lotes'] as unknown[]).push(lot);
      continue;
    }
    const { numeroLote: _lot, descricaoLote: _description, valorReferencia: _value, idLoteParticipanteClassificado: _participant, ...fields } = row;
    const number = text(row['numeroLicitacao']);
    const year = text(row['anoLicitacao']);
    notices.set(key, {
      ...fields,
      lotes: [lot],
      Objeto: row['descricaoObjeto'],
      NumeroEdital: number && year ? `${number}/${year}` : number,
      ProcessoLicitatorio: row['procedimentoLicitatorio'],
      Unidade: row['nomeJurisdicionado'],
      Modalidade: text(row['modalidade']),
      DataPublicacaoEdital: tceRnDay(row['dataPublicacaoLicitacaoPublica']),
      ValorEstimado: row['valorTotalOrcado'],
    });
  }
  return [...notices.values()];
}

/** Contratos da unidade no ano da janela, com os campos genéricos. */
export function tceRnContractsOfYear(rows: readonly Row[], unit: Pick<TceRnUnit, 'nomeOrgao'>, year: number): Row[] {
  return rows.filter((row) => Number(row['anoContrato']) === year && row['ativo'] !== false).map((row) => ({
    ...row,
    Objeto: row['objetoContrato'],
    NumeroContrato: row['numeroContrato'],
    UnidadeGestora: unit.nomeOrgao,
    Contratado: row['nomeContratado'],
    CNPJCPFContratado: row['cpfcnpjContratado'],
    AnoContrato: row['anoContrato'],
    ValorContrato: row['valorContrato'],
    DataAssinaturaContrato: tceRnDay(row['dataDataAssinatura']),
    DataVencimentoContrato: tceRnDay(row['dataTerminoVigencia']),
  }));
}

export async function* readTceRnSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch): AsyncGenerator<Row[]> {
  const unit = await checkedUnit(window, fetcher);
  const id = unit.identificadorUnidade;
  let rows: Row[];
  if (dataset === 'notices') {
    const lots = rowsOf(await readJson(
      `/api/ProcedimentosLicitatoriosApi/LicitacaoPublica/Json/${id}/${window.year}-01-01/${window.year}-12-31`, fetcher));
    if (lots.some((row) => text(row['codigoJurisdicionado']) !== unit.codigoOrgao)) {
      throw new Error('A consulta de licitações do TCE-RN retornou outra unidade.');
    }
    rows = groupTceRnNotices(lots);
  } else {
    rows = tceRnContractsOfYear(rowsOf(await readJson(`/api/ContratosApi/Contratos/Json/${id}/false`, fetcher)), unit, window.year);
  }
  for (let offset = 0; offset < rows.length; offset += PAGE_SIZE) yield rows.slice(offset, offset + PAGE_SIZE);
}

/** Janelas do TCE-RN: cada unidade municipal ativa no ano, com o município casado pelo nome. */
export function tceRnWindows(units: readonly TceRnUnit[], years: readonly number[], cities: readonly Municipality[]): MunicipalWindow[] {
  return units.flatMap((unit) => {
    const municipality = tceRnUnitMunicipality(unit, cities);
    if (!municipality) return [];
    return years.filter((year) => tceRnUnitActiveIn(unit, year)).map((year): MunicipalWindow => ({
      source: MunicipalSource.TceRn,
      municipality,
      year,
      agencyCode: String(unit.identificadorUnidade),
    }));
  });
}
