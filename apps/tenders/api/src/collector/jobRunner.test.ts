import assert from 'node:assert/strict';
import test from 'node:test';
import { diaryExitCode } from './diaryArchiveCli';
import { childCommandHandler, childCommandHandlers, childExitError, DIARY_COLLECTION_SOURCES, diaryDownloadSources, jobCommands, jobCoverage } from './jobCommands';
import type { CollectionJobSlice } from '../db/schema';
import type { CollectionJobKind } from '../domains';
import type { CollectionJob } from './jobQueue';
import type { MunicipalWindow } from './municipalSources';
import { DIARY_PUBLICATION_SOURCE, DIARY_STATES, plannedCollectionJobs, weekStart, withoutOpenMunicipalRounds } from './jobPlanner';
import {
  admissionSlots,
  availableKinds,
  BatchResultMissingError,
  defaultRunnerLimits,
  DEFERRED_EXIT_CODE,
  DeferredJobError,
  DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES,
  diskBlockedSources,
  idleDecision,
  jobFailureCause,
  NativeCrashJobError,
  PermanentJobError,
  saturatedSources,
  SourceCooldowns,
  sourceCooldownMs,
  SourceUnavailableJobError,
} from './jobRunner';
import { SOURCE_UNAVAILABLE_EXIT_CODE } from './sourceErrors';
import { collectionJobKey, deferralOutcome, JobFailureCause } from './jobQueue';

const MB = 1024 ** 2;
const limits = defaultRunnerLimits(4);

test('admite tarefas até o limite de paralelismo e sem invadir a memória reservada', () => {
  assert.equal(admissionSlots(0, 8_000 * MB, limits), 4);
  assert.equal(admissionSlots(3, 8_000 * MB, limits), 1);
  assert.equal(admissionSlots(0, 1_700 * MB, limits), 2);
  assert.equal(admissionSlots(1, 900 * MB, limits), 0);
  assert.equal(admissionSlots(6, 8_000 * MB, limits), 0);
});

test('o código 75 do filho vira adiamento; os demais códigos, falha com a saída de erro', () => {
  const command = { script: 'diaryArchiveCli.ts', args: ['--apply', '--state', 'AC'] };
  const deferred = childExitError(command, DEFERRED_EXIT_CODE, 'coleta já em execução\n');
  assert.ok(deferred instanceof DeferredJobError);
  assert.match(deferred.message, /adiou trabalho.*coleta já em execução/s);
  const failed = childExitError(command, 1, `${'x'.repeat(3_000)}causa: [57014] canceling statement`);
  assert.ok(!(failed instanceof DeferredJobError));
  assert.match(failed.message, /saiu com código 1: x+causa: \[57014\] canceling statement$/);
  assert.ok(failed.message.length <= 2_000);
});

test('a queda nativa do comando vira falha com causa passageira; os outros códigos seguem como antes', () => {
  const command = { script: 'cli.ts', args: ['municipal-batch', '--windows', 'tce-rj:3300100:2026'] };
  const crash = childExitError(command, 3221226505, 'Fonte municipal retornou HTTP 422');
  assert.ok(crash instanceof NativeCrashJobError);
  assert.match(crash.message, /saiu com código 3221226505: Fonte municipal retornou HTTP 422/);
  assert.equal(jobFailureCause(crash), JobFailureCause.NativeCrash);
  assert.ok(!(childExitError(command, 1, '') instanceof NativeCrashJobError));
  assert.ok(childExitError(command, SOURCE_UNAVAILABLE_EXIT_CODE, '') instanceof SourceUnavailableJobError);
  assert.ok(childExitError(command, DEFERRED_EXIT_CODE, '') instanceof DeferredJobError);
  assert.equal(jobFailureCause(new BatchResultMissingError('O lote terminou sem resultado para esta tarefa.')), JobFailureCause.BatchResultMissing);
  assert.equal(jobFailureCause(new Error('x')), undefined);
  assert.equal(jobFailureCause(new PermanentJobError('x')), undefined);
});

