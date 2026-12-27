import assert from 'node:assert/strict';
import test from 'node:test';
import { municipalBatchHandler, municipalJobWindow } from './jobCommands';
import type { CollectionJob } from './jobQueue';
import { DeferredJobError, PermanentJobError, SourceUnavailableJobError } from './jobRunner';
import { retryUntilAvailable } from './lockWait';
import { assertMunicipalBatch, classifyMunicipalOutcome } from './municipalBatch';
import { MUNICIPAL_BATCH_LINE, MUNICIPAL_BATCH_MAX_WINDOWS, MunicipalBatchResult, parseMunicipalBatchLine } from './municipalBatchProtocol';
import type { MunicipalWindow } from './municipalSources';
import { COLLECTOR_LOCK_BUSY, type RunOutcome } from './runs';
import { SOURCE_OUTAGE_DETAIL } from './sourceErrors';

const line = (fields: Record<string, unknown>) => JSON.stringify({ level: 'info', time: 't', msg: MUNICIPAL_BATCH_LINE, runIds: [], ...fields });

test('lê só as linhas de município do lote', () => {
  assert.deepEqual(parseMunicipalBatchLine(line({ window: 'tce-pe:2611606:2026', result: 'completed', runIds: [7, 'x', 8] })),
    { window: 'tce-pe:2611606:2026', result: 'completed', runIds: [7, 8] });
  assert.equal(parseMunicipalBatchLine(line({ window: 'tce-pe:2611606:2026', result: 'talvez' })), null);
  assert.equal(parseMunicipalBatchLine('{"msg":"Execução finalizada"}'), null);
  assert.equal(parseMunicipalBatchLine(`ruído ${MUNICIPAL_BATCH_LINE}`), null);
});

test('o lote aceita até 25 municípios da mesma fonte, sem repetidos', () => {
  const windows = (count: number, source = 'tce-pe') => Array.from({ length: count }, (_, index) =>
    ({ source, municipality: { code: String(2611000 + index) }, year: 2026 }) as unknown as MunicipalWindow);
  assert.doesNotThrow(() => assertMunicipalBatch(windows(MUNICIPAL_BATCH_MAX_WINDOWS)));
  assert.throws(() => assertMunicipalBatch([]));
  assert.throws(() => assertMunicipalBatch(windows(MUNICIPAL_BATCH_MAX_WINDOWS + 1)));
  assert.throws(() => assertMunicipalBatch([...windows(1), ...windows(1)]), /repetido/);
  assert.throws(() => assertMunicipalBatch([...windows(1), ...windows(1, 'tce-rn')]), /mesma fonte/);
});

test('o resultado de cada município segue as regras do comando simples', () => {
  const run = (status: string, details: Record<string, unknown>) => ({ skipped: false, runId: 3, status, details }) as unknown as RunOutcome;
  assert.equal(classifyMunicipalOutcome({ skipped: true, reason: COLLECTOR_LOCK_BUSY }).result, MunicipalBatchResult.Deferred);
  assert.equal(classifyMunicipalOutcome({ skipped: true, reason: 'sem janela' }).result, MunicipalBatchResult.Failed);
  assert.equal(classifyMunicipalOutcome(run('FALHA', { [SOURCE_OUTAGE_DETAIL]: true })).result, MunicipalBatchResult.SourceUnavailable);
  assert.equal(classifyMunicipalOutcome(run('SUCESSO', { completed: false })).result, MunicipalBatchResult.Failed);
  assert.equal(classifyMunicipalOutcome(run('SUCESSO', { completed: true })).result, MunicipalBatchResult.Completed);
});

test('a espera tenta de novo até ter valor ou acabar o tempo', async () => {
  let at = 0;
  const time = { now: () => at, pause: async (ms: number) => { at += ms; } };
  const answers: Array<string | null> = [null, null, 'trava'];
  assert.equal(await retryUntilAvailable(async () => answers.shift() ?? null, { maxMs: 60_000, intervalMs: 15_000, ...time }), 'trava');
  assert.equal(at, 30_000);
  assert.equal(await retryUntilAvailable(async () => null, { maxMs: 0, ...time }), null);
});

function job(id: number, municipality: string | undefined, source = 'tce-pe'): CollectionJob {
  return { id, kind: 'FONTE_MUNICIPAL', source, slice: { municipality, year: 2026 }, attempts: 1 } as CollectionJob;
}

test('a janela da tarefa municipal sai do recorte; recorte incompleto é definitivo', () => {
  assert.equal(municipalJobWindow(job(1, '2611606')), 'tce-pe:2611606:2026');
  assert.throws(() => municipalJobWindow(job(1, undefined)), PermanentJobError);
});

