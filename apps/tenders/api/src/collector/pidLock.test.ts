import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DIARY_SCRIPTS_DIRECTORY } from './jobCommands';

interface PidLockModule {
  acquirePidLock(file: string): Promise<{ close(): Promise<void> }>;
  releasePidLock(lock: { close(): Promise<void> }, file: string): Promise<void>;
}

// A trava fica em scripts/diaries (JavaScript puro, usado pelos coletores filhos da fila).
const { acquirePidLock, releasePidLock } = require(join(DIARY_SCRIPTS_DIRECTORY, 'pidLock.cjs')) as PidLockModule;

async function withDirectory(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'pid-lock-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Número de um processo que já terminou. */
function finishedPid(): number {
  const child = spawnSync(process.execPath, ['-e', '0']);
  assert.ok(child.pid);
  return child.pid;
}

test('cria a trava livre com o número do processo e a remove ao liberar', async () => {
  await withDirectory(async (directory) => {
    const file = join(directory, 'execucao.pid');
    const lock = await acquirePidLock(file);
    assert.equal(await readFile(file, 'utf8'), String(process.pid));
    await releasePidLock(lock, file);
    await assert.rejects(access(file), { code: 'ENOENT' });
  });
});

test('recusa a trava de um processo vivo', async () => {
  await withDirectory(async (directory) => {
    const file = join(directory, 'execucao.pid');
    await writeFile(file, String(process.pid));
    await assert.rejects(acquirePidLock(file), { code: 'LOCKED', message: new RegExp(`pid ${process.pid}`) });
    assert.equal(await readFile(file, 'utf8'), String(process.pid));
  });
});

test('assume a trava de um processo que já terminou ou com conteúdo inválido', async () => {
  await withDirectory(async (directory) => {
    for (const content of [String(finishedPid()), 'lixo', '']) {
      const file = join(directory, 'execucao.pid');
      await writeFile(file, content);
      const lock = await acquirePidLock(file);
      assert.equal(await readFile(file, 'utf8'), String(process.pid), `conteúdo anterior: ${JSON.stringify(content)}`);
      await releasePidLock(lock, file);
    }
  });
});
