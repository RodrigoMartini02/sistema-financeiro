import { TENDER_MODALITIES } from '../domains';
import type { NewTenderNotice } from '../db/schema';
import { IBGE_MUNICIPALITIES, type Municipality } from '../services/domainLists';
import { MUNICIPAL_CONTRACT_KEY_PREFIX } from '../contractStore/layout';
import type { TenderContractRow } from './contractMapping';
import { payloadHash } from './mapping';

export enum MunicipalSource {
  Petropolis = 'petropolis',
  TceRj = 'tce-rj',
}

export interface MunicipalWindow {
  source: MunicipalSource;
  municipality: Municipality;
  year: number;
}

export interface MunicipalNotice {
  nativeId: string;
  sourceDate: string | null;
  row: NewTenderNotice;
}

type SourceRow = Record<string, unknown>;
export type MunicipalDataset = 'notices' | 'contracts';

const PETROPOLIS_CODE = '3303906';
const RIO_DE_JANEIRO_CODE = '3304557';
export const PETROPOLIS_PORTAL = 'https://web3.petropolis.rj.gov.br/e-gov/sad/licitacoes_contratos';
const TCE_RJ_API = 'https://dados.tcerj.tc.br/api/v1';
const SOURCE_TIMEOUT_MS = 30_000;
const TCE_PAGE_SIZE = 1_000;
const TCE_MAX_PAGES = 50;

const text = (value: unknown): string | null => ['string', 'number'].includes(typeof value) ? String(value).trim() || null : null;
const normalized = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const supportedMunicipality = (source: MunicipalSource, city: Municipality): boolean => source === MunicipalSource.Petropolis
  ? city.code === PETROPOLIS_CODE
  : city.state === 'RJ' && city.code !== RIO_DE_JANEIRO_CODE;

export function parseMunicipalWindow(value: string): MunicipalWindow {
  const [source, code, year, extra] = value.split(':');
  const municipality = IBGE_MUNICIPALITIES.find((city) => city.code === code);
  if ((source !== MunicipalSource.Petropolis && source !== MunicipalSource.TceRj) || !municipality ||
    !supportedMunicipality(source, municipality) || !year || !/^(19|20)\d{2}$/.test(year) || extra !== undefined) {
    throw new Error('Use fonte:código-IBGE:ano com um município atendido pela fonte.');
  }
  return { source, municipality, year: Number(year) };
}

export function municipalWindowKey(window: MunicipalWindow): string {
  return `${window.source}:${window.municipality.code}:${window.year}`;
}

function civilDay(value: unknown): string | null {
  const day = text(value);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day ? day : null;
}

const publication = (day: string | null): string | null => day ? `${day}T00:00:00-03:00` : null;
const documentLink = (dataset: MunicipalDataset, id: string): string =>
  `${PETROPOLIS_PORTAL}/${dataset === 'notices' ? 'licitacoes' : 'contratos'}/view/${id}`;

function valueInReais(value: unknown): string | null {
  const raw = text(value);
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return null;
  const amount = Number(raw);
  return amount > 0 && amount < 1e16 ? amount.toFixed(2) : null;
}

function modalityId(label: string | null): number | null {
  if (!label) return null;
  const normalizedLabel = normalized(label);
  const existing = TENDER_MODALITIES.find(({ name }) => normalized(name) === normalizedLabel);
  if (existing) return existing.id;
  if (normalizedLabel.startsWith('DISPENSA')) return 8;
  if (normalizedLabel.startsWith('INEXIGIBILIDADE')) return 9;
  return null;
}

/** Treats quoted separators, quoted line breaks and doubled quotes as field data. */
export function parseMunicipalCsv(raw: string): SourceRow[] {
  const rows: string[][] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '"') {
      if (quoted && raw[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (char === ';' || char === '\n')) {
      fields.push(field.replace(/\r$/, ''));
      field = '';
      if (char === '\n') {
        if (fields.some(Boolean)) rows.push(fields);
        fields = [];
      }
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('Resposta CSV interrompida em um campo entre aspas.');
  if (fields.length || field) rows.push([...fields, field.replace(/\r$/, '')]);
  const header = rows.shift()?.map((value) => value.replace(/^\uFEFF/, '').trim());
  if (!header || header.length < 2 || rows.some((row) => row.length !== header.length)) {
    throw new Error('Resposta CSV sem cabeçalho ou com linhas incompletas.');
  }
  return rows.map((row) => Object.fromEntries(header.map((key, index) => [key, row[index]])));
}

async function fetchSource(url: string, fetcher: typeof fetch, csv = false): Promise<Response> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS), redirect: 'error',
    headers: { accept: csv ? 'text/csv, text/plain' : 'application/json' } });
  if (!response.ok) throw new Error(`Fonte municipal retornou HTTP ${response.status}`);
  return response;
}