test('o adiamento volta em 15 minutos e devolve a tentativa somada na reserva', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  assert.deepEqual(deferralOutcome({ attempts: 3 }, now), { state: 'AGUARDANDO', nextAttemptAt: new Date('2026-12-20T12:15:00Z'), attempts: 2 });
  assert.equal(deferralOutcome({ attempts: 0 }, now).attempts, 0);
  assert.deepEqual(deferralOutcome({ attempts: 1 }, now, 60 * 60_000).nextAttemptAt, new Date('2026-12-20T13:00:00Z'));
});

test('abaixo de 10 GB livres, só os downloads de diários ficam segurados; o arquivador segue', () => {
  const sources = diaryDownloadSources();
  assert.ok(sources.includes(DIARY_COLLECTION_SOURCES.sigpub) && sources.includes(DIARY_COLLECTION_SOURCES.domSc) && sources.includes('diario-famem'));
  assert.ok(!sources.includes(DIARY_COLLECTION_SOURCES.archive), 'o arquivador libera o disco');
  assert.equal(new Set(sources).size, sources.length);
  const guard = { minFreeBytes: DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES, sources };
  assert.equal(DIARY_DOWNLOAD_MIN_FREE_DISK_BYTES, 10 * 1024 ** 3);
  assert.deepEqual(diskBlockedSources(7 * 1024 ** 3, guard), sources);
  assert.deepEqual(diskBlockedSources(10 * 1024 ** 3, guard), []);
  assert.deepEqual(diskBlockedSources(null, guard), [], 'sem medição, sem freio');
});

test('o código 69 do filho é fonte fora do ar: adiamento que põe a fonte em espera', () => {
  const command = { script: 'cli.ts', args: ['municipal-history', '--window', 'tce-pe:2611507:2026', '--dataset', 'notices'] };
  const unavailable = childExitError(command, SOURCE_UNAVAILABLE_EXIT_CODE, 'TCE-PE retornou HTTP 503\n');
  assert.ok(unavailable instanceof SourceUnavailableJobError);
  assert.ok(unavailable instanceof DeferredJobError);
  assert.match(unavailable.message, /fonte fora do ar.*HTTP 503/s);
  assert.ok(!(childExitError(command, DEFERRED_EXIT_CODE, '') instanceof SourceUnavailableJobError));
});

test('a espera da fonte fora do ar dobra a cada queda seguida até 6 horas e zera quando ela volta', () => {
  const minutes = (ms: number) => ms / 60_000;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 50].map((streak) => minutes(sourceCooldownMs(streak))), [15, 30, 60, 120, 240, 360, 360, 360]);
  const cooldowns = new SourceCooldowns();
  assert.deepEqual(cooldowns.unavailable('tce-pe'), { streak: 1, delayMs: 15 * 60_000 });
  assert.deepEqual(cooldowns.unavailable('tce-pe'), { streak: 2, delayMs: 30 * 60_000 });
  assert.equal(cooldowns.unavailable('tce-rj').streak, 1);
  cooldowns.available('tce-pe');
  assert.equal(cooldowns.unavailable('tce-pe').streak, 1);
});

test('a publicação de diários sai com 1 na falha, 75 quando adiou trabalho e 0 no resto', () => {
  assert.equal(diaryExitCode({ failed: 1, waitingLock: true }), 1);
  assert.equal(diaryExitCode({ failed: 0, waitingLock: true }), DEFERRED_EXIT_CODE);
  assert.equal(diaryExitCode({ failed: 0, waitingResources: true }), DEFERRED_EXIT_CODE);
  assert.equal(diaryExitCode({ failed: 0, waitingLock: false, waitingResources: false }), 0);
  assert.equal(diaryExitCode(undefined), 0);
});

