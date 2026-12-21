import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JobLogFile, jobLogFileName, pruneJobLogs, tryOpenJobLog, withJobLogPath } from './jobLogs';
import { DeferredJobError } from './jobRunner';

function withTempDirectory(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'job-logs-'));
  try {
    run(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('o nome do log traz a hora de Brasília, a tarefa, o tipo e a tentativa', () => {
  assert.equal(jobLogFileName({ id: 9228, kind: 'PNCP_CONTRATOS', attempts: 3 }, new Date('2026-12-21T03:08:09Z')),
    '20261221-000809-9228-PNCP_CONTRATOS-t3.log');
});

test('o log cria a pasta, acrescenta a saída e, passando do limite, guarda o anterior em .1.log', () => {
  withTempDirectory((root) => {
    const directory = join(root, 'tarefas');
    const log = JobLogFile.open(directory, 'tarefa.log', 10);
    log.write('12345678');
    log.write('abcdef');
    log.write('');
    log.close();
    log.write('depois de fechar');
    assert.equal(readFileSync(join(directory, 'tarefa.1.log'), 'utf8'), '12345678');
    assert.equal(readFileSync(log.path, 'utf8'), 'abcdef');
  });
});

test('sem conseguir abrir o arquivo, não há log e a tarefa segue', () => {
  withTempDirectory((root) => {
    const blocker = join(root, 'arquivo');
    writeFileSync(blocker, 'não é pasta');
    assert.equal(tryOpenJobLog(join(blocker, 'tarefas'), 'tarefa.log'), null);
  });
});

test('a limpeza apaga só os logs mais antigos que a retenção', () => {
  withTempDirectory((directory) => {
    const now = new Date('2026-12-21T12:00:00Z');
    const old = join(directory, 'antigo.log');
    const oldRotated = join(directory, 'antigo.1.log');
    const recent = join(directory, 'recente.log');
    const other = join(directory, 'notas.txt');
    for (const path of [old, oldRotated, recent, other]) writeFileSync(path, 'x');
    const fifteenDaysAgo = new Date(now.getTime() - 15 * 86_400_000);
    for (const path of [old, oldRotated, other]) utimesSync(path, fifteenDaysAgo, fifteenDaysAgo);
    assert.equal(pruneJobLogs(directory, now), 2);
    assert.deepEqual([old, oldRotated, recent, other].map(existsSync), [false, false, true, true]);
    assert.equal(pruneJobLogs(join(directory, 'ausente'), now), 0);
  });
});

test('o caminho do log vai ao início da mensagem e o erro mantém a classe', () => {
  const error = withJobLogPath(new DeferredJobError('trava ocupada'), 'C:\\logs\\x.log');
  assert.ok(error instanceof DeferredJobError);
  assert.equal(error.message, 'log: C:\\logs\\x.log | trava ocupada');
  assert.equal((withJobLogPath('texto', 'y.log') as Error).message, 'log: y.log | texto');
});