function tceUrl(window: MunicipalWindow, dataset: MunicipalDataset, start: number): string {
  const params = new URLSearchParams({ ano: String(window.year), municipio: normalized(window.municipality.name), inicio: String(start),
    limite: String(TCE_PAGE_SIZE) });
  return `${TCE_RJ_API}/${dataset === 'notices' ? 'licitacoes' : 'contratos_municipio'}?${params}`;
}

export async function* readMunicipalSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch = fetch): AsyncGenerator<SourceRow[]> {
  if (window.source === MunicipalSource.Petropolis) {
    const folder = dataset === 'notices' ? 'licitacoes' : 'contratos';
    const response = await fetchSource(`${PETROPOLIS_PORTAL}/${folder}/geracsv?ano=${window.year}`, fetcher, true);
    const bytes = await response.arrayBuffer();
    const csv = new TextDecoder().decode(bytes);
    const decoded = csv.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : csv;
    const idColumn = dataset === 'notices' ? 'Licitacao.id' : 'Contrato.id';
    if (!decoded.split('\n', 1)[0]?.split(';').includes(idColumn)) throw new Error('A origem retornou um CSV diferente do catálogo esperado.');
    const rows = parseMunicipalCsv(decoded);
    for (let index = 0; index < rows.length; index += TCE_PAGE_SIZE) yield rows.slice(index, index + TCE_PAGE_SIZE);
    return;
  }

  const previousPages = new Set<string>();
  for (let page = 0; page < TCE_MAX_PAGES; page += 1) {
    const body = await (await fetchSource(tceUrl(window, dataset, page * TCE_PAGE_SIZE), fetcher)).json() as Record<string, unknown>;
    const rows = body?.[dataset === 'notices' ? 'Licitacoes' : 'Contratos'];
    if (!Array.isArray(rows) || rows.length > TCE_PAGE_SIZE || body?.['Count'] !== rows.length ||
      rows.some((row: unknown) => typeof row !== 'object' || row === null || !('Ente' in row) ||
        typeof row.Ente !== 'string' || normalized(row.Ente) !== normalized(window.municipality.name))) {
      throw new Error('Página ou contagem inválida do TCE-RJ.');
    }
    if (rows.length === 0) return;
    const pageHash = payloadHash(rows);
    if (previousPages.has(pageHash)) throw new Error('O TCE-RJ repetiu uma página do catálogo.');
    previousPages.add(pageHash);
    yield rows as SourceRow[];
    if (rows.length < TCE_PAGE_SIZE) return;
  }
  throw new Error('O TCE-RJ ainda tem páginas pendentes neste município e ano.');
}

export function mapMunicipalNotice(window: MunicipalWindow, raw: SourceRow): MunicipalNotice | null {
  const portal = window.source === MunicipalSource.Petropolis;
  const municipality = window.municipality;
  const object = text(raw[portal ? 'Licitacao.objeto' : 'Objeto']);
  const number = text(raw[portal ? 'Licitacao.numero' : 'NumeroEdital']);
  const process = portal ? null : text(raw['ProcessoLicitatorio']);
  const unit = text(raw[portal ? 'Secretaria.nome' : 'Unidade']);
  const modality = text(raw[portal ? 'Modalidade.nome' : 'Modalidade']);
  const day = civilDay(raw[portal ? 'Licitacao.Data' : 'DataPublicacaoEdital']);
  const id = portal ? text(raw['Licitacao.id']) :
    unit && (number || process) ? payloadHash([municipality.code, window.year, unit, modality, number, process]) : null;
  if (!id || !object || (portal && !/^\d{1,12}$/.test(id))) return null;
  return {
    nativeId: id,
    sourceDate: day,
    row: {
      procurementObject: object,
      agencyName: unit,
      governmentSphere: 'M',
      state: municipality.state,
      cityName: municipality.name,
      cityIbgeCode: municipality.code,
      modalityId: modalityId(modality),
      modalityName: modality,
      situationName: portal ? text(raw['Situacao.nome']) : null,
      purchaseYear: window.year,
      purchaseNumber: number,
      processNumber: process,
      publishedAt: portal ? null : publication(civilDay(raw['DataPublicacaoOficial']) ?? day),
      estimatedTotalValue: valueInReais(raw[portal ? 'Licitacao.valor' : 'ValorEstimado']),
      sourceSystemLink: portal ? documentLink('notices', id) : `${TCE_RJ_API}/docs`,
      payloadHash: payloadHash(raw),
    },
  };
}

