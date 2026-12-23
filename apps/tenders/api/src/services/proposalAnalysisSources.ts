import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { fetchOfficialDocument, fileFormat, officialDocumentDownloadId, type OfficialDocument } from './officialDocuments';
import type { ProposalAiPart, ProposalExtraction } from './proposalAiProvider';
import type { AnalyzedProposalItem, AnalyzedRequirement, ProposalEvidence, ProposalSource } from './proposalAnalysisTypes';
import { findDocumentType, type DocumentTypeDefinition } from '../domains';

const MAX_FILES = 12;
const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_VISUAL_PAGES = 24;
const MAX_TEXT = 420_000;
const MAX_PAGES = 160;

function compact(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('pt-BR').replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ').trim();
}

async function readOfficialFile(document: OfficialDocument, signal: AbortSignal, fetcher: typeof fetch) {
  const response = await fetchOfficialDocument(document.url, AbortSignal.any([signal, AbortSignal.timeout(9_000)]), fetcher);
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_FILE_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_FILE_BYTES) return null;
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = Buffer.concat(chunks);
  const format = fileFormat(bytes.subarray(0, 512), (response.headers.get('content-type') ?? '').split(';')[0]!.toLowerCase().trim());
  return { bytes, extension: format.extension };
}

async function readPdf(bytes: Buffer, signal: AbortSignal) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  signal.throwIfAborted();
  const pdfAssets = dirname(require.resolve('pdfjs-dist/package.json')).replaceAll('\\', '/');
  const task = getDocument({
    data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, useWasm: false, disableFontFace: true,
    standardFontDataUrl: pdfAssets + '/standard_fonts/',
    cMapUrl: pdfAssets + '/cmaps/', cMapPacked: true,
  });
  const abort = () => void task.destroy().catch(() => undefined);
  signal.addEventListener('abort', abort, { once: true });
  try {
    const pdf = await task.promise;
    const count = pdf.numPages;
    const pages: string[] = [];
    let chars = 0;
    for (let index = 1; index <= Math.min(count, MAX_PAGES) && chars < MAX_TEXT; index++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      const text = content.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').trim();
      page.cleanup();
      pages.push(text.slice(0, MAX_TEXT - chars));
      chars += text.length;
    }
    return { count, pages, truncated: count > pages.length || chars > MAX_TEXT };
  } finally {
    signal.removeEventListener('abort', abort);
    await task.destroy();
  }
}