test('a rodada ociosa espera trabalho bloqueado ou prestes a vencer, até 60 minutos', () => {
  const idleSince = new Date('2026-12-20T18:00:00Z');
  const at = (minutes: number) => new Date(idleSince.getTime() + minutes * 60_000);
  // Sem trabalho à vista: encerra.
  assert.deepEqual(idleDecision({ runningElsewhere: 0, nextDueAt: null, idleSince, now: at(0) }), { action: 'exit' });
  assert.deepEqual(idleDecision({ runningElsewhere: 0, nextDueAt: at(45), idleSince, now: at(0) }), { action: 'exit' });
  // Tarefas de outro executor em execução (vivo ou à espera do supervisor): espera até o limite.
  assert.deepEqual(idleDecision({ runningElsewhere: 4, nextDueAt: null, idleSince, now: at(10) }),
    { action: 'wait', reason: 'blocked', until: at(60) });
  // Adiamento de 15 minutos: espera até ele vencer.
  assert.deepEqual(idleDecision({ runningElsewhere: 0, nextDueAt: at(15), idleSince, now: at(0) }),
    { action: 'wait', reason: 'upcoming', until: at(15) });
  // Passado o limite, encerra mesmo com trabalho à vista.
  assert.deepEqual(idleDecision({ runningElsewhere: 4, nextDueAt: at(61), idleSince, now: at(60) }), { action: 'exit' });
  assert.deepEqual(idleDecision({ runningElsewhere: 0, nextDueAt: at(70), idleSince, now: at(50) }),
    { action: 'wait', reason: 'upcoming', until: at(60) });
});

test('com nada rodando, admite uma tarefa mesmo com pouca memória livre', () => {
  assert.equal(admissionSlots(0, 900 * MB, limits), 1);
  assert.equal(admissionSlots(0, 0, limits), 1);
  assert.equal(admissionSlots(0, 900 * MB, { ...limits, maxParallel: 0 }), 0);
});

test('o portal no limite fica de fora; o SIGPub aceita um por vez e os demais dois', () => {
  assert.deepEqual(saturatedSources([
    { source: 'diario-sigpub', kind: 'DIARIO_COLETA', running: 1 },
    { source: 'diario-ioes', kind: 'DIARIO_COLETA', running: 1 },
    { source: 'diario-famem', kind: 'DIARIO_COLETA', running: 2 },
  ], limits), ['diario-famem', 'diario-sigpub']);
});

test('tipos que dividem a trava do banco não rodam juntos', () => {
  const registered = ['PNCP_DIARIA', 'PNCP_CONTRATOS', 'FONTE_MUNICIPAL', 'DIARIO_PUBLICACAO', 'DIARIO_COLETA'] as const;
  assert.deepEqual(availableKinds(registered, [], limits), [...registered]);
  assert.deepEqual(
    availableKinds(registered, [{ source: 'pncp', kind: 'PNCP_DIARIA', running: 1 }], limits),
    ['PNCP_CONTRATOS', 'DIARIO_PUBLICACAO', 'DIARIO_COLETA'],
  );
  assert.deepEqual(
    availableKinds(registered, [{ source: DIARY_PUBLICATION_SOURCE, kind: 'DIARIO_PUBLICACAO', running: 1 }], limits),
    ['PNCP_DIARIA', 'FONTE_MUNICIPAL', 'DIARIO_COLETA'],
  );
});