export function mapMunicipalContract(window: MunicipalWindow, raw: SourceRow): TenderContractRow | null {
  const portal = window.source === MunicipalSource.Petropolis;
  const municipality = window.municipality;
  const object = text(raw[portal ? 'Contrato.objeto' : 'Objeto']);
  const number = text(raw[portal ? 'Contrato.numero' : 'NumeroContrato']);
  const agency = text(raw[portal ? 'Secretaria.nome' : 'UnidadeGestora']);
  const supplier = text(raw[portal ? 'Contrato.empresa' : 'Contratado']);
  const kind = text(raw[portal ? 'ModalidadeContrato.nome' : 'TipoContrato']);
  const signedAt = portal ? null : civilDay(raw['DataAssinaturaContrato']);
  const sourceDate = civilDay(raw[portal ? 'Contrato.data' : 'DataAssinaturaContrato']);
  const expiresOn = portal ? null : civilDay(raw['DataVencimentoContrato']);
  const year = Number(raw[portal ? 'Contrato.ano' : 'AnoContrato']);
  const supplierDocument = text(raw['CNPJCPFContratado'])?.replace(/\D/g, '') ?? '';
  const supplierCnpj = supplierDocument.length === 14 ? supplierDocument : null;
  const nativeId = portal ? text(raw['Contrato.id']) : agency && number ? payloadHash([municipality.code, year, agency, number, signedAt, supplierCnpj ?? supplier, kind, object]) : null;
  if (!nativeId || !object || year !== window.year || (portal && !/^\d{1,12}$/.test(nativeId))) return null;
  const key = MUNICIPAL_CONTRACT_KEY_PREFIX + payloadHash([window.source, nativeId]).slice(0, 40);
  return {
    pncpControlNumber: key,
    purchaseControlNumber: null,
    contractYear: year,
    contractSequence: portal && Number(nativeId) <= 2_147_483_647 ? Number(nativeId) : 0,
    contractNumber: number,
    processNumber: portal ? null : text(raw['ProcessoLicitatorio'] ?? raw['ProcessoDispensa']),
    agencyCnpj: null,
    agencyName: portal ? agency : municipality.name,
    governmentSphere: 'M',
    unitCode: portal ? null : agency?.slice(0, 30) ?? null,
    unitName: portal ? agency : null,
    state: municipality.state,
    cityName: municipality.name,
    cityIbgeCode: municipality.code,
    categoryId: null,
    categoryName: null,
    contractObject: object,
    additionalInformation: null,
    supplierPersonType: supplierCnpj ? 'PJ' : null,
    supplierDocument: supplierCnpj,
    supplierName: supplier,
    initialValue: valueInReais(raw[portal ? 'Contrato.valor' : 'ValorContrato']),
    globalValue: valueInReais(raw[portal ? 'Contrato.valor' : 'ValorContrato']),
    signedAt,
    termStart: null,
    originalTermEnd: expiresOn,
    expiresOn,
    contractTypeId: null,
    contractTypeName: kind,
    publishedAt: null,
    pncpUpdatedAt: null,
    pncpGlobalUpdatedAt: null,
    amendments: null,
    amendmentsReference: null,
    sourceLink: portal ? documentLink('contracts', nativeId) : `${TCE_RJ_API}/docs`,
    sourceDate,
    payloadHash: payloadHash(raw),
  };
}
