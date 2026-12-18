import { BRAZILIAN_STATES, TENDER_MODALITIES } from '../domains';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { isValidCalendarDate } from './dates';
import { classifyDiaryAct, diaryReferences, normalizeDiaryLabel, type DiaryAct, type DiaryActKind } from './domScArchive';
import { payloadHash } from './mapping';
import type { DiaryArchive } from '../contractStore/diaryArchives';

export const DIARY_NOTICE_SOURCE = 'diario-oficial';
const regionalPortals: Record<string, string> = {
  AC: 'https://diario.ac.gov.br/',
  AM: 'https://diariomunicipalaam.org.br/',
  AP: 'https://diofe.portal.ap.gov.br/',
  BA: 'https://www.diariomunicipal.com.br/bahia/pesquisar',
  DF: 'https://sinj.df.gov.br/sinj/PesquisarDiretorioDiario.aspx',
  ES: 'https://ioes.dio.es.gov.br/dom',
  MA: 'https://diariooficial.famem.org.br/dom/dom/todasEdicoes',
  MS: 'https://diariooficialms.com.br/assomasul',
  MT: 'https://amm.diariomunicipal.org/edicoes/',
  PI: 'https://www.diarioficialdosmunicipios.org/edicoes_anteriores_esc_ano.html',
  SE: 'https://iose.se.gov.br/diario-oficial',
  SP: 'https://www.imprensaoficial.com.br/',
  TO: 'https://diariooficial.marianopolis.to.gov.br/',
};
const sigpubPortals: Record<string, string> = {
  AL: 'ama', CE: 'aprece', GO: 'agm', MG: 'amm-mg', PA: 'famep', PB: 'famup', PE: 'amupe',
  PR: 'amp', RJ: 'aemerj', RN: 'femurn', RO: 'arom', RR: 'amr', RS: 'famurs',
};
const cities = new Map(IBGE_MUNICIPALITIES.map((city) => [`${city.state}:${normalizeDiaryLabel(city.name)}`, city]));
const ordinals = ['primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'setimo', 'oitavo', 'nono', 'decimo'];
const heading = new RegExp('^(?:(?:extrato|aviso|publicacao)\\s+(?:de|do|da)\\s+)?(?:(?:' + ordinals.join('|') +
  '|\\d+\\s*(?:o|a))\\s+)?(?:termo\\s+(?:aditivo|de\\s+apostilamento|de\\s+rescisao)|aditivo|apostilamento|retificacao|errata|rescisao|edital|contrato|pregao|concorrencia|inexigibilidade|dispensa|credenciamento|adjudicacao|homologacao|resultado|licitacao)\\b');

export type DiaryEvidence = Omit<DiaryAct, 'dateSource' | 'sourceCategory' | 'text'> & {
  state: string;
  page: number | null;
  agencyCnpj: string | null;
  supplierCnpj: string | null;
  supplierName: string | null;
  object: string | null;
  signedAt: string | null;
  proposalClosesAt: string | null;
  municipalityConfirmed: boolean;
  modalityId: number | null;
  termNumber: string | null;
  value: string | null;
  termStart: string | null;
  termEnd: string | null;
  increase: string | null;
  reduction: string | null;
};

export function diaryDocumentText(value: string) {
  return value.replace(/<(?:br|\/p|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&(?:nbsp|#160);/gi, ' ').replace(/&amp;/gi, '&').replace(/\t/g, ' ');
}

const clean = (value: string | undefined, limit: number) => value?.replace(/\s+/g, ' ').trim().slice(0, limit) || null;
const cnpjPattern = '(\\d{2}\\.?\\d{3}\\.?\\d{3}[/]?\\d{4}-?\\d{2})';

function exactCnpj(text: string, field: string) {
  const values = [...new Set([...text.matchAll(new RegExp(`(?:^|[\\n;])\\s*(?:${field})\\s*[:№°-]?\\s*${cnpjPattern}\\b`, 'gim'))]
    .map((match) => match[1]!.replace(/\D/g, '')))];
  return values.length === 1 ? values[0]! : null;
}

function civil(value: string | undefined) {
  const date = value?.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, '$3-$2-$1');
  return date && isValidCalendarDate(date) ? date : null;
}

function roleEvidence(text: string, role: 'contratante' | 'contratada') {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const label = role === 'contratante' ? /contratante/i : /contratad[oa]|fornecedor[a]?/i;
  const candidates: { cnpj: string; name: string | null }[] = [];
  for (const [index, line] of lines.entries()) {
    if (!label.test(line) || line.length > 300) continue;
    const leading = line.match(/^(?:contratante|contratad[oa]|fornecedor[a]?)\s*:\s*(.+)/i)?.[1];
    const trailing = line.match(/^(.{3,200}?)\s*[-–—,]\s*(?:contratante|contratad[oa]|fornecedor[a]?)\.?$/i)?.[1];
    const name = leading ?? trailing;
    if (!name) continue;
    const around = [line, lines[index + 1] ?? ''].join('\n');
    const match = around.match(new RegExp('cnpj(?:/mf)?\\s*[:nº. °-]*\\s*' + cnpjPattern, 'i'));
    if (match) candidates.push({ cnpj: match[1]!.replace(/\D/g, ''), name: clean(name.replace(/\s*[,;–-]?\s*CNPJ.*$/i, ''), 200) });
  }
  return candidates.length && new Set(candidates.map((item) => item.cnpj)).size === 1 ? candidates[0]! : null;
}

function municipalAgencyCnpj(act: Pick<DiaryAct, 'city' | 'cityCode'>, text: string): string | null {
  if (!act.city || !act.cityCode) return null;
  const city = normalizeDiaryLabel(act.city).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const normalized = normalizeDiaryLabel(text.slice(0, 8000));
  const pattern = new RegExp(`\\b(?:municipio|prefeitura municipal) de ${city}\\b[^;]{0,300}?\\b(?:inscrit[oa]\\s+(?:no|na)\\s+)?cnpj(?:[/ -]mf)?\\s*(?:sob\\s+)?(?:o\\s+)?(?:n[.o°]*\\s*)?[:.]?\\s*${cnpjPattern}`, 'g');
  const codes = [...new Set([...normalized.matchAll(pattern)].map((match) => match[1]!.replace(/\D/g, '')))];
  return codes.length === 1 ? codes[0]! : null;
}

function labeledValue(text: string, label: string) {
  const raw = text.match(new RegExp(`(?:^|\\n)\\s*(?:${label})\\s*[:–-]\\s*(?:R\\$\\s*)?([0-9.]+,[0-9]{2})`, 'i'))?.[1];
  const value = raw?.replace(/\./g, '').replace(',', '.');
  return value && /^\d{1,16}\.\d{2}$/.test(value) ? value : null;
}

function punctuationFree(value: string) {
  return normalizeDiaryLabel(value).replace(/\s*[-–—]\s*/g, ' ');
}

export function evidenceForDiaryAct(
  act: Omit<DiaryAct, 'dateSource' | 'sourceCategory' | 'text'>, state: string, rawText: string, page: number | null,
): DiaryEvidence {
  const text = diaryDocumentText(rawText);
  const body = text.match(/(?:^|\n)\s*(?:descri[cç][aã]o do objeto|objeto(?: da (?:licita[cç][aã]o|contrata[cç][aã]o))?)\s*[:“"–-]\s*([\s\S]{1,12000}?)(?=\n\s*[\p{L} /-]{2,40}:|$)/iu)?.[1];
  const buyer = roleEvidence(text, 'contratante');
  const supplier = roleEvidence(text, 'contratada');
  const agencyCnpj = exactCnpj(text, 'cnpj(?:\u0020d[oae])? (?:org[aã]o|contratante|munic[ií]pio)') ?? buyer?.cnpj ?? municipalAgencyCnpj(act, text);
  const supplierCnpj = exactCnpj(text, 'cnpj(?:\u0020d[oae])? (?:contratad[oa]|fornecedor[a]?)') ?? supplier?.cnpj ?? null;
  const signedAt = civil(text.match(/(?:data (?:d[ae] )?assinatura|assinado em)\s*:\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1]);
  const closes = text.match(/(?:encerramento (?:d[ae] )?(?:propostas|recebimento)|data limite (?:d[ae] )?propostas)\s*:\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})(?:\s+[aà]s?)?\s+(\d{2}):(\d{2})/i);
  const closeDay = civil(closes?.[1]);
  const closesAt = closeDay && closes && Number(closes[2]) < 24 && Number(closes[3]) < 60 ? `${closeDay}T${closes[2]}:${closes[3]}:00-03:00` : null;
  const modalityLabel = punctuationFree([act.title, text.slice(0, 200)].join(' '));
  const modality = [...TENDER_MODALITIES].sort((a, b) => b.name.length - a.name.length)
    .find(({ name }) => modalityLabel.includes(punctuationFree(name)));
  const termNumber = clean(normalizeDiaryLabel(act.title)
    .match(/(?:termo aditivo|aditamento|apostilamento|aditivo|rescisao)\s*(?:n[o°.]?\s*)?(\d{1,8}(?:[/-]20\d{2})?)\b/)?.[1], 40)
    ?? (normalizeDiaryLabel(act.title).match(/\b(\d+)\s*[o°]\s+(?:termo\s+)?(?:aditivo|apostilamento)\b/)?.[1] ?? null)
    ?? (() => { const ordinal = ordinals.findIndex((part) => normalizeDiaryLabel(act.title).includes(part + ' termo'));
      return ordinal < 0 ? null : String(ordinal + 1); })();
  const validity = text.match(/(?:^|\n)\s*(?:vig[eê]ncia|prazo de vig[eê]ncia)\s*:\s*(?:de\s+)?(\d{2}\/\d{2}\/\d{4})\s+(?:a|at[eé])\s+(\d{2}\/\d{2}\/\d{4})/i);
  return {
    ...act, state, page, agencyCnpj, supplierCnpj, signedAt, proposalClosesAt: closesAt,
    supplierName: clean(text.match(/(?:^|\n)\s*(?:contratad[oa]|fornecedor[a]?|empresa contratada)\s*:\s*([^\n;]{2,300})/i)?.[1], 200) ?? supplier?.name ?? null,
    object: clean(body, 4000), municipalityConfirmed: Boolean(act.cityCode),
    modalityId: modality?.id ?? null, termNumber,
    value: labeledValue(text, 'valor global|valor total(?: estimado| do contrato)?|valor estimado'),
    termStart: civil(validity?.[1]), termEnd: civil(validity?.[2]),
    increase: labeledValue(text, 'valor acrescido|valor do acrescimo|acr[eé]scimo'),
    reduction: labeledValue(text, 'valor suprimido|valor da supress[aã]o|supress[aã]o'),
  };
}

type DiaryCity = (typeof IBGE_MUNICIPALITIES)[number];
interface PdfSection {
  title: string;
  kind: DiaryActKind;
  page: number;
  city: DiaryCity | null;
  agency: string | null;
  lines: string[];
}
export interface DiaryPdfContext {
  page?: number;
  city?: DiaryCity | null;
  agency?: string | null;
  section?: PdfSection;
}

function sourceOf(archive: DiaryArchive) {
  return archive.publisher === 'sigpub' && sigpubPortals[archive.state]
    ? `https://www.diariomunicipal.com.br/${sigpubPortals[archive.state]}/` : regionalPortals[archive.state];
}

export function flushDiaryPdfContext(archive: DiaryArchive, context: DiaryPdfContext, emit: (act: DiaryEvidence) => void): number {
  const section = context.section;
  delete context.section;
  const source = sourceOf(archive);
  if (!section || !source) return 0;
  const text = section.lines.join('\n').slice(0, 64_000);
  const references = diaryReferences(section.title, text);
  if (!references.length || (section.kind === 'outro' && !references.some((ref) => ref.kind === 'pncp'))) return 0;
  if (section.kind === 'resultado' && !/\b(?:licitacao|contrato|pregao|concorrencia|contratacao|dispensa|inexigibilidade)\b/.test(normalizeDiaryLabel(text))) return 0;
  const code = payloadHash([archive.partition.split('-').slice(0, 2), archive.date, section.city?.code,
    section.kind, section.title, references, normalizeDiaryLabel(text)]);
  emit(evidenceForDiaryAct({
    code, kind: section.kind, title: section.title, publishedAt: archive.date, city: section.city?.name ?? null,
    cityCode: section.city?.code ?? null, agency: section.agency, publicationUrl: source, pdfUrl: null, references,
  }, archive.state, text, section.page));
  return 1;
}

export function diaryPdfPage(
  archive: DiaryArchive, page: number, rawText: string, emit: (act: DiaryEvidence) => void, shared?: DiaryPdfContext,
): number {
  if (!BRAZILIAN_STATES.some((code) => code === archive.state)) return 0;
  if (!sourceOf(archive)) return 0;
  const context = shared ?? {};
  const lines = diaryDocumentText(rawText).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  let emitted = 0;
  const flush = () => { emitted += flushDiaryPdfContext(archive, context, emit); };
  if (context.page !== undefined && page !== context.page + 1) {
    flush();
    context.city = null;
    context.agency = null;
  }
  context.page = page;
  const dotted = lines.filter((line) => /(?:\.\s*){10,}/.test(line)).length;
  if ((lines.some((line) => normalizeDiaryLabel(line) === 'indice') && dotted > 1) || dotted > lines.length * 0.5) {
    flush();
    context.city = null;
    context.agency = null;
    return emitted;
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const normalized = normalizeDiaryLabel(line);
    const municipalHeader = normalized.match(/^(prefeitura|camara|municipio)(?: municipal)? de(?:\s+(.+))?$/);
    if (municipalHeader) {
      const name = (municipalHeader[2] ?? normalizeDiaryLabel(lines[index + 1] ?? '')).replace(/(?:\s*[/–-]\s*[a-z]{2}|\.)$/, '').trim();
      const city = cities.get(`${archive.state}:${name}`);
      if (city) {
        flush();
        context.city = city;
        const organization = municipalHeader[1] === 'camara' ? 'Câmara Municipal' : 'Prefeitura Municipal';
        context.agency = `${organization} de ${city.name}`;
        if (!municipalHeader[2]) index++;
        continue;
      }
    }
    if (/^(?:materia enviada por|publicado por|codigo identificador|consorcio (?:publico|intermunicipal)|associacao intermunicipal)\b/.test(normalized)) {
      flush();
      if (/^(?:consorcio|associacao)/.test(normalized)) { context.city = null; context.agency = null; }
      continue;
    }
    const kind = line.length < 280 && heading.test(normalized) ? classifyDiaryAct(line, '') : null;
    const strong = /^(?:extrato|aviso|publicacao|retificacao|errata|resultado|homologacao|adjudicacao|termo|(?:\d+\s*o|primeiro|segundo|terceiro|quarto) termo)\b/.test(normalized);
    if (kind && (!context.section || strong)) {
      flush();
      context.section = { title: line, kind, page, city: context.city ?? null, agency: context.agency ?? null, lines: [line] };
      continue;
    }
    if (context.section && context.section.lines.length < 1500) context.section.lines.push(line);
  }
  if (!shared) flush();
  return emitted;
}
