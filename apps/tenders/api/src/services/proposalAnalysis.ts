import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { preparations, tenderNotices as notices, tenderProposalAnalyses as analyses, tenderTrackings as trackings } from '../db/schema';
import type { TendersApiDeps } from '../routes/deps';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { getNoticeFiles, getNoticeItems } from './pncpDetails';
import { getProposalAiKey } from './proposalAiSettings';
import { extractProposal } from './proposalAiProvider';
import { listDocumentTypes } from './documentTypes';
import { stillRequired } from './preparationMerge';
import { collectProposalSources, resolveProposalExtraction } from './proposalAnalysisSources';
import type { ProposalAnalysis, ProposalAnalysisResult, ProposalProvider } from './proposalAnalysisTypes';

// Um edital grande leva mais de dois minutos na IA. A concessão no banco passa um pouco do limite da execução.
const EXECUTION_MS = 300_000;
const LEASE_SECONDS = 345;
let activeAnalyses = 0;

function participation(accountId: number) {
  return and(eq(trackings.accountId, accountId), eq(trackings.status, 'PARTICIPAR'));
}

export async function listProposalNotices(db: TendersDb, accountId: number) {
  const rows = await db.select({
    id: notices.id, number: sql<string | null>`coalesce(${notices.purchaseNumber}, ${notices.processNumber})`,
    agency: notices.agencyName, deadline: notices.proposalClosesAt,
  }).from(trackings).innerJoin(notices, eq(trackings.noticeId, notices.id))
    .where(participation(accountId)).orderBy(sql`${notices.proposalClosesAt} desc nulls last`, asc(notices.id));
  return rows.map((row) => ({ ...row, deadline: toBrasiliaIso(row.deadline) }));
}

async function noticeVersion(db: TendersDb, accountId: number, noticeId: number) {
  const [notice] = await db.select({ hash: notices.payloadHash, deadline: notices.proposalClosesAt }).from(trackings)
    .innerJoin(notices, eq(trackings.noticeId, notices.id))
    .where(and(participation(accountId), eq(trackings.noticeId, noticeId))).limit(1);
  if (!notice) throw new RequestInputError('Marque o edital em Vou participar para analisar os anexos.', 404);
  return [notice.hash, notice.deadline].join('|');
}

function analysisFilter(accountId: number, noticeId: number, provider: ProposalProvider) {
  return and(eq(analyses.accountId, accountId), eq(analyses.noticeId, noticeId), eq(analyses.provider, provider));
}

// Só há estágios locais para as execuções desta instância. A concessão no banco
// continua sendo a autoridade para o estado, inclusive após uma reinicialização.
const stages=new Map<string,NonNullable<ProposalAnalysis['stage']>>();
export async function getProposalAnalysis(db: TendersDb, accountId: number, noticeId: number, provider: ProposalProvider): Promise<ProposalAnalysis> {
  const version = await noticeVersion(db, accountId, noticeId);
  const [row] = await db.select({
    running: sql<boolean>`${analyses.expiresAt} > now()`,
    executionId: analyses.executionId, version: analyses.noticeVersion,
    result: analyses.result, error: analyses.error, updatedAt: analyses.updatedAt,
  }).from(analyses).where(analysisFilter(accountId, noticeId, provider));
  if (!row) return { provider, status: 'idle' };
  const updatedAt = toBrasiliaIso(row.updatedAt) ?? undefined;
  if (row.running) return { provider, status: 'running', updatedAt,stage:row.executionId?stages.get(row.executionId):undefined };
  if (row.executionId || row.error) return {
    provider, status: 'error', updatedAt, error: row.error ?? 'A análise foi interrompida. Inicie outra tentativa.',
  };
  return row.result ? { provider, status: 'ready', updatedAt, result: proposalView(row.result), outdated: row.version !== version }
    : { provider, status: 'idle' };
}

/**
 * O que a aba Proposta recebe: só o que é arquivo e vem antes da contratação. O que não vale para todos vai na condição,
 * para a aba pedir conferência em vez de cobrar o documento.
 */
export function proposalView(result: ProposalAnalysisResult): ProposalAnalysisResult {
  return { ...result, requirements: result.requirements
    .filter(({ channel, phase }) => channel !== 'portal' && phase !== 'Contratação')
    .map((row) => ({ ...row, condition: [row.onlyFor && 'Só para: ' + row.onlyFor,
      row.alternative && 'Aceita também: ' + row.alternative, row.condition].filter(Boolean).join(' · ') || null })) };
}

/** A lista de Documentos deste edital, como está na última revisão. */
async function savedPreparation(db: TendersDb, accountId: number, noticeId: number) {
  const [saved] = await db.select({ state: preparations.state }).from(preparations)
    .where(and(eq(preparations.accountId, accountId), eq(preparations.noticeId, noticeId)))
    .orderBy(desc(preparations.revision)).limit(1);
  return saved?.state;
}

