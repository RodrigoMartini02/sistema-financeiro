import { TENDER_MODALITIES } from '../domains';
import type { NewTenderNotice } from '../db/schema';
import { IBGE_MUNICIPALITIES, type Municipality } from '../services/domainLists';
import { MUNICIPAL_CONTRACT_KEY_PREFIX, PNCP_CONTRACT_KEY_PATTERN, PURCHASE_CONTROL_NUMBER } from '../contractStore/layout';
import type { TenderContractRow } from './contractMapping';
import { payloadHash } from './mapping';
import { readTcePeSource, tcePePdfLink } from './tcePeSource';
import { readTceRsSource, tceRsDetailLink } from './tceRsSource';
import { readTceRnSource, TCE_RN_DOCS } from './tceRnSource';
import { readTcePrSource, tcePrRecordLink, TCE_PR_CATALOG } from './tcePrSource';
import { normalizeSimPncpControl, readTceCeSource, TCE_CE_SIM } from './tceCeSource';
import { pncpAppLinkOfControl } from './pncpAppReferences';
import { readTceMaSource, tceMaCompanyDocument, tceMaNoticeId, tceMaRecordLink, TCE_MA_MURAL } from './tceMaSource';
import { LAST_SACOP_YEAR, readTceMaSacopSource, sacopDetailLink, sacopNoticeId, TCE_MA_SACOP } from './tceMaSacopSource';
import type { MunicipalSourceOptions } from './municipalSourceIo';
import { sourceStatusError } from './sourceErrors';

export enum MunicipalSource {
  Petropolis = 'petropolis',
  TceRj = 'tce-rj',
  TcePe = 'tce-pe',
  TcePr = 'tce-pr',
  TceCe = 'tce-ce',
  TceMa = 'tce-ma',
  TceMaSacop = 'tce-ma-sacop',
  TceRs = 'tce-rs',
  TceRn = 'tce-rn',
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
  officialPurchaseId?: string;
  row: NewTenderNotice;
}

export type SourceRow = Record<string, unknown>;
export type MunicipalDataset = 'notices' | 'contracts';

const PETROPOLIS_CODE = '3303906';
const RIO_DE_JANEIRO_CODE = '3304557';
export const PETROPOLIS_PORTAL = 'https://web3.petropolis.rj.gov.br/e-gov/sad/licitacoes_contratos';
const TCE_PE_CATALOG = 'https://sistemas.tce.pe.gov.br/DadosAbertos/Exemplo!listar';
const TCE_RJ_API = 'https://dados.tcerj.tc.br/api/v1';
const SOURCE_TIMEOUT_MS = 30_000;
const TCE_PAGE_SIZE = 1_000;
const TCE_MAX_PAGES = 50;

const text = (value: unknown): string | null => ['string', 'number'].includes(typeof value) ? String(value).trim() || null : null;
const normalized = (value: string): string => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
interface MunicipalSourceProfile {
  label: string;
  url: string;
  covers: (city: Municipality) => boolean;
  requiresAgency?: boolean;
  throughYear?: number;
}