export async function collectProposalSources(documents: OfficialDocument[], signal: AbortSignal, fetcher: typeof fetch) {
  const sources: ProposalSource[] = [];
  const parts: ProposalAiPart[] = [];
  const verifiedPages = new Map<number, string[]>();
  const visualPages = new Map<number, number>();
  const hash = createHash('sha256').update(JSON.stringify(documents));
  let remainingText = MAX_TEXT;
  let remainingVisualPages = MAX_VISUAL_PAGES;
  let remainingVisualBytes = 12 * 1024 * 1024;
  const readingSignal = AbortSignal.any([signal, AbortSignal.timeout(35_000)]);
  const unique = [...new Map(documents.map((document) => [document.url, document])).values()];
  const priority = ({ title, typeName }: OfficialDocument) => {
    const label = compact([title, typeName].filter(Boolean).join(' '));
    return /retifica|republica|errata/.test(label) ? 0 : /edital|termo de refer/.test(label) ? 1 : 2;
  };
  unique.sort((left, right) => priority(left) - priority(right) || left.sequence - right.sequence);
  for (const [index, document] of unique.entries()) {
    signal.throwIfAborted();
    const id = index + 1;
    const name = (document.title ?? document.typeName ?? 'Arquivo oficial ' + document.sequence).slice(0, 200);
    const source: ProposalSource = { id, name, downloadId: officialDocumentDownloadId(document.url), status: 'unavailable' };
    sources.push(source);
    if (!source.downloadId || index >= MAX_FILES || readingSignal.aborted) continue;
    try {
      const file = await readOfficialFile(document, readingSignal, fetcher);
      if (!file) continue;
      source.contentHash = createHash('sha256').update(file.bytes).digest('hex');
      hash.update(source.contentHash);
      const heading = `Fonte ${id}. ${name}. Publicação: ${document.publishedAt ?? 'não informada'}.`;
      const { pages, count, truncated } = file.extension === 'pdf' ? await readPdf(file.bytes, readingSignal)
        : ['txt', 'csv'].includes(file.extension)
          ? { pages: [file.bytes.toString('utf8')], count: 1, truncated: false }
          : { pages: [], count: 0, truncated: true };
      if (!count) continue;
      const needsVision = pages.some((page) => compact(page).length < 32);
      if (needsVision && file.extension === 'pdf' && count <= remainingVisualPages && file.bytes.length <= remainingVisualBytes) {
        remainingVisualPages -= count;
        remainingVisualBytes -= file.bytes.length;
        parts.push({ text: heading }, { filename: `fonte-${id}.pdf`, pdf: file.bytes });
        visualPages.set(id, count);
        verifiedPages.set(id, pages.map(compact));
        source.status = 'visual';
        continue;
      }
      let partial = truncated || needsVision;
      const provided = pages.map((page) => {
        const included = page.slice(0, remainingText);
        remainingText -= included.length;
        partial ||= included.length !== page.length;
        return included;
      });
      if (!provided.some((page) => page.trim())) continue;
      verifiedPages.set(id, provided.map(compact));
      parts.push({ text: heading + '\n' + provided.map((page, pageIndex) =>
        page.trim() ? `Página ${pageIndex + 1}\n${page}` : '').filter(Boolean).join('\n\n') });
      source.status = partial ? 'partial' : 'text';
    } catch (error) {
      signal.throwIfAborted();
      console.warn('Proposal official source could not be read:', { id, kind: error instanceof Error ? error.name : 'unknown' });
    }
  }
  const version = hash.update(JSON.stringify(sources)).digest('hex');

  function checkEvidence(evidence: Omit<ProposalEvidence, 'verified'>): ProposalEvidence | null {
    const text = verifiedPages.get(evidence.source)?.[evidence.page - 1];
    const excerpt = compact(evidence.excerpt);
    const verified = excerpt.length >= 12 && Boolean(text?.includes(excerpt));
    if (!verified && !text && (visualPages.get(evidence.source) ?? 0) < evidence.page) return null;
    return { ...evidence, verified };
  }
  return { sources, parts, version, checkEvidence };
}

export function resolveProposalExtraction(
  output: ProposalExtraction, publicItems: AnalyzedProposalItem[], checkEvidence: Awaited<ReturnType<typeof collectProposalSources>>['checkEvidence'],
  catalog: readonly DocumentTypeDefinition[] = [],
) {
  const items = new Map(publicItems.map((item) => [item.number, item]));
  const requirements = new Map<string, AnalyzedRequirement>();
  let complete = output.complete;
  for (const row of output.requirements) {
    const evidence = checkEvidence(row.evidence);
    if (!evidence?.verified) complete = false;
    if (!evidence) continue;
    // Só vale o código de um tipo ativo da conta; sem ele, fica a sugestão de tipo a criar.
    const type = findDocumentType(catalog, row.type);
    const catalogType = type && !type.archived && type.page !== 'orcamento' ? type.id : null;
    const suggestedType = catalogType ? null : row.suggestedType ?? null;
    const key = JSON.stringify([catalogType, compact(row.label), row.maxAgeDays, row.condition && compact(row.condition),row.lot,row.phase,row.due,row.officialModel,row.anonymous,row.signature]);
    const existing = requirements.get(key);
    if (!existing || (!existing.evidence.verified && evidence.verified)) {
      requirements.set(key, { ...row, type: catalogType, suggestedType, evidence });
    }
  }
  for (const row of output.items) {
    const evidence = checkEvidence(row.evidence);
    if (!evidence?.verified) complete = false;
    if (!evidence) continue;
    const existing = items.get(row.number);
    if (!existing) {
      items.set(row.number, { ...row, evidence });
    } else if (!existing.evidence || existing.evidence.verified) {
      const differs = existing.quantity !== null && row.quantity !== null && existing.quantity !== row.quantity
        || Boolean(existing.unit && row.unit && compact(existing.unit) !== compact(row.unit))
        || Boolean(existing.description && compact(existing.description) !== compact(row.description));
      items.set(row.number, { ...existing, evidence, differsFromStructured: existing.differsFromStructured || differs });
    }
  }
  return { items: [...items.values()].sort((left, right) => left.number - right.number),
    requirements: [...requirements.values()], complete };
}
