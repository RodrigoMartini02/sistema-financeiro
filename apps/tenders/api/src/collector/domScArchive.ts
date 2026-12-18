import { z } from 'zod/v4';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { DOM_SC_ACT_ID, domScActLink, isDomScPdfUrl } from './domScLinks';

const date = z.iso.date();
const actSchema = z.object({
  codigo: z.union([z.string(), z.number().int()]).transform(String).pipe(z.string().regex(DOM_SC_ACT_ID)),
  titulo: z.string().trim().min(1),
  data: z.string().nullish(),
  municipio: z.string().nullish(),
  entidade: z.string().nullish(),
  categoria: z.string().nullish(),
  texto: z.string().nullish(),
  url: z.string().nullish(),
});
const referencePattern = /\b(contrato(?:\s+(?:administrativo|original))?|processo(?:\s+(?:licitatorio|administrativo))?|edital|pregao(?:\s+(?:eletronico|presencial))?|concorrencia(?:\s+eletronica)?|dispensa(?:\s+de\s+licitacao)?|inexigibilidade|credenciamento|tomada\s+de\s+precos|convite)\s*(?:n[.\s]*[o°.]?\s*)?[:.]?\s*((?:\d{1,3}(?:\.\d{3})+|\d{1,12}))\s*[\/-]\s*(20\d{2})\b/g;
const relevant = /\b(licitac(?:ao|oes)|contratac(?:ao|oes)|contratos?|editais|edital|pregao|aditivos?|aditamentos?|apostila(?:mento)?|rescisao|distrato|dispensas?|inexigibilidades?|concorrencias?|credenciamento|tomada de precos|resultados?|homologac(?:ao|oes)|adjudicac(?:ao|oes)|retificac(?:ao|oes))\b/;

export type DiaryActKind = 'edital' | 'contrato' | 'aditivo' | 'apostilamento' | 'retificacao' | 'rescisao' | 'resultado' | 'outro';
type ReferenceKind = 'edital' | 'contrato' | 'processo' | 'pncp';

export interface DiaryAct {
  code: string;
  kind: DiaryActKind;
  publishedAt: string;
  dateSource: 'ato' | 'edicao';
  city: string | null;
  cityCode: string | null;
  agency: string | null;
  title: string;
  sourceCategory: string | null;
  publicationUrl: string;
  pdfUrl: string | null;
  text?: string;
  references: { kind: ReferenceKind; number: string }[];
}