export const municipalSourceProfiles: Record<MunicipalSource, MunicipalSourceProfile> = {
  [MunicipalSource.Petropolis]: { label: 'Portal municipal', url: PETROPOLIS_PORTAL, covers: (city: Municipality) => city.code === PETROPOLIS_CODE },
  [MunicipalSource.TceRj]: { label: 'TCE-RJ', url: `${TCE_RJ_API}/docs`, covers: (city: Municipality) => city.state === 'RJ' && city.code !== RIO_DE_JANEIRO_CODE },
  [MunicipalSource.TcePe]: { label: 'TCE-PE', url: TCE_PE_CATALOG, covers: (city: Municipality) => city.state === 'PE' },
  [MunicipalSource.TcePr]: { label: 'TCE-PR', url: TCE_PR_CATALOG, covers: (city: Municipality) => city.state === 'PR' },
  [MunicipalSource.TceCe]: { label: 'TCE-CE', url: TCE_CE_SIM, covers: (city: Municipality) => city.state === 'CE' },
  [MunicipalSource.TceMa]: { label: 'TCE-MA SINC-Contrata', url: `${TCE_MA_MURAL}/procedimento`, covers: (city: Municipality) => city.state === 'MA' },
  [MunicipalSource.TceMaSacop]: { label: 'TCE-MA SACOP', url: TCE_MA_SACOP, covers: (city: Municipality) => city.state === 'MA', throughYear: LAST_SACOP_YEAR },
  [MunicipalSource.TceRs]: { label: 'TCE-RS', url: 'https://dados.tce.rs.gov.br/dataset', covers: (city: Municipality) => city.state === 'RS', requiresAgency: true },
  [MunicipalSource.TceRn]: { label: 'TCE-RN', url: TCE_RN_DOCS, covers: (city: Municipality) => city.state === 'RN', requiresAgency: true },
};

export function parseMunicipalSource(value: string | undefined): MunicipalSource | undefined {
  return Object.values(MunicipalSource).find((source) => source === value);
}

export function parseMunicipalWindow(value: string): MunicipalWindow {
  const [sourceId, code, year, agencyCode, extra] = value.split(':');
  const source = parseMunicipalSource(sourceId);
  const municipality = IBGE_MUNICIPALITIES.find((city) => city.code === code);
  const endingYear = source && municipalSourceProfiles[source].throughYear;
  if (!source || !municipality ||
    !municipalSourceProfiles[source].covers(municipality) || !year || !/^(19|20)\d{2}$/.test(year) || extra !== undefined ||
    (endingYear !== undefined && Number(year) > endingYear) ||
    (municipalSourceProfiles[source].requiresAgency ? !/^\d{1,10}$/.test(agencyCode ?? '') : agencyCode !== undefined)) {
    throw new Error('Use fonte:código-IBGE:ano com um município atendido. Para tce-rs e tce-rn, acrescente :código-do-órgão.');
  }
  return { source, municipality, year: Number(year), ...(agencyCode ? { agencyCode } : {}) };
}

export function municipalWindowsForYear(source: MunicipalSource, year: number): MunicipalWindow[] {
  const profile = municipalSourceProfiles[source];
  if (profile.requiresAgency || (profile.throughYear !== undefined && year > profile.throughYear)) return [];
  return IBGE_MUNICIPALITIES.filter(profile.covers).map((municipality) => ({ source, municipality, year }));
}

