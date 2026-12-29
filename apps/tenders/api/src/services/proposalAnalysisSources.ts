import { createHash } from 'node:crypto';
import { fetchOfficialDocument, officialDocumentDownloadId, type OfficialDocument } from './officialDocuments';
import { openNoticePackage, readDocumentText } from './officialDocumentText';
import { createExcerptFinder, lettersOf, type NoticeText } from './noticeExcerpts';
import type { ProposalAiPart } from './proposalAiProvider';
import type { ProposalExtraction } from './proposalAiRequest';
import type { AnalyzedNotice, AnalyzedRequirement, ProposalSource, SuggestedDocumentType } from './proposalAnalysisTypes';
import { findDocumentType, type DocumentTypeDefinition } from '../domains';

const MEGABYTE = 1024 * 1024;
const MAX_FILES = 12;
/** Arquivos listados na tela: num pacote enorme, os que passarem daqui nem aparecem. */
const MAX_SOURCES = 40;
const MAX_FILE_BYTES = 6 * MEGABYTE;
const MAX_ARCHIVE_BYTES = 30 * MEGABYTE;
const MAX_ARCHIVED_FILE_BYTES = 20 * MEGABYTE;
const MAX_EXPANDED_BYTES = 60 * MEGABYTE;
const MAX_VISUAL_PAGES = 24;
const MAX_VISUAL_BYTES = 12 * MEGABYTE;
const MAX_TEXT = 1_500_000;
const MAX_PAGES = 600;
const READING_MS = 90_000;
const DOWNLOAD_MS = 20_000;

function compact(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('pt-BR').replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** O edital vem primeiro, para as exigências saírem com o número dele; a retificação, antes de tudo. */
function readingPriority(label: string) {
  const name = compact(label);
  if (/retifica|republica|errata/.test(name)) return 0;
  if (/edital/.test(name)) return 1;
  if (/termo de refer|(?:^|[^a-z])tr(?:[^a-z]|$)/.test(name)) return 2;
  // Dentro de um ZIP, o edital às vezes só leva o nome da modalidade.
  return /preg[aã]o|concorr[eê]ncia/.test(name) ? 1 : 3;
}

const isArchive = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;

async function readOfficialFile(document: OfficialDocument, signal: AbortSignal, fetcher: typeof fetch) {
  const response = await fetchOfficialDocument(document.url, AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)]), fetcher);
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_ARCHIVE_BYTES) {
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
      chunks.push(chunk.value);
      if (size > (isArchive(chunks[0]!) ? MAX_ARCHIVE_BYTES : MAX_FILE_BYTES)) return null;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return { bytes: Buffer.concat(chunks), contentType: (response.headers.get('content-type') ?? '').split(';')[0]!.toLowerCase().trim() };
}

const archivedJunk = /(?:^|\/)(?:__MACOSX\/|\.|~\$|thumbs\.db$|desktop\.ini$)/i;
const plainTypes: Readonly<Record<string, string>> = { txt: 'text/plain', csv: 'text/csv' };

