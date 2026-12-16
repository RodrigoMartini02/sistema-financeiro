import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { tenderNotices as notices, tenderProposalAnalyses as analyses, tenderTrackings as trackings } from '../db/schema';
import type { TendersApiDeps } from '../routes/deps';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { getNoticeFiles, getNoticeItems } from './pncpDetails';
import { getProposalAiKey } from './proposalAiSettings';
import { extractProposal } from './proposalAiProvider';
import { collectProposalSources, resolveProposalExtraction } from './proposalAnalysisSources';
import type { ProposalAnalysis, ProposalAnalysisResult, ProposalProvider } from './proposalAnalysisTypes';

const EXECUTION_MS = 105_000;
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

export async function getProposalAnalysis(db: TendersDb, accountId: number, noticeId: number, provider: ProposalProvider): Promise<ProposalAnalysis> {
  const version = await noticeVersion(db, accountId, noticeId);
  const [row] = await db.select({
    running: sql<boolean>`${analyses.expiresAt} > now()`,
    executionId: analyses.executionId, version: analyses.noticeVersion,
    result: analyses.result, error: analyses.error, updatedAt: analyses.updatedAt,
  }).from(analyses).where(analysisFilter(accountId, noticeId, provider));
  if (!row) return { provider, status: 'idle' };
  const updatedAt = toBrasiliaIso(row.updatedAt) ?? undefined;
  if (row.running) return { provider, status: 'running', updatedAt };
  if (row.executionId || row.error) return {
    provider, status: 'error', updatedAt, error: row.error ?? 'A análise foi interrompida. Inicie outra tentativa.',
  };
  return row.result ? { provider, status: 'ready', updatedAt, result: row.result, outdated: row.version !== version }
    : { provider, status: 'idle' };
}

async function runProposalAnalysis(
  deps: TendersApiDeps, accountId: number, noticeId: number, provider: ProposalProvider, apiKey: string,
  executionId: string, version: string, previous: { result: ProposalAnalysisResult | null; sourceVersion: string | null },
) {
  const filter = and(analysisFilter(accountId, noticeId, provider), eq(analyses.executionId, executionId));
  const finished = { expiresAt: null, executionId: null, updatedAt: sql`now()` };
  try {
    const signal = AbortSignal.timeout(EXECUTION_MS);
    const refresh = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
    const [files, items] = await Promise.allSettled([
      getNoticeFiles(deps.db, deps.pncpDetails, noticeId, refresh),
      getNoticeItems(deps.db, deps.pncpDetails, noticeId, refresh),
    ]);
    const structured = items.status === 'fulfilled' ? items.value.records.filter(({ number }) => number > 0)
      .map(({ number, description, unit, quantity }) => ({ number, description, unit, quantity })) : [];
    const official = await collectProposalSources(files.status === 'fulfilled' ? files.value.records : [], signal, deps.proposalOfficialFetch ?? fetch);
    const sourceVersion = createHash('sha256').update(JSON.stringify([version, official.version, structured,
      files.status === 'fulfilled' && !files.value.hasMore && !files.value.stale,
      items.status === 'fulfilled' && !items.value.hasMore && !items.value.stale,
    ])).digest('hex');
    const priorVersion = previous.sourceVersion?.trim();
    let result = previous.result;
    if (!result || sourceVersion !== priorVersion) {
      const output = official.parts.length
        ? await extractProposal(provider, apiKey, official.parts, signal, deps.proposalProviderFetch)
        : { items: [], requirements: [], complete: false };
      const resolved = resolveProposalExtraction(output, structured, official.checkEvidence);
      result = {
        ...resolved, sources: official.sources, sourcesChanged: Boolean(priorVersion),
        complete: resolved.complete && files.status === 'fulfilled' && !files.value.hasMore && !files.value.stale
          && official.sources.every(({ status }) => status === 'text' || status === 'visual'),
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
      executionId, expiresAt: sql`now() + interval '150 seconds'`, updatedAt: sql`now()`, error: null,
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
      .finally(() => { activeAnalyses -= 1; });
  } finally {
    if (!started) activeAnalyses -= 1;
  }
}