export function municipalHistoryWindows(sources: readonly MunicipalSource[], lastYear: number): MunicipalWindow[] {
  const windows: MunicipalWindow[] = [];
  for (const source of new Set(sources)) {
    const municipalities = municipalWindowsForYear(source, 2021);
    for (const window of municipalities) {
      const throughYear = Math.min(lastYear, municipalSourceProfiles[source].throughYear ?? lastYear);
      for (let year = 2021; year <= throughYear; year += 1) windows.push({ ...window, year });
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

const EARLIEST_SOURCE_DAY = '1990-01-01';
const DAY_MS = 86_400_000;

/** Dia dentro de [1990-01-01, hoje + `aheadDays`]; fora disso (erro de digitação na fonte: 3023, 0002...) fica vazio. */
function plausibleDay(value: unknown, aheadDays: number, now: Date): string | null {
  const day = civilDay(value);
  if (!day) return null;
  const latest = new Date(now.getTime() + aheadDays * DAY_MS).toISOString().slice(0, 10);
  return day >= EARLIEST_SOURCE_DAY && day <= latest ? day : null;
}

/** Fato já ocorrido (publicação, assinatura, autuação): até 7 dias à frente, folga para fuso e cadastro antecipado. */
export function pastSourceDay(value: unknown, now: Date = new Date()): string | null {
  return plausibleDay(value, 7, now);
}

/** Data agendada (sessão, abertura, início de vigência): até 1 ano à frente. */
export function scheduledSourceDay(value: unknown, now: Date = new Date()): string | null {
  return plausibleDay(value, 366, now);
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
  if (!response.ok) throw sourceStatusError(`Fonte municipal retornou HTTP ${response.status}`, response.status);
  return response;
}

function tceUrl(window: MunicipalWindow, dataset: MunicipalDataset, start: number): string {
  const params = new URLSearchParams({ ano: String(window.year), municipio: normalized(window.municipality.name), inicio: String(start),
    limite: String(TCE_PAGE_SIZE) });
  return `${TCE_RJ_API}/${dataset === 'notices' ? 'licitacoes' : 'contratos_municipio'}?${params}`;
}

async function* readPetropolisSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch) {
  const folder = dataset === 'notices' ? 'licitacoes' : 'contratos';
  const response = await fetchSource(`${PETROPOLIS_PORTAL}/${folder}/geracsv?ano=${window.year}`, fetcher, true);
  const bytes = await response.arrayBuffer();
  const csv = new TextDecoder().decode(bytes);
  const decoded = csv.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : csv;
  const idColumn = dataset === 'notices' ? 'Licitacao.id' : 'Contrato.id';
  if (!decoded.split('\n', 1)[0]?.split(';').includes(idColumn)) throw new Error('A origem retornou um CSV diferente do catálogo esperado.');
  const rows = parseMunicipalCsv(decoded);
  for (let index = 0; index < rows.length; index += TCE_PAGE_SIZE) yield rows.slice(index, index + TCE_PAGE_SIZE);
}

async function* readTceRjSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch) {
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

type MunicipalSourceReader = (window: MunicipalWindow, dataset: MunicipalDataset,
  fetcher: typeof fetch, options: MunicipalSourceOptions) => AsyncGenerator<SourceRow[]>;

const sourceReaders: Record<MunicipalSource, MunicipalSourceReader> = {
  [MunicipalSource.Petropolis]: readPetropolisSource,
  [MunicipalSource.TceCe]: readTceCeSource,
  [MunicipalSource.TceMa]: readTceMaSource,
  [MunicipalSource.TceMaSacop]: readTceMaSacopSource,
  [MunicipalSource.TcePe]: readTcePeSource,
  [MunicipalSource.TcePr]: readTcePrSource,
  [MunicipalSource.TceRj]: readTceRjSource,
  [MunicipalSource.TceRs]: readTceRsSource,
  [MunicipalSource.TceRn]: readTceRnSource,
};

export function readMunicipalSource(window: MunicipalWindow, dataset: MunicipalDataset, fetcher: typeof fetch = fetch,
  options: MunicipalSourceOptions = {},
): AsyncGenerator<SourceRow[]> {
  return sourceReaders[window.source](window, dataset, fetcher, options);
}

function tcePrId(window: MunicipalWindow, raw: SourceRow, field: 'idLicitacao' | 'idContrato'): string | null {
  const agency = text(raw['idPessoa']);
  const id = text(raw[field]);
  return agency && id && /^\d+$/.test(agency) && /^\d+$/.test(id) ? payloadHash([window.municipality.code, agency, id]) : null;
}

function tcePrModality(raw: SourceRow): string | null {
  const label = text(raw['dsModalidadeLicitacao']);
  if (label === 'Processo Dispensa') return 'Dispensa';
  if (label === 'Processo Inexigibilidade') return 'Inexigibilidade';
  return label;
}

function tceRsNoticeId(window: MunicipalWindow, raw: SourceRow): string | null {
  const number = text(raw['NR_LICITACAO']);
  const modality = text(raw['CD_TIPO_MODALIDADE']);
  const year = text(raw['ANO_LICITACAO']);
  return window.agencyCode && number && modality && year && /^(19|20)\d{2}$/.test(year)
    ? payloadHash([window.agencyCode, Number(year), modality, number]) : null;
}

export function parseMunicipalNoticeReference(value: string | null) {
  const [source, nativeId, extra] = value?.split(':') ?? [];
  if ((source !== MunicipalSource.TceRs && source !== MunicipalSource.TceCe && source !== MunicipalSource.TceMa && source !== MunicipalSource.TceMaSacop && source !== 'diario-oficial') ||
    !nativeId || !/^[a-f0-9]{64}$/.test(nativeId) || extra !== undefined) return null;
  return { source, nativeId };
}

function tceCeNoticeId(window: MunicipalWindow, date: unknown, number: unknown): string | null {
  const day = civilDay(text(date)?.slice(0, 10));
  const process = text(number);
  return day && process ? payloadHash([window.municipality.code, day, process]) : null;
}

function tceCeModality(raw: SourceRow): string | null {
  const kind = raw['modalidade_processo_administrativo'];
  if (kind === 'D') return 'Dispensa';
  if (kind === 'I') return 'Inexigibilidade';
  return null;
}

export function mapMunicipalNotice(window: MunicipalWindow, raw: SourceRow): MunicipalNotice | null {
  const ce = window.source === MunicipalSource.TceCe;
  const ma = window.source === MunicipalSource.TceMa;
  const sacop = window.source === MunicipalSource.TceMaSacop;
  const pe = window.source === MunicipalSource.TcePe;
  const pr = window.source === MunicipalSource.TcePr;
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
  if (sacop) raw = { Objeto: raw['objeto'], NumeroEdital: raw['numeroInstrumento'], ProcessoLicitatorio: raw['numeroProcesso'],
    Unidade: raw['unidade'], Modalidade: raw['tipoProcedimento'] };
  if (ma) raw = { Objeto: raw['objeto'], NumeroEdital: raw['numeroProcedimento'], ProcessoLicitatorio: raw['numeroProcesso'],
    Unidade: raw['nomeEntidadeProcedimento'], Modalidade: raw['nomeTipoProcedimento'], DataPublicacaoEdital: raw['dataPublicacao'],
    ValorEstimado: raw['valorSigiloso'] === true ? undefined : raw['valorEstimado'] };
  if (ce) raw = { Objeto: raw['descricao_objeto_licitacao'], ProcessoLicitatorio: raw['numero_licitacao'],
    Modalidade: tceCeModality(raw), DataPublicacaoEdital: raw['data_publicacao_edital'],
    ValorEstimado: raw['valor_orcado_estimado'] };
  if (pr) raw = { Objeto: raw['dsObjeto'], NumeroEdital: raw['nrEditalOrigem'] ?? raw['nrLicitacao'],
    Unidade: raw['nmEntidade'], Modalidade: tcePrModality(raw), DataPublicacaoEdital: text(raw['dtEdital'])?.slice(0, 10),
    ValorEstimado: raw['vlLicitacao'] };
  if (rs) raw = { Objeto: raw['DS_OBJETO'], NumeroEdital: raw['NR_LICITACAO'], ProcessoLicitatorio: raw['NR_PROCESSO'],
    Unidade: raw['NM_ORGAO'], DataPublicacaoEdital: raw['DT_ABERTURA'], ValorEstimado: raw['VL_LICITACAO'] };
  const object = text(raw[portal ? 'Licitacao.objeto' : 'Objeto']);
  const number = text(raw[portal ? 'Licitacao.numero' : 'NumeroEdital']);
  const process = portal ? null : text(raw['ProcessoLicitatorio']);
  const unit = text(raw[portal ? 'Secretaria.nome' : 'Unidade']);
  const modality = text(raw[portal ? 'Modalidade.nome' : 'Modalidade']);
  const publishedDay = pastSourceDay(raw[portal ? 'Licitacao.Data' : 'DataPublicacaoEdital']);
  const sourceDate = publishedDay ?? (ce ? pastSourceDay(text(original['data_realizacao_autuacao_licitacao'])?.slice(0, 10))
    : ma ? scheduledSourceDay(text(original['dataSessao'])?.slice(0, 10)) : sacop ? scheduledSourceDay(original['dataAbertura']) : null);
  const id = sacop ? sacopNoticeId(original['id']) : ma ? tceMaNoticeId(window, original['entidadeId'], original['anoProcedimento'], original['idProcedimento'])
    : ce ? tceCeNoticeId(window, original['data_realizacao_autuacao_licitacao'], process)
    : pr ? tcePrId(window, original, 'idLicitacao') : rs ? tceRsNoticeId(window, original)
    : pe ? text(original['CODIGOPL']) : portal ? text(raw['Licitacao.id']) :
    unit && (number || process) ? payloadHash([municipality.code, window.year, unit, modality, number, process]) : null;
  if (!id || !object || (portal && !/^\d{1,12}$/.test(id))) return null;
  const purchase = ce ? normalizeSimPncpControl(original['numero_id_contratacao_pncp'], '1') : ma ? text(original['idContratacaoPncp']) : null;
  const cePurchaseLink = ce && purchase ? pncpAppLinkOfControl(purchase, 'editais') : null;
  const prNoticeLink = pr ? tcePrRecordLink(original, 'notices', window.year) : null;
  return {
    nativeId: id,
    sourceDate,
    ...(purchase && purchase.slice(14, 17) === '-1-' && PURCHASE_CONTROL_NUMBER.test(purchase) ? { officialPurchaseId: purchase } : {}),
    row: {
      procurementObject: object,
      agencyName: unit,
      ...(rs ? { agencyCnpj: text(original['agencyCnpj']) }
        : ma || sacop ? { agencyCnpj: tceMaCompanyDocument(original[ma ? 'cnpjProcedimento' : 'cnpj']) ?? null } : {}),
      governmentSphere: 'M',
      state: municipality.state,
      cityName: municipality.name,
      cityIbgeCode: municipality.code,
      modalityId: modalityId(modality),
      modalityName: modality,
      situationName: sacop ? text(original['status']) : ma ? text(original['statusMuralStr']) : pr ? text(original['dsTipoSituacaoLicitacao'])
        : pe ? text(original['SITUACAOLICITACAO']) : portal ? text(raw['Situacao.nome']) : null,
      purchaseYear: window.year,
      purchaseNumber: number,
      processNumber: process,
      publishedAt: portal || pe || pr || rs ? null : publication(pastSourceDay(raw['DataPublicacaoOficial']) ?? publishedDay),
      estimatedTotalValue: valueInReais(raw[portal ? 'Licitacao.valor' : 'ValorEstimado']),
      sourceSystemLink: sacop ? sacopDetailLink('notices', original['id']) : ma ? tceMaRecordLink('notices', original)
        : rs ? tceRsDetailLink(original['LINK_LICITACON_CIDADAO']) ?? municipalSourceProfiles[window.source].url
        : pe ? tcePePdfLink(original['LinkArquivo']) ?? TCE_PE_CATALOG : portal ? documentLink('notices', id) : cePurchaseLink ?? prNoticeLink ?? municipalSourceProfiles[window.source].url,
      payloadHash: payloadHash(original),
    },
  };
}

export function municipalPncpContractNumber(source: MunicipalSource, raw: SourceRow): string | null {
  if (source === MunicipalSource.TceCe) return normalizeSimPncpControl(raw['numero_id_contrato_pncp'], '2');
  const control = source === MunicipalSource.TceMa ? text(raw['idContratoPncp']) : null;
  return control && PNCP_CONTRACT_KEY_PATTERN.test(control) ? control : null;
}

export function mapMunicipalContract(window: MunicipalWindow, raw: SourceRow): TenderContractRow | null {
  const ce = window.source === MunicipalSource.TceCe;
  const ma = window.source === MunicipalSource.TceMa;
  const sacop = window.source === MunicipalSource.TceMaSacop;
  const pe = window.source === MunicipalSource.TcePe;
  const pr = window.source === MunicipalSource.TcePr;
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
  if (sacop) raw = { Objeto: raw['objeto'], NumeroContrato: raw['numeroContrato'], UnidadeGestora: raw['unidade'],
    Contratado: raw['fornecedor'], CNPJCPFContratado: raw['cnpjFornecedor'], AnoContrato: raw['anoContrato'],
    ValorContrato: raw['valorContrato'], ProcessoLicitatorio: raw['numeroProcesso'], DataAssinaturaContrato: raw['dataAssinatura'] };
  if (ma) raw = { Objeto: raw['objeto'], NumeroContrato: raw['numeroContrato'], UnidadeGestora: raw['nomeEntidadeContratante'],
    Contratado: raw['nomeContratado'], AnoContrato: raw['anoContrato'], ValorContrato: raw['valor'],
    CNPJCPFContratado: raw['contratado'], ProcessoLicitatorio: raw['numeroProcesso'],
    DataAssinaturaContrato: text(raw['dataAssinatura'])?.slice(0, 10), DataVencimentoContrato: text(raw['dataFim'])?.slice(0, 10) };
  if (ce) raw = { Objeto: raw['descricao_objeto_contrato'], NumeroContrato: raw['numero_contrato'],
    AnoContrato: text(raw['data_contrato'])?.slice(0, 4), ValorContrato: raw['valor_total_contrato'],
    ProcessoLicitatorio: raw['numero_processo_adm'], DataAssinaturaContrato: text(raw['data_contrato'])?.slice(0, 10),
    DataVencimentoContrato: text(raw['data_fim_vigencia_contrato'])?.slice(0, 10) };
  if (pr) raw = { Objeto: raw['dsObjeto'], NumeroContrato: raw['nrContrato'], UnidadeGestora: raw['nmEntidade'],
    Contratado: raw['nmContratado'], AnoContrato: raw['nrAnoContrato'], ValorContrato: raw['vlContrato'],
    TipoContrato: raw['dsTipoAtoContrato'], CNPJCPFContratado: raw['nrDocContratado'],
    DataAssinaturaContrato: text(raw['dtAssinatura'])?.slice(0, 10), DataVencimentoContrato: text(raw['dtFim'])?.slice(0, 10) };
  if (rs) raw = { Objeto: raw['DS_OBJETO'], NumeroContrato: raw['NR_CONTRATO'], UnidadeGestora: raw['NM_ORGAO'],
    AnoContrato: raw['ANO_CONTRATO'], ValorContrato: raw['VL_CONTRATO'], DataAssinaturaContrato: raw['DT_ASSINATURA'],
    DataVencimentoContrato: raw['DT_FINAL_VIGENCIA'], ProcessoLicitatorio: raw['NR_PROCESSO'], CNPJCPFContratado: raw['NR_DOCUMENTO'] };
  const object = text(raw[portal ? 'Contrato.objeto' : 'Objeto']);
  const number = text(raw[portal ? 'Contrato.numero' : 'NumeroContrato']);
  const agency = text(raw[portal ? 'Secretaria.nome' : 'UnidadeGestora']);
  const supplier = text(raw[portal ? 'Contrato.empresa' : 'Contratado']);
  const kind = text(raw[portal ? 'ModalidadeContrato.nome' : 'TipoContrato']);
  const signedAt = portal ? null : pastSourceDay(raw['DataAssinaturaContrato']);
  const sourceDate = pastSourceDay(raw[portal ? 'Contrato.data' : 'DataAssinaturaContrato']);
  const expiresOn = portal ? null : civilDay(raw['DataVencimentoContrato']);
  const year = Number(raw[portal ? 'Contrato.ano' : 'AnoContrato']);
  const supplierDocument = text(raw['CNPJCPFContratado'])?.replace(/\D/g, '') ?? '';
  const supplierCnpj = supplierDocument.length === 14 ? supplierDocument : null;
  const rsKind = text(original['TP_INSTRUMENTO']);
  const ceKind = text(original['tipo_contrato']);
  const process = portal ? null : text(raw['ProcessoLicitatorio'] ?? raw['ProcessoDispensa']);
  const nativeId = ma || sacop ? text(original['id']) : ce ? (number && signedAt && ceKind ? payloadHash([municipality.code, signedAt, ceKind, number, process]) : null)
    : pr ? tcePrId(window, original, 'idContrato') : rs ? (number && rsKind ? payloadHash([window.agencyCode, year, rsKind, number]) : null)
    : pe ? text(original['CodigoContrato']) : portal ? text(raw['Contrato.id']) : agency && number ? payloadHash([municipality.code, year, agency, number, signedAt, supplierCnpj ?? supplier, kind, object]) : null;
  if (!nativeId || !object || (sacop ? !/^(19|20)\d{2}$/.test(String(year)) : year !== window.year) ||
    (portal && !/^\d{1,12}$/.test(nativeId))) return null;
  const key = MUNICIPAL_CONTRACT_KEY_PREFIX + payloadHash([window.source, nativeId]).slice(0, 40);
  const ceControl = ce ? municipalPncpContractNumber(window.source, original) : null;
  const ceContractLink = ceControl ? pncpAppLinkOfControl(ceControl, 'contratos') : null;
  const contractDetailLink = ceContractLink ?? (pr ? tcePrRecordLink(original, 'contracts', year) : null);
  const noticeId = sacop ? sacopNoticeId(original['licitacao'])
    : ma ? tceMaNoticeId(window, original['entidadeIdProcedimento'], original['anoProcedimento'], original['idProcedimento'])
    : ce ? tceCeNoticeId(window, original['data_autuacao_processo_adm'], process)
    : rs ? tceRsNoticeId(window, original) : null;
  return {
    pncpControlNumber: key,
    purchaseControlNumber: noticeId ? `${window.source}:${noticeId}` : null,
    contractYear: year,
    contractSequence: portal && Number(nativeId) <= 2_147_483_647 ? Number(nativeId) : 0,
    contractNumber: number,
    processNumber: process,
    agencyCnpj: rs ? text(original['agencyCnpj'])
      : ma || sacop ? tceMaCompanyDocument(original[ma ? 'cnpjContratante' : 'cnpj']) ?? null : null,
    agencyName: portal || pe || pr || rs || ce || ma || sacop || window.source === MunicipalSource.TceRn ? agency : municipality.name,
    governmentSphere: 'M',
    unitCode: pr ? text(original['idPessoa']) : portal ? null : agency?.slice(0, 30) ?? null,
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
    termStart: ma ? scheduledSourceDay(text(original['dataInicio'])?.slice(0, 10))
      : ce ? scheduledSourceDay(text(original['data_inicio_vigencia_contrato'])?.slice(0, 10))
      : pr ? scheduledSourceDay(text(original['dtInicio'])?.slice(0, 10)) : rs ? scheduledSourceDay(original['DT_INICIO_VIGENCIA']) : null,
    originalTermEnd: expiresOn,
    expiresOn,
    contractTypeId: null,
    contractTypeName: kind,
    publishedAt: ma ? publication(pastSourceDay(text(original['dataPublicacao'])?.slice(0, 10))) : null,
    pncpUpdatedAt: null,
    pncpGlobalUpdatedAt: null,
    amendments: null,
    amendmentsReference: null,
    sourceLink: sacop ? sacopDetailLink('contracts', original['id']) : ma ? tceMaRecordLink('contracts', original)
      : rs ? tceRsDetailLink(original['LINK_LICITACON_CIDADAO']) ?? municipalSourceProfiles[window.source].url
      : pe ? tcePePdfLink(original['LinkArquivo']) ?? TCE_PE_CATALOG : portal ? documentLink('contracts', nativeId) : contractDetailLink ?? municipalSourceProfiles[window.source].url,
    sourceDate,
    payloadHash: payloadHash(contractDetailLink ? [original, contractDetailLink] : original),
  };
}
