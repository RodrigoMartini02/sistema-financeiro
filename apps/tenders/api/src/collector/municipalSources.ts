import { TENDER_MODALITIES } from '../domains';
import type { NewTenderNotice } from '../db/schema';
import { IBGE_MUNICIPALITIES, type Municipality } from '../services/domainLists';
import { MUNICIPAL_CONTRACT_KEY_PREFIX } from '../contractStore/layout';
import type { TenderContractRow } from './contractMapping';
import { payloadHash } from './mapping';
import { readTcePeSource, tcePePdfLink } from './tcePeSource';
import { readTceRsSource, tceRsDetailLink, type MunicipalSourceOptions } from './tceRsSource';

export enum MunicipalSource {
  Petropolis = 'petropolis',
  TceRj = 'tce-rj',
  TcePe = 'tce-pe',
  TceRs = 'tce-rs',
}

export interface MunicipalWindow {
  source: MunicipalSource;
  municipality: Municipality;
  year: number;
  agencyCode?: string;
}

export interface MunicipalNotice {
  nativeId: string;
  sourceDate: string | null;
  row: NewTenderNotice;
}

export type SourceRow = Record<string, unknown>;
export type MunicipalDataset = 'notices' | 'contracts';

const PETROPOLIS_CODE = '3303906';
const RIO_DE_JANEIRO_CODE = '3304557';
const TCE_RS_NOTICE_REFERENCE = 'tce-rs:';
export const PETROPOLIS_PORTAL = 'https://web3.petropolis.rj.gov.br/e-gov/sad/licitacoes_contratos';
const TCE_PE_CATALOG = 'https://sistemas.tce.pe.gov.br/DadosAbertos/Exemplo!listar';
const TCE_RJ_API = 'https://dados.tcerj.tc.br/api/v1';
const SOURCE_TIMEOUT_MS = 30_000;
const TCE_PAGE_SIZE = 1_000;
const TCE_MAX_PAGES = 50;

const text = (value: unknown): string | null => ['string', 'number'].includes(typeof value) ? String(value).trim() || null : null;
const normalized = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
export const municipalSourceProfiles = {
  [MunicipalSource.Petropolis]: { label: 'Portal municipal', url: PETROPOLIS_PORTAL, covers: (city: Municipality) => city.code === PETROPOLIS_CODE },
  [MunicipalSource.TceRj]: { label: 'TCE-RJ', url: `${TCE_RJ_API}/docs`, covers: (city: Municipality) => city.state === 'RJ' && city.code !== RIO_DE_JANEIRO_CODE },
  [MunicipalSource.TcePe]: { label: 'TCE-PE', url: TCE_PE_CATALOG, covers: (city: Municipality) => city.state === 'PE' },
  [MunicipalSource.TceRs]: { label: 'TCE-RS', url: 'https://dados.tce.rs.gov.br/dataset', covers: (city: Municipality) => city.state === 'RS' },
} satisfies Record<MunicipalSource, { label: string; url: string; covers: (city: Municipality) => boolean }>;

export function parseMunicipalWindow(value: string): MunicipalWindow {
  const [sourceId, code, year, agencyCode, extra] = value.split(':');
  const source = Object.values(MunicipalSource).find((item) => item === sourceId);
  const municipality = IBGE_MUNICIPALITIES.find((city) => city.code === code);
  if (!source || !municipality ||
    !municipalSourceProfiles[source].covers(municipality) || !year || !/^(19|20)\d{2}$/.test(year) || extra !== undefined ||
    (source === MunicipalSource.TceRs ? !/^\d{1,10}$/.test(agencyCode ?? '') : agencyCode !== undefined)) {
    throw new Error('Use fonte:código-IBGE:ano com um município atendido. Para tce-rs, acrescente :código-do-órgão.');
  }
  return { source, municipality, year: Number(year), ...(agencyCode ? { agencyCode } : {}) };
}

export function municipalHistoryWindows(sources: readonly MunicipalSource[], lastYear: number): MunicipalWindow[] {
  const windows: MunicipalWindow[] = [];
  for (const source of new Set(sources)) {
    if (source === MunicipalSource.TceRs) continue;
    for (const municipality of IBGE_MUNICIPALITIES.filter(municipalSourceProfiles[source].covers)) {
      for (let year = 2021; year <= lastYear; year += 1) windows.push({ source, municipality, year });
    }
  }
  return windows;
}