test('os contratos do PNCP não rodam junto dos TCEs nem da publicação de diários; só um TCE por vez', () => {
  const registered = ['PNCP_DIARIA', 'PNCP_CONTRATOS', 'FONTE_MUNICIPAL', 'DIARIO_PUBLICACAO', 'DIARIO_COLETA'] as const;
  assert.deepEqual(
    availableKinds(registered, [{ source: 'pncp', kind: 'PNCP_CONTRATOS', running: 1 }], limits),
    ['PNCP_DIARIA', 'DIARIO_COLETA'],
  );
  assert.deepEqual(
    availableKinds(registered, [{ source: 'tce-pe', kind: 'FONTE_MUNICIPAL', running: 1 }], limits),
    ['DIARIO_PUBLICACAO', 'DIARIO_COLETA'],
  );
  // Um TCE em execução segura os outros, de qualquer fonte.
  assert.deepEqual(availableKinds(['FONTE_MUNICIPAL', 'DIARIO_COLETA'], [{ source: 'tce-ce', kind: 'FONTE_MUNICIPAL', running: 1 }], limits),
    ['DIARIO_COLETA']);
  // As duas partes do PNCP dividem a fonte: uma por vez, sem dobrar a carga sobre a API.
  assert.deepEqual(saturatedSources([{ source: 'pncp', kind: 'PNCP_DIARIA', running: 1 }], limits), ['pncp']);
});

const job = (values: Pick<CollectionJob, 'kind' | 'source' | 'slice'>) => values;

test('cada tipo de tarefa vira os comandos do coletor que já existem', () => {
  assert.deepEqual(jobCommands(job({ kind: 'PNCP_DIARIA', source: 'pncp', slice: { day: '2026-12-20' } })),
    [{ script: 'dailyRoutineCli.ts', args: ['--parte', 'editais'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'PNCP_CONTRATOS', source: 'pncp', slice: { day: '2026-12-20' } })),
    [{ script: 'dailyRoutineCli.ts', args: ['--parte', 'contratos'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'DIARIO_PUBLICACAO', source: DIARY_PUBLICATION_SOURCE, slice: { state: 'SC', day: '2026-12-20' } })),
    [{ script: 'diaryArchiveCli.ts', args: ['--apply', '--max-files', '20', '--state', 'SC'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'FONTE_MUNICIPAL', source: 'tce-pe', slice: { municipality: '2611606', year: 2024 } })), [
    { script: 'cli.ts', args: ['municipal-history', '--window', 'tce-pe:2611606:2024', '--dataset', 'notices', '--lock-wait-minutes', '10'] },
    { script: 'cli.ts', args: ['municipal-history', '--window', 'tce-pe:2611606:2024', '--dataset', 'contracts', '--lock-wait-minutes', '10'] },
  ]);
  assert.deepEqual(jobCommands(job({ kind: 'FONTE_MUNICIPAL', source: 'tce-rs', slice: { municipality: '4314902', year: 2024, agency: '123' } }))[0]?.args,
    ['municipal-history', '--window', 'tce-rs:4314902:2024:123', '--dataset', 'notices', '--lock-wait-minutes', '10']);
});

test('recorte inválido é falha definitiva, sem novas tentativas', () => {
  assert.throws(() => jobCommands(job({ kind: 'FONTE_MUNICIPAL', source: 'tce-xx', slice: { municipality: '1', year: 2024 } })), PermanentJobError);
  assert.throws(() => jobCommands(job({ kind: 'DIARIO_PUBLICACAO', source: DIARY_PUBLICATION_SOURCE, slice: { state: 'XX' } })), PermanentJobError);
  assert.throws(() => jobCommands(job({ kind: 'PNCP_DIARIA', source: 'outra', slice: {} })), PermanentJobError);
  assert.throws(() => jobCommands(job({ kind: 'PNCP_CONTRATOS', source: 'outra', slice: {} })), PermanentJobError);
});

test('o histórico municipal concluído marca o município em dia até o fim do ano (ou hoje, no ano corrente)', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  assert.deepEqual(jobCoverage(job({ kind: 'FONTE_MUNICIPAL', source: 'tce-pe', slice: { municipality: '2611606', year: 2024 } }), now),
    [{ source: 'tce-pe', municipalityCodes: ['2611606'], status: 'EM_DIA', collectedThrough: '2024-12-31' }]);
  assert.equal(jobCoverage(job({ kind: 'FONTE_MUNICIPAL', source: 'tce-pe', slice: { municipality: '2611606', year: 2026 } }), now)[0]?.collectedThrough,
    '2026-12-20');
  assert.deepEqual(jobCoverage(job({ kind: 'PNCP_DIARIA', source: 'pncp', slice: {} }), now), []);
});