export function normalizeDiaryLabel(value: string): string {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const cities = new Map(IBGE_MUNICIPALITIES.filter((city) => city.state === 'SC')
  .map((city) => [normalizeDiaryLabel(city.name), city]));

export function classifyDiaryAct(title: string, category: string): DiaryActKind | null {
  const label = normalizeDiaryLabel(title);
  const group = normalizeDiaryLabel(category);
  const combined = label + ' ' + group;
  if (/\b(?:concurso publico|processo seletivo|selecao simplificada|provimento de cargo|nomeacao)\b/.test(label)
    && !/\b(?:licitacao|contratacao|contrato|pregao)\b/.test(label)) return null;
  if (!relevant.test(combined)) return null;
  if (/\b(rescisao|distrato)\b/.test(label)) return 'rescisao';
  if (/\b(retificac(?:ao|oes)|errata|corrigenda)\b/.test(label)) return 'retificacao';
  if (/\b(apostila(?:mentos?)?)\b/.test(combined)) return 'apostilamento';
  if (/\b(aditivos?|aditamentos?|t\.?\s*a\.?\s+(?:ao|a|de)\s+contrato)\b/.test(combined)) return 'aditivo';
  if (/\b(homologac(?:ao|oes)|adjudicac(?:ao|oes)|resultados?)\b/.test(label)) return 'resultado';
  if (/\b(editais|edital|pregao|concorrencia|credenciamento|tomada de precos|aviso de licitacao)\b/.test(label)) return 'edital';
  if (/\bcontratos?\b/.test(combined)) return 'contrato';
  return 'outro';
}

export function diaryReferences(title: string, contents: string): DiaryAct['references'] {
  const text = normalizeDiaryLabel(title + ' ' + contents.replace(/<[^>]+>/g, ' ').replace(/&(?:nbsp|#160);/gi, ' '));
  const found = new Map<string, DiaryAct['references'][number]>();
  for (const [, label = '', number = '', year] of text.matchAll(referencePattern)) {
    const kind = label.startsWith('contrato') ? 'contrato' : label.startsWith('processo') ? 'processo' : 'edital';
    const formatted = number.replace(/\./g, '').replace(/^0+(?=\d)/, '') + '/' + year;
    found.set(kind + formatted, { kind, number: formatted });
  }
  for (const [number] of text.matchAll(/\b\d{14}-[12]-\d{6}\/20\d{2}\b/g)) {
    found.set(number, { kind: 'pncp', number });
  }
  return [...found.values()].sort((left, right) =>
    left.kind.localeCompare(right.kind) || left.number.localeCompare(right.number));
}

export function domScArchivePdf(value: string | null | undefined): string | null {
  if (!value) return null;
  const url = URL.parse(value.trim());
  if (!url || url.username || url.password || url.port || url.hash) return null;
  if (url.hostname === 'www.diariomunicipal.sc.gov.br') url.hostname = 'diariomunicipal.sc.gov.br';
  return isDomScPdfUrl(url) ? url.href : null;
}

export interface DiaryPdf {
  url: string;
  scope: 'original' | 'publicacao' | 'edicao';
  page?: number;
}

/** Finds the explicitly labelled original or the publication viewer for this official act. */
export function domScPublishedFile(html: string): DiaryPdf | null {
  let publication: DiaryPdf | null = null;
  for (const [, attributes = '', label = ''] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attributes.match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const raw = href?.[1] ?? href?.[2] ?? href?.[3];
    if (!raw) continue;
    const pdf = domScArchivePdf(raw);
    if (pdf && /\bsalvar original\b/i.test(label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '))) {
      return { url: pdf, scope: 'original' };
    }
    if (!/(?:^|\s)id\s*=\s*(?:"abrirPub"|'abrirPub'|abrirPub)(?:\s|$)/i.test(attributes)) continue;
    if (pdf) {
      publication = { url: pdf, scope: 'publicacao' };
      continue;
    }
    const url = URL.parse(raw);
    const page = url?.hash.match(/^#page=([1-9]\d{0,5})$/)?.[1];
    if (url?.origin !== 'https://edicao.dom.sc.gov.br' || url.username || url.password || url.search || !page
      || !/^\/20\d{2}\/(?:0[1-9]|1[0-2])\/\d{10,13}_[\w.-]+\.pdf$/i.test(url.pathname)) continue;
    url.hash = '';
    publication = { url: url.href, scope: 'edicao', page: Number(page) };
  }
  return publication;
}

/** IDs identify official acts globally. Accept the current official link and its legacy public form. */
export function domScArchiveActCode(link: string): string | null {
  const url = URL.parse(link);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const code = url.origin === 'https://static.dom.sc.gov.br' && url.searchParams.get('r') === 'site/atoView'
    ? url.searchParams.get('id')
    : ['diariomunicipal.sc.gov.br', 'www.diariomunicipal.sc.gov.br'].includes(url.hostname)
      ? url.searchParams.get('q')?.match(/^id:(\d+)$/)?.[1] : null;
  return code && DOM_SC_ACT_ID.test(code) ? code : null;
}

function items(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function* publications(payload: unknown): Generator<{ raw: unknown; editionDate?: unknown; editionCity?: unknown }> {
  if (Array.isArray(payload)) {
    for (const raw of payload) yield { raw };
  } else if (payload && typeof payload === 'object'
    && ('autopublicacoes' in payload || 'edicao_ordinaria' in payload || 'edicoes_ordinarias_exclusivas' in payload)) {
    if ('autopublicacoes' in payload) {
      for (const raw of items(payload.autopublicacoes)) yield { raw };
    }
    const groups = [
      'edicao_ordinaria' in payload ? payload.edicao_ordinaria : undefined,
      'edicoes_ordinarias_exclusivas' in payload ? payload.edicoes_ordinarias_exclusivas : undefined,
    ];
    for (const group of groups) {
      for (const edition of items(group).flat(Infinity)) {
        if (edition == null) continue;
        if (!edition || typeof edition !== 'object' || !('atos' in edition)) {
          throw new Error('Edição do DOM/SC sem uma coleção de atos.');
        }
        const editionDate = 'data' in edition ? edition.data : undefined;
        const editionCity = 'municipio' in edition ? edition.municipio : undefined;
        for (const raw of items(edition.atos)) yield { raw, editionDate, editionCity };
      }
    }
  } else {
    throw new Error('Estrutura desconhecida no JSON do DOM/SC.');
  }
}

function isoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const day = value.trim().slice(0, 10);
  const converted = day.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
  return date.safeParse(converted).success ? converted : null;
}

export function readDomScArchiveJson(payload: unknown, write: (act: DiaryAct) => void) {
  const counts = { examined: 0, relevant: 0, invalid: 0 };
  for (const { raw, editionDate, editionCity } of publications(payload)) {
    counts.examined++;
    const parsed = actSchema.safeParse(raw);
    if (!parsed.success) {
      counts.invalid++;
      continue;
    }
    const { codigo, titulo, categoria, data, municipio, entidade, texto, url } = parsed.data;
    const kind = classifyDiaryAct(titulo, categoria ?? '');
    if (!kind) continue;
    const edition = isoDate(editionDate);
    const publishedAt = edition ?? isoDate(data);
    if (!publishedAt) {
      counts.invalid++;
      continue;
    }
    const agency = entidade?.trim() || null;
    const agencyCity = agency && normalizeDiaryLabel(agency).match(/^(?:prefeitura|camara)(?: municipal)? de (.+)$/)?.[1];
    const cityName = municipio?.trim() || (typeof editionCity === 'string' ? editionCity.trim() : '');
    const city = cities.get(normalizeDiaryLabel(cityName)) ?? (agencyCity ? cities.get(agencyCity) : undefined);
    write({
      code: codigo, kind, publishedAt, dateSource: edition ? 'edicao' : 'ato', city: city?.name ?? (cityName || null),
      cityCode: city?.code ?? null, agency, title: titulo, sourceCategory: categoria?.trim() || null,
      publicationUrl: domScActLink(codigo), pdfUrl: domScArchivePdf(url), references: diaryReferences(titulo, texto ?? ''),
      ...(texto ? { text: texto } : {}),
    });
    counts.relevant++;
  }
  return counts;
}

export function mergeDiaryAct(existing: DiaryAct, next: DiaryAct): { act: DiaryAct; conflict: boolean } {
  const sameDateSource = existing.dateSource === next.dateSource;
  const preferredDate = existing.dateSource === 'edicao' || sameDateSource ? existing : next;
  const conflict = Boolean(
    (sameDateSource && existing.publishedAt !== next.publishedAt)
    || (existing.cityCode && next.cityCode && existing.cityCode !== next.cityCode)
    || (existing.agency && next.agency && normalizeDiaryLabel(existing.agency) !== normalizeDiaryLabel(next.agency))
    || (existing.pdfUrl && next.pdfUrl && existing.pdfUrl !== next.pdfUrl),
  );
  const allReferences = new Map([...existing.references, ...next.references].map((ref) => [ref.kind + ref.number, ref]));
  return {
    act: {
      ...existing, publishedAt: preferredDate.publishedAt, dateSource: preferredDate.dateSource,
      kind: existing.kind === 'outro' ? next.kind : existing.kind,
      city: existing.cityCode ? existing.city : next.city ?? existing.city, cityCode: existing.cityCode ?? next.cityCode,
      agency: existing.agency ?? next.agency, pdfUrl: existing.pdfUrl ?? next.pdfUrl,
      references: [...allReferences.values()].sort((left, right) => left.kind.localeCompare(right.kind) || left.number.localeCompare(right.number)),
    },
    conflict,
  };
}