/** Baixa e lê os arquivos oficiais, abrindo os pacotes ZIP. O que não puder ser lido continua na lista, pelo nome. */
export async function collectProposalSources(documents: OfficialDocument[], signal: AbortSignal, fetcher: typeof fetch) {
  const sources: ProposalSource[] = [];
  const parts: ProposalAiPart[] = [];
  const texts: NoticeText[] = [];
  const visualPages = new Map<number, number>();
  const hash = createHash('sha256').update(JSON.stringify(documents));
  let files = 0;
  let remainingText = MAX_TEXT;
  let remainingPages = MAX_PAGES;
  let remainingVisualPages = MAX_VISUAL_PAGES;
  let remainingVisualBytes = MAX_VISUAL_BYTES;
  let remainingExpanded = MAX_EXPANDED_BYTES;
  const readingSignal = AbortSignal.any([signal, AbortSignal.timeout(READING_MS)]);

  function addSource(name: string, downloadId: string | null, archive?: string): ProposalSource {
    const source: ProposalSource = {
      id: sources.length + 1, name: name.slice(0, 200), downloadId, ...(archive ? { archive: archive.slice(0, 200) } : {}),
      status: 'unavailable',
    };
    sources.push(source);
    return source;
  }

  async function readSource(source: ProposalSource, bytes: Buffer, contentType: string, publishedAt: string | null) {
    source.contentHash = createHash('sha256').update(bytes).digest('hex');
    hash.update(source.contentHash);
    const document = await readDocumentText(bytes, contentType, { pages: remainingPages, characters: remainingText }, readingSignal);
    if (!document?.count) return;
    const { pages, count, format } = document;
    const heading = `Fonte ${source.id}. ${source.name}. Publicação: ${publishedAt ?? 'não informada'}.`;
    const needsVision = format === 'pdf' && pages.some((page) => compact(page).length < 32);
    if (needsVision && count <= remainingVisualPages && bytes.length <= remainingVisualBytes) {
      remainingVisualPages -= count;
      remainingVisualBytes -= bytes.length;
      parts.push({ text: heading }, { filename: `fonte-${source.id}.pdf`, pdf: bytes });
      visualPages.set(source.id, count);
      texts.push({ id: source.id, pages });
      source.status = 'visual';
      return;
    }
    let partial = document.truncated || needsVision;
    const provided = pages.map((page) => {
      const included = page.slice(0, remainingText);
      remainingText -= included.length;
      partial ||= included.length !== page.length;
      return included;
    });
    remainingPages -= pages.length;
    if (!provided.some((page) => page.trim())) return;
    if (format !== 'pdf') source.unpaged = true;
    texts.push({ id: source.id, pages: provided });
    parts.push({ text: heading + '\n' + provided.map((page, index) =>
      page.trim() ? `Página ${index + 1}\n${page}` : '').filter(Boolean).join('\n\n') });
    source.status = partial ? 'partial' : 'text';
  }

  async function attempt(source: Pick<ProposalSource, 'id'>, read: () => Promise<void>) {
    try {
      await read();
    } catch (error) {
      signal.throwIfAborted();
      console.warn('Proposal official source could not be read:', { id: source.id, kind: error instanceof Error ? error.name : 'unknown' });
    }
  }

  async function readPackage(archive: NonNullable<Awaited<ReturnType<typeof openNoticePackage>>>, name: string,
    downloadId: string, publishedAt: string | null) {
    const entries = archive.names.filter((entry) => !archivedJunk.test(entry))
      .sort((left, right) => readingPriority(left) - readingPriority(right) || left.localeCompare(right, 'pt-BR', { numeric: true }));
    for (const entry of entries) {
      if (sources.length >= MAX_SOURCES) break;
      signal.throwIfAborted();
      const source = addSource(entry.split('/').at(-1)!, downloadId, name);
      if (files >= MAX_FILES || readingSignal.aborted) continue;
      files += 1;
      await attempt(source, async () => {
        const bytes = await archive.read(entry, Math.min(MAX_ARCHIVED_FILE_BYTES, remainingExpanded));
        if (!bytes) return;
        remainingExpanded -= bytes.length;
        await readSource(source, bytes, plainTypes[/\.(\w+)$/.exec(entry)?.[1]?.toLowerCase() ?? ''] ?? '', publishedAt);
      });
    }
  }

  const unique = [...new Map(documents.map((document) => [document.url, document])).values()];
  const labelOf = ({ title, typeName }: OfficialDocument) => [title, typeName].filter(Boolean).join(' ');
  unique.sort((left, right) => readingPriority(labelOf(left)) - readingPriority(labelOf(right)) || left.sequence - right.sequence);
  for (const document of unique) {
    if (sources.length >= MAX_SOURCES) break;
    signal.throwIfAborted();
    const name = document.title ?? document.typeName ?? 'Arquivo oficial ' + document.sequence;
    const downloadId = officialDocumentDownloadId(document.url);
    let opened = false;
    const position = sources.length;
    await attempt({ id: position + 1 }, async () => {
      if (!downloadId || files >= MAX_FILES || readingSignal.aborted) return;
      const file = await readOfficialFile(document, readingSignal, fetcher);
      if (!file) return;
      const archive = isArchive(file.bytes) ? await openNoticePackage(file.bytes) : null;
      opened = archive !== null && archive.names.length > 0;
      if (archive && opened) {
        await readPackage(archive, name, downloadId, document.publishedAt);
        return;
      }
      files += 1;
      await readSource(addSource(name, downloadId), file.bytes, file.contentType, document.publishedAt);
    });
    if (sources.length === position) addSource(name, downloadId);
  }
  const version = hash.update(JSON.stringify(sources)).digest('hex');
  const findExcerpt = createExcerptFinder(texts);

  /** Confere o trecho no texto. No arquivo só de imagem não há texto: vale a página que a IA indicou, sem confirmação. */
  function locate(evidence: Parameters<typeof findExcerpt>[0]) {
    const located = findExcerpt(evidence);
    if (located.verified) return located;
    const pages = visualPages.get(evidence.source) ?? texts.find(({ id }) => id === evidence.source)?.pages.length;
    return { ...located, page: Math.min(evidence.page, pages ?? 1) };
  }
  return { sources, parts, version, locate };
}