test('o tratador roda os comandos em ordem e para no primeiro que falha', async () => {
  const calls: string[] = [];
  const handler = childCommandHandler({}, async (command) => {
    calls.push(command.args[command.args.indexOf('--dataset') + 1] ?? '');
    if (command.args.includes('contracts')) throw new Error('saiu com código 1');
  });
  const context = { signal: new AbortController().signal, heartbeat: async () => true };
  const failing = { kind: 'FONTE_MUNICIPAL', source: 'tce-pe', slice: { municipality: '2611606', year: 2024 } } as CollectionJob;
  await assert.rejects(handler(failing, context), /código 1/);
  assert.deepEqual(calls, ['notices', 'contracts']);
});

test('o plano do dia tem PNCP, a publicação de cada UF com diários e o histórico dos TCEs sem chaves repetidas', () => {
  const now = new Date('2026-12-20T15:00:00Z');
  const jobs = plannedCollectionJobs(now);
  const keys = jobs.map((item) => collectionJobKey(item.kind, item.source, item.slice));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(jobs[0]?.kind, 'PNCP_DIARIA');
  assert.deepEqual(jobs[0]?.slice, { day: '2026-12-20' });
  assert.deepEqual(jobs[1], { kind: 'PNCP_CONTRATOS', source: 'pncp', slice: { day: '2026-12-20' }, priority: 10 });
  assert.ok(jobs.slice(2).every((item) => item.priority > 10), 'editais e contratos do PNCP saem antes do resto');
  assert.equal(jobs.filter((item) => item.kind === 'DIARIO_PUBLICACAO' && item.source === DIARY_PUBLICATION_SOURCE).length, DIARY_STATES.length);
  const recife2026 = jobs.find((item) => item.source === 'tce-pe' && item.slice?.municipality === '2611606' && item.slice.year === 2026);
  assert.deepEqual(recife2026?.slice, { state: 'PE', municipality: '2611606', year: 2026, day: '2026-12-14' });
  const recife2021 = jobs.find((item) => item.source === 'tce-pe' && item.slice?.municipality === '2611606' && item.slice.year === 2021);
  assert.equal(recife2021?.slice?.day, undefined);
  assert.ok(jobs.every((item) => item.source !== 'tce-rs'), 'o TCE-RS precisa do órgão e não entra sem ele');
  assert.deepEqual(plannedCollectionJobs(now).map((item) => item.priority), jobs.map((item) => item.priority));
});