async function runProposalAnalysis(
  deps: TendersApiDeps, accountId: number, noticeId: number, provider: ProposalProvider, apiKey: string,
  executionId: string, version: string, previous: { result: ProposalAnalysisResult | null; sourceVersion: string | null },
) {
  const filter = and(analysisFilter(accountId, noticeId, provider), eq(analyses.executionId, executionId));
  const finished = { expiresAt: null, executionId: null, updatedAt: sql`now()` };
  try {
    const signal = AbortSignal.timeout(EXECUTION_MS);
    stages.set(executionId,'fetch');
    const refresh = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
    const [files, items] = await Promise.allSettled([
      getNoticeFiles(deps.db, deps.pncpDetails, noticeId, refresh),
      getNoticeItems(deps.db, deps.pncpDetails, noticeId, refresh),
    ]);
    const structured = items.status === 'fulfilled' ? items.value.records.filter(({ number }) => number > 0)
      .map(({ number, description, unit, quantity }) => ({ number, description, unit, quantity })) : [];
    stages.set(executionId,'read');
    const official = await collectProposalSources(files.status === 'fulfilled' ? files.value.records : [], signal, deps.proposalOfficialFetch ?? fetch);
    // Os tipos da conta entram na versão: com um tipo novo, a próxima análise casa de novo as exigências.
    const catalog = await listDocumentTypes(deps.db, accountId);
    const typeVersion = catalog.filter((type) => !type.archived).map(({ id, name, page }) => [id, name, page]);
    // O primeiro número é a versão da leitura: ao mudar o pedido à IA, ele sobe para a próxima análise ler de novo.
    const sourceVersion = createHash('sha256').update(JSON.stringify([4, version, official.version, structured, typeVersion,
      files.status === 'fulfilled' && !files.value.hasMore && !files.value.stale,
      items.status === 'fulfilled' && !items.value.hasMore && !items.value.stale,
    ])).digest('hex');
    const priorVersion = previous.sourceVersion?.trim();
    let result = previous.result;
    if (!result || sourceVersion !== priorVersion) {
      stages.set(executionId,'extract');
      if (!official.parts.length) {
        throw new RequestInputError('Nenhum arquivo do edital pôde ser lido. Abra os arquivos oficiais e inclua as exigências manualmente.', 422);
      }
      const output = await extractProposal(provider, apiKey, official.parts, catalog, signal, deps.proposalProviderFetch);
      stages.set(executionId,'compare');
      const resolved = resolveProposalExtraction(output, official.locate, catalog);
      const { sources } = official;
      const listed = await savedPreparation(deps.db, accountId, noticeId);
      const kept = listed ? stillRequired(listed, { ...resolved, sources }, official.locate, catalog) : [];
      result = {
        // Os itens vêm só do portal: todo edital da coleta tem a lista oficial.
        ...resolved, requirements: [...resolved.requirements, ...kept], items: structured, sources, sourcesChanged: Boolean(priorVersion),
        complete: resolved.complete && files.status === 'fulfilled' && !files.value.hasMore && !files.value.stale
          && sources.every(({ status }) => status === 'text' || status === 'visual'),
      };
    }
    await deps.db.update(analyses).set({ ...finished, noticeVersion: version, sourceVersion, result, error: null }).where(filter);
  } catch (error) {
    const message = error instanceof RequestInputError ? error.message : 'Não foi possível concluir a análise do edital.';
    await deps.db.update(analyses).set({ ...finished, error: message.slice(0, 240) }).where(filter);
  }
}

export async function startProposalAnalysis(deps: TendersApiDeps, accountId: number, noticeId: number, provider: ProposalProvider) {
  const version = await noticeVersion(deps.db, accountId, noticeId);
  const apiKey = await getProposalAiKey(deps.db, accountId, provider);
  if (activeAnalyses >= 3) throw new RequestInputError('O serviço está analisando outros editais. Tente novamente em instantes.', 429);
  activeAnalyses += 1;
  let started = false;
  try {
    const executionId = randomUUID();
    const lease = {
      executionId, expiresAt: sql`now() + make_interval(secs => ${LEASE_SECONDS})`, updatedAt: sql`now()`, error: null,
    };
    const [claimed] = await deps.db.insert(analyses).values({ accountId, noticeId, provider, ...lease })
      .onConflictDoUpdate({
        target: [analyses.accountId, analyses.noticeId, analyses.provider],
        set: lease,
        setWhere: and(analysisFilter(accountId, noticeId, provider), or(isNull(analyses.expiresAt), lte(analyses.expiresAt, sql`now()`))),
      }).returning({ result: analyses.result, sourceVersion: analyses.sourceVersion });
    if (!claimed) return;
    started = true;
    void runProposalAnalysis(deps, accountId, noticeId, provider, apiKey, executionId, version, claimed)
      .catch(() => console.error('Could not store proposal analysis status', { accountId, noticeId, provider }))
      .finally(() => { stages.delete(executionId);activeAnalyses -= 1; });
  } finally {
    if (!started) activeAnalyses -= 1;
  }
}