// Sem tipo nem sugestão, um nome no plural fala do conjunto ("Declarações diversas"), não de um documento a entregar.
const genericLabel = /^(?:declarações|documentos|documentação|certidões)(?:\s|$)/i;

// "Não será exigida garantia" não pede nada de ninguém.
const notRequired = /^não\s+(?:se\s+)?(?:há|haverá|consta|é|será|serão|exige|prevê)(?:\s|$)/i;

/** A IA nem sempre sugere o tipo a criar: o nome da exigência serve, e a pessoa confirma a aba ao adicionar. */
function suggestType(row: ProposalExtraction['requirements'][number]): SuggestedDocumentType {
  if (/^(?:declara|termo de|carta)/i.test(row.label)) return { name: row.label, page: 'declaracoes' };
  return { name: row.label, page: row.phase === 'Proposta' ? 'proposta' : 'habilitacao' };
}

/** Confere no texto do edital o que a IA listou e liga cada exigência ao tipo da conta. */
export function resolveProposalExtraction(
  output: ProposalExtraction, locate: Awaited<ReturnType<typeof collectProposalSources>>['locate'],
  catalog: readonly DocumentTypeDefinition[] = [],
) {
  const requirements = new Map<string, AnalyzedRequirement>();
  for (const row of output.requirements) {
    // Só vale o código de um tipo ativo da conta; sem ele, fica a sugestão de tipo a criar.
    const type = findDocumentType(catalog, row.type);
    const catalogType = type && !type.archived && type.page !== 'orcamento' ? type.id : null;
    if (!catalogType && !row.suggestedType && genericLabel.test(row.label)) continue;
    // Num item do corpo do edital, a IA às vezes repete em "anexo" o modelo a seguir: o item não está no anexo.
    const annex = /^\s*\d/.test(row.evidence.clause ?? '') && lettersOf(row.annex) === lettersOf(row.officialModel) ? null : row.annex;
    const key = [catalogType, row.label, row.evidence.clause, annex, row.officialModel, row.onlyFor].map(lettersOf).join('|');
    const evidence = locate(row.evidence);
    if (requirements.has(key) && (requirements.get(key)!.evidence.verified || !evidence.verified)) continue;
    // O mesmo limite nos dois campos: só vale para o documento sem validade impressa.
    const maxAgeDays = row.maxAgeDays === row.maxAgeDaysWithoutExpiry ? null : row.maxAgeDays;
    requirements.set(key, {
      ...row, annex, type: catalogType, suggestedType: catalogType ? null : row.suggestedType ?? suggestType(row), maxAgeDays, evidence,
    });
  }
  const notices = output.notices.filter((row) => row.mandatory || !notRequired.test(row.text))
    .map((row): AnalyzedNotice => ({ ...row, evidence: locate(row.evidence) }));
  return { requirements: [...requirements.values()], notices, complete: output.complete };
}