test('a rodada semanal espera a anterior da mesma janela; anos fechados, outros órgãos e outros tipos seguem', () => {
  const now = new Date('2026-12-23T15:00:00Z');
  const planned = plannedCollectionJobs(now, undefined, [
    { source: 'tce-rn', municipality: { code: '2414407', state: 'RN' }, year: 2026, agencyCode: '492' },
    { source: 'tce-rn', municipality: { code: '2414407', state: 'RN' }, year: 2026, agencyCode: '493' },
  ] as unknown as MunicipalWindow[]);
  const open = (source: string, slice: CollectionJobSlice, kind: CollectionJobKind = 'FONTE_MUNICIPAL') =>
    ({ key: collectionJobKey(kind, source, slice), kind, source, slice });
  const recifeCurrent = { state: 'PE', municipality: '2611606', year: 2026, day: '2026-12-21' };
  const { jobs, skippedOpenRounds } = withoutOpenMunicipalRounds(planned, [
    open('tce-pe', { ...recifeCurrent, day: '2026-12-14' }),
    open('tce-rn', { state: 'RN', municipality: '2414407', year: 2026, agency: '492', day: '2026-12-14' }),
    open('tce-pe', { state: 'PE', municipality: '2611507', year: 2026, day: '2026-12-21' }),
    open('tce-pe', { state: 'PE', municipality: '2600054', year: 2025 }),
    open('tce-pe', { state: 'PE', municipality: '2600104' }),
    open('diario-sigpub', { state: 'PE', year: 2026, day: '2026-12-14' }, 'DIARIO_COLETA'),
  ]);
  const keys = new Set(jobs.map((item) => collectionJobKey(item.kind, item.source, item.slice)));
  const has = (source: string, slice: CollectionJobSlice) => keys.has(collectionJobKey('FONTE_MUNICIPAL', source, slice));
  assert.equal(skippedOpenRounds, 2);
  assert.equal(jobs.length, planned.length - 2);
  assert.ok(!has('tce-pe', recifeCurrent), 'Recife 2026 espera a rodada de 14/12');
  assert.ok(!has('tce-rn', { state: 'RN', municipality: '2414407', year: 2026, agency: '492', day: '2026-12-21' }));
  assert.ok(has('tce-rn', { state: 'RN', municipality: '2414407', year: 2026, agency: '493', day: '2026-12-21' }), 'outro órgão segue');
  assert.ok(has('tce-pe', { state: 'PE', municipality: '2611507', year: 2026, day: '2026-12-21' }), 'a própria rodada já na fila segue no plano');
  assert.ok(has('tce-pe', { state: 'PE', municipality: '2600054', year: 2026, day: '2026-12-21' }), 'outro ano aberto não bloqueia');
  assert.ok(has('tce-pe', { state: 'PE', municipality: '2611606', year: 2021 }), 'ano fechado segue');
  assert.ok(jobs.some((item) => item.kind === 'DIARIO_COLETA' && item.source === 'diario-sigpub' && item.slice?.state === 'PE' && item.slice.year === 2026));
  assert.deepEqual(withoutOpenMunicipalRounds(planned, []), { jobs: planned, skippedOpenRounds: 0 });
});

test('a semana começa na segunda-feira', () => {
  assert.equal(weekStart('2026-12-20'), '2026-12-14');
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
});