test('o lote roda um comando para todos e devolve o fechamento de cada tarefa', async () => {
  const jobs = [job(1, '2611606'), job(2, '2611507'), job(3, '2600054'), job(4, '2600104'), job(5, undefined)];
  const commands: string[][] = [];
  const handler = municipalBatchHandler({}, async (command, options) => {
    commands.push(command.args);
    const out = [
      line({ window: 'tce-pe:2611606:2026', result: 'completed', runIds: [10, 11] }),
      line({ window: 'tce-pe:2611507:2026', result: 'deferred', reason: 'trava ocupada' }),
      line({ window: 'tce-pe:2600054:2026', result: 'source-unavailable', reason: 'fonte fora do ar' }),
    ].join('\n');
    // A saída chega em pedaços que cortam as linhas.
    options.onStdout?.(out.slice(0, 40));
    options.onStdout?.(`${out.slice(40)}\n`);
  }, () => null);
  const items = await handler.run(jobs, { signal: new AbortController().signal, heartbeat: async () => true });
  assert.deepEqual(commands, [['municipal-batch', '--windows', 'tce-pe:2611606:2026,tce-pe:2611507:2026,tce-pe:2600054:2026,tce-pe:2600104:2026',
    '--lock-wait-minutes', '10']]);
  const first = items.get(1);
  assert.ok(first?.ok);
  assert.deepEqual(first.result.details?.['runIds'], [10, 11]);
  assert.deepEqual(first.result.details?.['batch'], [1, 2, 3, 4, 5]);
  assert.deepEqual(first.result.coverage?.[0]?.municipalityCodes, ['2611606']);
  const error = (id: number) => { const item = items.get(id); assert.ok(item && !item.ok); return item.error; };
  assert.ok(error(2) instanceof DeferredJobError && !(error(2) instanceof SourceUnavailableJobError));
  assert.ok(error(3) instanceof SourceUnavailableJobError);
  assert.match(String(error(4)), /sem resultado para o município/);
  assert.ok(error(5) instanceof PermanentJobError);
});

test('quando o filho falha, o município sem linha recebe o erro do filho e o log fica nos detalhes', async () => {
  const written: string[] = [];
  let closed = false;
  const log = { path: 'C:\\logs\\lote.log', write: (text: string) => { written.push(text); }, close: () => { closed = true; } };
  const beats: unknown[] = [];
  const handler = municipalBatchHandler({ TENDERS_COLLECTOR_JOB_LOG_DIR: 'C:\\logs' }, async (_command, options) => {
    options.log?.write('saida');
    options.onStdout?.(line({ window: 'tce-pe:2611606:2026', result: 'failed', reason: 'quebrou' }));
    throw new Error('saiu com código 1');
  }, () => log);
  const items = await handler.run([job(1, '2611606'), job(2, '2611507')],
    { signal: new AbortController().signal, heartbeat: async (details) => { beats.push(details); return true; } });
  assert.deepEqual(beats[0], { log: log.path, batch: [1, 2] });
  assert.ok(closed);
  assert.deepEqual(written, ['saida']);
  const failed = items.get(1);
  assert.ok(failed && !failed.ok);
  assert.match(String(failed.error), /log: C:\\logs\\lote\.log \| municipal-batch tce-pe:2611606:2026: quebrou/);
  const missing = items.get(2);
  assert.ok(missing && !missing.ok);
  assert.match(String(missing.error), /log: C:\\logs\\lote\.log \| saiu com código 1/);
});

/** Rodada semanal do ano corrente: a chave muda com a segunda-feira, a janela não. */
function weeklyRound(id: number, municipality: string, day: string): CollectionJob {
  return { ...job(id, municipality, 'tce-ma'), slice: { municipality, year: 2026, day } } as CollectionJob;
}

test('duas rodadas da mesma janela no lote leem uma vez e fecham com o mesmo resultado', async () => {
  const jobs = [weeklyRound(15659, '2111300', '2026-12-14'), weeklyRound(14549, '2100055', '2026-12-21'), weeklyRound(89585, '2111300', '2026-12-21')];
  const commands: string[][] = [];
  const handler = municipalBatchHandler({}, async (command, options) => {
    commands.push(command.args);
    options.onStdout?.(`${[
      line({ window: 'tce-ma:2111300:2026', result: 'completed', runIds: [21811, 21829] }),
      line({ window: 'tce-ma:2100055:2026', result: 'completed', runIds: [21812] }),
    ].join('\n')}\n`);
  }, () => null);
  const items = await handler.run(jobs, { signal: new AbortController().signal, heartbeat: async () => true });
  assert.deepEqual(commands, [['municipal-batch', '--windows', 'tce-ma:2111300:2026,tce-ma:2100055:2026', '--lock-wait-minutes', '10']]);
  for (const id of [15659, 89585]) {
    const item = items.get(id);
    assert.ok(item?.ok, `a tarefa ${id} conclui`);
    assert.deepEqual(item.result.details?.['runIds'], [21811, 21829]);
    assert.deepEqual(item.result.coverage?.[0]?.municipalityCodes, ['2111300']);
  }
  assert.ok(items.get(14549)?.ok);
});

test('a janela repetida que falha, adia ou fica sem linha dá o mesmo erro às duas tarefas', async () => {
  const pair = () => [weeklyRound(1, '2111300', '2026-12-14'), weeklyRound(2, '2111300', '2026-12-21')];
  const runWith = async (out: string | null, childError?: Error) => {
    const handler = municipalBatchHandler({}, async (_command, options) => {
      if (out) options.onStdout?.(`${out}\n`);
      if (childError) throw childError;
    }, () => null);
    const items = await handler.run(pair(), { signal: new AbortController().signal, heartbeat: async () => true });
    return [1, 2].map((id) => {
      const item = items.get(id);
      assert.ok(item && !item.ok, `a tarefa ${id} não conclui`);
      return item.error;
    });
  };
  const failed = await runWith(line({ window: 'tce-ma:2111300:2026', result: 'failed', reason: 'mural divergente' }));
  assert.ok(failed.every((error) => /municipal-batch tce-ma:2111300:2026: mural divergente/.test(String(error))));
  const deferred = await runWith(line({ window: 'tce-ma:2111300:2026', result: 'deferred', reason: 'trava ocupada' }));
  assert.ok(deferred.every((error) => error instanceof DeferredJobError));
  const missing = await runWith(null);
  assert.ok(missing.every((error) => /sem resultado para o município/.test(String(error))));
  const crashed = await runWith(null, new Error('saiu com código 1'));
  assert.ok(crashed.every((error) => /saiu com código 1/.test(String(error))));
});
