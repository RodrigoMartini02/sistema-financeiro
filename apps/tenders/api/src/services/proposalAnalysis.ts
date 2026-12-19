import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { tenderNotices as notices, tenderProposalAnalyses as analyses, tenderTrackings as trackings } from '../db/schema';
import type { TendersApiDeps } from '../routes/deps';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { getNoticeFiles, getNoticeItems } from './pncpDetails';
import { getProposalAiKey } from './proposalAiSettings';
import { extractProposal, type ProposalExtraction, type ProposalAiPart } from './proposalAiProvider';
import { listDocumentTypes } from './documentTypes';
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
  return row.result ? { provider, status: 'ready', updatedAt, result: row.result, outdated: row.version !== version }
    : { provider, status: 'idle' };
}

// Limita cada requisição e repete a identificação de fonte e página nos cortes.
export function sourceBatches(parts:ProposalAiPart[],limit=140000){
 const batches:ProposalAiPart[][]=[];
 let batch:ProposalAiPart[]=[],used=0;
 for(const part of parts){
  if(!('text' in part)){batch.push(part);continue}
  const [heading,...pages]=part.text.split(/\n(?=Página \d+\n)/);
  if(!pages.length){batch.push(part);continue}
  for(const page of pages){
   const split=page.indexOf('\n');
   const prefix=heading+'\n'+page.slice(0,split+1);
   const body=page.slice(split+1);
   const chunk=Math.max(1,limit-prefix.length);
   for(let i=0;i<body.length;i+=chunk){
    const text=prefix+body.slice(i,i+chunk);
    if(batch.length&&used+text.length>limit){batches.push(batch);batch=[];used=0}
    batch.push({text});used+=text.length;
   }
  }
 }
 if(batch.length)batches.push(batch);
 return batches;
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
    const sourceVersion = createHash('sha256').update(JSON.stringify([3,version, official.version, structured, typeVersion,
      files.status === 'fulfilled' && !files.value.hasMore && !files.value.stale,
      items.status === 'fulfilled' && !items.value.hasMore && !items.value.stale,
    ])).digest('hex');
    const priorVersion = previous.sourceVersion?.trim();
    let result = previous.result;
    if (!result || sourceVersion !== priorVersion) {
      stages.set(executionId,'extract');
      const output:ProposalExtraction={items:[],requirements:[],complete:official.parts.length>0};
      for(const parts of sourceBatches(official.parts)){
        const part=await extractProposal(provider,apiKey,parts,signal,deps.proposalProviderFetch,undefined,catalog);
        output.items.push(...part.items);
        output.requirements.push(...part.requirements);
        output.complete &&= part.complete;
      }
      stages.set(executionId,'compare');
      const resolved = resolveProposalExtraction(output, structured, official.checkEvidence, catalog);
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
      .finally(() => { stages.delete(executionId);activeAnalyses -= 1; });
  } finally {
    if (!started) activeAnalyses -= 1;
  }
}