test('a coleta de diários vira o coletor certo para a UF e o ano, e o arquivamento no R2', () => {
  assert.deepEqual(jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-sigpub', slice: { state: 'PR', year: 2024 } })),
    [{ program: 'diary-node', script: 'coletar-sigpub.cjs', args: ['2024', 'PR'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-famem', slice: { state: 'MA', year: 2025 } })),
    [{ program: 'diary-node', script: 'coletar-diarios-regionais.cjs', args: ['2025', 'ano', 'MA'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-dom-sc', slice: { state: 'SC', year: 2023 } })),
    [{ program: 'diary-powershell', script: 'coletar-dom-sc.ps1', args: ['-Year', '2023'] }]);
  assert.deepEqual(jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-arquivo-r2', slice: { day: '2026-12-20' } })),
    [{ program: 'diary-node', script: 'arquivar-diarios-r2.cjs',
      args: ['--apply', '--delete-local', '--smallest', '--workers', '3', '--max-minutes', '50'] }]);
  assert.throws(() => jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-sigpub', slice: { state: 'SP', year: 2024 } })), PermanentJobError);
  assert.throws(() => jobCommands(job({ kind: 'DIARIO_COLETA', source: 'diario-famem', slice: { state: 'MS', year: 2024 } })), PermanentJobError);
});

function fakeLog() {
  const lines: string[] = [];
  let closed = false;
  return { lines, isClosed: () => closed, log: { path: 'C:\\coletor\\logs\\tarefas\\x.log', write: (text: string) => { lines.push(text); }, close: () => { closed = true; } } };
}

test('com a pasta de logs, o tratador grava a saída num arquivo e põe o caminho nos detalhes e no erro', async () => {
  const fake = fakeLog();
  const opened: string[] = [];
  const beats: Array<Record<string, unknown> | undefined> = [];
  const context = { signal: new AbortController().signal, heartbeat: async (details?: Record<string, unknown>) => { beats.push(details); return true; } };
  const handler = childCommandHandler({ TENDERS_COLLECTOR_JOB_LOG_DIR: 'C:\\coletor\\logs\\tarefas' }, async (_command, options) => {
    options.log?.write('saida do filho');
  }, (directory, fileName) => { opened.push(`${directory}|${fileName}`); return fake.log; });
  const pncp = { id: 9228, kind: 'PNCP_CONTRATOS', source: 'pncp', slice: { day: '2026-12-20' }, attempts: 2 } as CollectionJob;
  const result = await handler(pncp, context);
  assert.match(opened[0] ?? '', /^C:\\coletor\\logs\\tarefas\|\d{8}-\d{6}-9228-PNCP_CONTRATOS-t2\.log$/);
  assert.deepEqual(fake.lines, ['saida do filho']);
  assert.equal(result.details?.['log'], fake.log.path);
  assert.deepEqual(beats[0], { log: fake.log.path });
  assert.ok(fake.isClosed());

  const failing = fakeLog();
  const broken = childCommandHandler({ TENDERS_COLLECTOR_JOB_LOG_DIR: 'C:\\logs' }, async () => {
    throw new DeferredJobError('trava ocupada');
  }, () => failing.log);
  await assert.rejects(broken(pncp, context), (error: unknown) =>
    error instanceof DeferredJobError && error.message === `log: ${failing.log.path} | trava ocupada`);
  assert.ok(failing.isClosed());
});

test('sem a pasta de logs, ou sem conseguir abrir o arquivo, a tarefa roda igual', async () => {
  const context = { signal: new AbortController().signal, heartbeat: async () => true };
  const pncp = { id: 1, kind: 'PNCP_DIARIA', source: 'pncp', slice: {}, attempts: 1 } as CollectionJob;
  let logged: unknown = 'nao chamado';
  const withoutDir = childCommandHandler({}, async (_command, options) => { logged = options.log; }, () => assert.fail('não deveria abrir log'));
  assert.equal((await withoutDir(pncp, context)).details?.['log'], undefined);
  assert.equal(logged, undefined);
  const unopenable = childCommandHandler({ TENDERS_COLLECTOR_JOB_LOG_DIR: 'Z:\\sem-disco' }, async (_command, options) => { logged = options.log; }, () => null);
  assert.equal((await unopenable(pncp, context)).details?.['log'], undefined);
  assert.equal(logged, undefined);
});

test('a coleta de diários só é atendida com a pasta de trabalho configurada', () => {
  assert.equal(childCommandHandlers({}).DIARIO_COLETA, undefined);
  assert.ok(childCommandHandlers({ DIARY_WORK_DIR: 'C:\\coleta' }).DIARIO_COLETA);
});

test('o plano coleta cada diário desde 2021: o ano corrente todo dia, os fechados uma vez', () => {
  const jobs = plannedCollectionJobs(new Date('2026-12-20T15:00:00Z')).filter((item) => item.kind === 'DIARIO_COLETA');
  const sigpubPr = jobs.filter((item) => item.source === 'diario-sigpub' && item.slice?.state === 'PR');
  assert.deepEqual(sigpubPr.map((item) => [item.slice?.year, item.slice?.day]),
    [[2021, undefined], [2022, undefined], [2023, undefined], [2024, undefined], [2025, undefined], [2026, '2026-12-20']]);
  assert.equal(jobs.filter((item) => item.source === 'diario-arquivo-r2').length, 1);
  assert.ok(jobs.every((item) => item.source === 'diario-arquivo-r2' || jobCommands({ kind: item.kind, source: item.source, slice: item.slice ?? {} }).length === 1));
});