export function municipalWindowKey(window: MunicipalWindow): string {
  return [window.source, window.municipality.code, window.year, window.agencyCode].filter((value) => value !== undefined).join(':');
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

export async function* readMunicipalSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch = fetch,
  options: MunicipalSourceOptions = {},
): AsyncGenerator<SourceRow[]> {
  if (window.source === MunicipalSource.TceRs) {
    yield* readTceRsSource(window, dataset, fetcher, options);
    return;
  }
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

  if (window.source === MunicipalSource.TcePe) {
    yield* readTcePeSource(window, dataset, fetcher);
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

function tceRsNoticeId(window: MunicipalWindow, raw: SourceRow): string | null {
  const number = text(raw['NR_LICITACAO']);
  const modality = text(raw['CD_TIPO_MODALIDADE']);
  const year = text(raw['ANO_LICITACAO']);
  return window.agencyCode && number && modality && year && /^(19|20)\d{2}$/.test(year)
    ? payloadHash([window.agencyCode, Number(year), modality, number]) : null;
}

export function parseTceRsNoticeReference(value: string | null): string | null {
  if (!value?.startsWith(TCE_RS_NOTICE_REFERENCE)) return null;
  const nativeId = value.slice(TCE_RS_NOTICE_REFERENCE.length);
  return /^[a-f0-9]{64}$/.test(nativeId) ? nativeId : null;
}

export function mapMunicipalNotice(window: MunicipalWindow, raw: SourceRow): MunicipalNotice | null {
  const pe = window.source === MunicipalSource.TcePe;
  const rs = window.source === MunicipalSource.TceRs;
  const original = raw;
  if (pe) {
    raw = {
      Objeto: text(raw['OBJETOCONFORMEEDITAL']) ?? text(raw['ESPECIFICACAOOBJETO']) ?? raw['DESCRICAOOBJETO'],
      NumeroEdital: raw['NUMEROMODALIDADE'],
      ProcessoLicitatorio: raw['NUMEROPROCESSO'],
      Unidade: raw['UG'],
      Modalidade: raw['NOMEMODALIDADE'],
      DataPublicacaoEdital: text(raw['DATAEMISSAOEDITAL'])?.slice(0, 10),
      ValorEstimado: raw['VALORORCAMENTOESTIMATIVO'],
    };
  }
  const portal = window.source === MunicipalSource.Petropolis;
  const municipality = window.municipality;
  if (rs) raw = { Objeto: raw['DS_OBJETO'], NumeroEdital: raw['NR_LICITACAO'], ProcessoLicitatorio: raw['NR_PROCESSO'],
    Unidade: raw['NM_ORGAO'], DataPublicacaoEdital: raw['DT_ABERTURA'], ValorEstimado: raw['VL_LICITACAO'] };
  const object = text(raw[portal ? 'Licitacao.objeto' : 'Objeto']);
  const number = text(raw[portal ? 'Licitacao.numero' : 'NumeroEdital']);
  const process = portal ? null : text(raw['ProcessoLicitatorio']);
  const unit = text(raw[portal ? 'Secretaria.nome' : 'Unidade']);
  const modality = text(raw[portal ? 'Modalidade.nome' : 'Modalidade']);
  const day = civilDay(raw[portal ? 'Licitacao.Data' : 'DataPublicacaoEdital']);
  const id = rs ? tceRsNoticeId(window, original)
    : pe ? text(original['CODIGOPL']) : portal ? text(raw['Licitacao.id']) :
    unit && (number || process) ? payloadHash([municipality.code, window.year, unit, modality, number, process]) : null;
  if (!id || !object || (portal && !/^\d{1,12}$/.test(id))) return null;
  return {
    nativeId: id,
    sourceDate: day,
    row: {
      procurementObject: object,
      agencyName: unit,
      ...(rs ? { agencyCnpj: text(original['agencyCnpj']) } : {}),
      governmentSphere: 'M',
      state: municipality.state,
      cityName: municipality.name,
      cityIbgeCode: municipality.code,
      modalityId: modalityId(modality),
      modalityName: modality,
      situationName: pe ? text(original['SITUACAOLICITACAO']) : portal ? text(raw['Situacao.nome']) : null,
      purchaseYear: window.year,
      purchaseNumber: number,
      processNumber: process,
      publishedAt: portal || pe || rs ? null : publication(civilDay(raw['DataPublicacaoOficial']) ?? day),
      estimatedTotalValue: valueInReais(raw[portal ? 'Licitacao.valor' : 'ValorEstimado']),
      sourceSystemLink: rs ? tceRsDetailLink(original['LINK_LICITACON_CIDADAO']) ?? municipalSourceProfiles[window.source].url
        : pe ? tcePePdfLink(original['LinkArquivo']) ?? TCE_PE_CATALOG : portal ? documentLink('notices', id) : `${TCE_RJ_API}/docs`,
      payloadHash: payloadHash(original),
    },
  };
}

export function mapMunicipalContract(window: MunicipalWindow, raw: SourceRow): TenderContractRow | null {
  const pe = window.source === MunicipalSource.TcePe;
  const rs = window.source === MunicipalSource.TceRs;
  const original = raw;
  if (pe) {
    raw = {
      Objeto: raw['Objeto'],
      NumeroContrato: raw['NumeroContrato'],
      UnidadeGestora: raw['UnidadeGestora'],
      Contratado: raw['RazaoSocial'],
      AnoContrato: raw['AnoContrato'],
      ValorContrato: raw['Valor'],
      CNPJCPFContratado: raw['NumeroDocumentoAjustado'],
    };
  }
  const portal = window.source === MunicipalSource.Petropolis;
  const municipality = window.municipality;
  if (rs) raw = { Objeto: raw['DS_OBJETO'], NumeroContrato: raw['NR_CONTRATO'], UnidadeGestora: raw['NM_ORGAO'],
    AnoContrato: raw['ANO_CONTRATO'], ValorContrato: raw['VL_CONTRATO'], DataAssinaturaContrato: raw['DT_ASSINATURA'],
    DataVencimentoContrato: raw['DT_FINAL_VIGENCIA'], ProcessoLicitatorio: raw['NR_PROCESSO'], CNPJCPFContratado: raw['NR_DOCUMENTO'] };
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
  const rsKind = text(original['TP_INSTRUMENTO']);
  const nativeId = rs ? (number && rsKind ? payloadHash([window.agencyCode, year, rsKind, number]) : null)
    : pe ? text(original['CodigoContrato']) : portal ? text(raw['Contrato.id']) : agency && number ? payloadHash([municipality.code, year, agency, number, signedAt, supplierCnpj ?? supplier, kind, object]) : null;
  if (!nativeId || !object || year !== window.year || (portal && !/^\d{1,12}$/.test(nativeId))) return null;
  const key = MUNICIPAL_CONTRACT_KEY_PREFIX + payloadHash([window.source, nativeId]).slice(0, 40);
  const noticeId = rs ? tceRsNoticeId(window, original) : null;
  return {
    pncpControlNumber: key,
    purchaseControlNumber: noticeId ? `${TCE_RS_NOTICE_REFERENCE}${noticeId}` : null,
    contractYear: year,
    contractSequence: portal && Number(nativeId) <= 2_147_483_647 ? Number(nativeId) : 0,
    contractNumber: number,
    processNumber: portal ? null : text(raw['ProcessoLicitatorio'] ?? raw['ProcessoDispensa']),
    agencyCnpj: rs ? text(original['agencyCnpj']) : null,
    agencyName: portal || pe || rs ? agency : municipality.name,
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
    termStart: rs ? civilDay(original['DT_INICIO_VIGENCIA']) : null,
    originalTermEnd: expiresOn,
    expiresOn,
    contractTypeId: null,
    contractTypeName: kind,
    publishedAt: null,
    pncpUpdatedAt: null,
    pncpGlobalUpdatedAt: null,
    amendments: null,
    amendmentsReference: null,
    sourceLink: rs ? tceRsDetailLink(original['LINK_LICITACON_CIDADAO']) ?? municipalSourceProfiles[window.source].url
      : pe ? tcePePdfLink(original['LinkArquivo']) ?? TCE_PE_CATALOG : portal ? documentLink('contracts', nativeId) : `${TCE_RJ_API}/docs`,
    sourceDate,
    payloadHash: payloadHash(original),
  };
}
