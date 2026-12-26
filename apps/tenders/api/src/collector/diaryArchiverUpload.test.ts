import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DIARY_SCRIPTS_DIRECTORY } from './jobCommands';

interface PartRange { number: number; start: number; end: number; size: number }
interface FailureRecord { attempts: number; lastError: string; retryAt: string; updatedAt: string }
interface UploadParams {
  Bucket: string; Key: string; bytes: number; ContentType: string; Metadata: Record<string, string>;
  partSize?: number; attempts?: number; sleep?: (ms: number) => Promise<void>; openPart?: (range: PartRange) => unknown;
}
interface FakeCommand { name: string; input: Record<string, unknown> }
interface ArchiverModule {
  partRanges(bytes: number, partSize?: number): PartRange[];
  failureBackoffMs(attempts: number): number;
  archiverExitCode(summary: { confirmed: number; consecutiveFailures: number; timedOut?: boolean; readyLeft?: number }): number;
  options(argv: string[]): { apply: boolean; maxFiles: number; maxMinutes: number };
  DEFERRED_EXIT_CODE: number;
  uploadMultipart(client: { send(command: FakeCommand): Promise<unknown> }, commands: Record<string, unknown>, params: UploadParams): Promise<boolean>;
  readFailure(file: string): Promise<FailureRecord | null>;
  recordFailure(file: string, error: unknown, now?: number): Promise<FailureRecord>;
  clearFailure(file: string): Promise<void>;
  failureRetryAt(record: FailureRecord | null): number;
  archiveFile(root: string, candidate: { file: string; kind: 'pdf' | 'zip'; sourceUrl: string },
    storage: unknown, release: boolean): Promise<{ uploaded: boolean; released: boolean }>;
}

// O arquivador fica em scripts/diaries (JavaScript puro, executado como filho da fila).
const archiver = require(join(DIARY_SCRIPTS_DIRECTORY, 'arquivar-diarios-r2.cjs')) as ArchiverModule;
const MB = 1024 * 1024;
const minutes = (value: number) => value * 60_000;

test('divide o arquivo em partes de 16 MB, a última com o resto', () => {
  const parts = archiver.partRanges(40 * MB, 16 * MB);
  assert.deepEqual(parts, [
    { number: 1, start: 0, end: 16 * MB, size: 16 * MB },
    { number: 2, start: 16 * MB, end: 32 * MB, size: 16 * MB },
    { number: 3, start: 32 * MB, end: 40 * MB, size: 8 * MB },
  ]);
  assert.equal(archiver.partRanges(16 * MB, 16 * MB).length, 1);
  assert.throws(() => archiver.partRanges(0));
});

test('a espera de um arquivo que falhou começa em 30 min, dobra e para em 24 h', () => {
  assert.equal(archiver.failureBackoffMs(1), minutes(30));
  assert.equal(archiver.failureBackoffMs(2), minutes(60));
  assert.equal(archiver.failureBackoffMs(3), minutes(120));
  assert.equal(archiver.failureBackoffMs(7), minutes(24 * 60));
  assert.equal(archiver.failureBackoffMs(50), minutes(24 * 60));
});

test('a rodada só falha quando nada foi confirmado e houve 3 falhas seguidas', () => {
  assert.equal(archiver.archiverExitCode({ confirmed: 0, consecutiveFailures: 3 }), 1);
  assert.equal(archiver.archiverExitCode({ confirmed: 1, consecutiveFailures: 3 }), 0);
  assert.equal(archiver.archiverExitCode({ confirmed: 0, consecutiveFailures: 2 }), 0);
  assert.equal(archiver.archiverExitCode({ confirmed: 0, consecutiveFailures: 0 }), 0);
});

test('com o prazo esgotado e arquivos prontos sobrando, a rodada sai com 75 para a fila chamar de novo', () => {
  assert.equal(archiver.DEFERRED_EXIT_CODE, 75);
  assert.equal(archiver.archiverExitCode({ confirmed: 400, consecutiveFailures: 0, timedOut: true, readyLeft: 900 }), 75);
  assert.equal(archiver.archiverExitCode({ confirmed: 400, consecutiveFailures: 0, timedOut: true, readyLeft: 0 }), 0, 'pilha vazia');
  assert.equal(archiver.archiverExitCode({ confirmed: 400, consecutiveFailures: 0, timedOut: false, readyLeft: 900 }), 0, 'limite de arquivos');
  assert.equal(archiver.archiverExitCode({ confirmed: 0, consecutiveFailures: 3, timedOut: true, readyLeft: 900 }), 1, 'três falhas sem confirmar');
  assert.equal(archiver.archiverExitCode({ confirmed: 5, consecutiveFailures: 3, readyLeft: 900 }), 75, 'R2 instável depois de confirmar: tenta em 15 min');
});

test('--max-minutes aceita minutos inteiros positivos, só com --apply', () => {
  assert.equal(archiver.options(['--apply', '--max-minutes', '50']).maxMinutes, 50);
  assert.equal(archiver.options(['--apply']).maxMinutes, Infinity);
  assert.equal(archiver.options(['--apply', '--max-minutes', '50', '--max-files', '10']).maxFiles, 10);
  assert.throws(() => archiver.options(['--max-minutes', '50']), /--apply/);
  assert.throws(() => archiver.options(['--apply', '--max-minutes', '0']), /--max-minutes/);
  assert.throws(() => archiver.options(['--apply', '--max-minutes', '2.5']), /--max-minutes/);
});

test('o registro de falha acumula tentativas, define a próxima e some com o sucesso', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'arquivador-'));
  try {
    const file = join(directory, 'edicao.pdf');
    await writeFile(file, '%PDF-');
    const now = Date.parse('2026-12-20T16:00:00Z');
    const first = await archiver.recordFailure(file, Object.assign(new Error('tempo esgotado'), { code: 'ETIMEDOUT' }), now);
    assert.equal(first.attempts, 1);
    assert.equal(first.lastError, 'ETIMEDOUT: tempo esgotado');
    assert.equal(archiver.failureRetryAt(first), now + minutes(30));
    const second = await archiver.recordFailure(file, new Error('de novo'), now);
    assert.equal(second.attempts, 2);
    assert.equal(archiver.failureRetryAt(await archiver.readFailure(file)), now + minutes(60));
    await archiver.clearFailure(file);
    assert.equal(await archiver.readFailure(file), null);
    assert.equal(archiver.failureRetryAt(null), 0);
    await archiver.clearFailure(file);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

class Command implements FakeCommand {
  constructor(readonly name: string, readonly input: Record<string, unknown>) {}
}
const commands = Object.fromEntries(['CreateMultipartUploadCommand', 'UploadPartCommand', 'CompleteMultipartUploadCommand',
  'AbortMultipartUploadCommand'].map((name) => [name, class extends Command { constructor(input: Record<string, unknown>) { super(name, input); } }]));

/** Cliente S3 falso: registra os pedidos e falha as partes indicadas um certo número de vezes. */
function fakeClient(failures: Record<number, number> = {}) {
  const calls: FakeCommand[] = [];
  const remaining = { ...failures };
  return {
    calls,
    async send(command: FakeCommand): Promise<unknown> {
      calls.push(command);
      if (command.name === 'CreateMultipartUploadCommand') return { UploadId: 'envio-1' };
      if (command.name === 'UploadPartCommand') {
        const number = command.input.PartNumber as number;
        if ((remaining[number] ?? 0) > 0) {
          remaining[number] = (remaining[number] ?? 0) - 1;
          throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
        }
        return { ETag: `"etag-${number}"` };
      }
      return {};
    },
  };
}

function uploadParams(opened: Array<{ range: PartRange; destroyed: boolean }>): UploadParams {
  return {
    Bucket: 'balde', Key: 'producao/x/edicao.pdf', bytes: 40 * MB, ContentType: 'application/pdf',
    Metadata: { sha256: 'abc' }, partSize: 16 * MB, sleep: async () => undefined,
    openPart: (range) => {
      const body = { range, destroyed: false, destroy() { this.destroyed = true; } };
      opened.push(body);
      return body;
    },
  };
}

test('o envio em partes manda cada parte e conclui com a lista de ETags', async () => {
  const client = fakeClient();
  const opened: Array<{ range: PartRange; destroyed: boolean }> = [];
  assert.equal(await archiver.uploadMultipart(client, commands, uploadParams(opened)), true);
  assert.deepEqual(client.calls.map((call) => call.name), ['CreateMultipartUploadCommand', 'UploadPartCommand',
    'UploadPartCommand', 'UploadPartCommand', 'CompleteMultipartUploadCommand']);
  assert.deepEqual(client.calls.at(-1)?.input.MultipartUpload, { Parts: [
    { PartNumber: 1, ETag: '"etag-1"' }, { PartNumber: 2, ETag: '"etag-2"' }, { PartNumber: 3, ETag: '"etag-3"' },
  ] });
  assert.deepEqual(client.calls.filter((call) => call.name === 'UploadPartCommand').map((call) => call.input.ContentLength),
    [16 * MB, 16 * MB, 8 * MB]);
  assert.ok(opened.every((body) => body.destroyed));
});

test('uma parte que falha é reenviada com uma leitura nova', async () => {
  const client = fakeClient({ 2: 2 });
  const opened: Array<{ range: PartRange; destroyed: boolean }> = [];
  assert.equal(await archiver.uploadMultipart(client, commands, uploadParams(opened)), true);
  assert.equal(client.calls.filter((call) => call.name === 'UploadPartCommand' && call.input.PartNumber === 2).length, 3);
  assert.equal(opened.filter((body) => body.range.number === 2).length, 3);
  assert.equal(client.calls.at(-1)?.name, 'CompleteMultipartUploadCommand');
});

test('esgotadas as tentativas de uma parte, o envio é abandonado no R2', async () => {
  const client = fakeClient({ 2: 3 });
  await assert.rejects(archiver.uploadMultipart(client, commands, uploadParams([])), { code: 'ECONNRESET' });
  const names = client.calls.map((call) => call.name);
  assert.equal(names.at(-1), 'AbortMultipartUploadCommand');
  assert.ok(!names.includes('CompleteMultipartUploadCommand'));
  assert.ok(!client.calls.some((call) => call.name === 'UploadPartCommand' && call.input.PartNumber === 3));
  assert.equal(client.calls.at(-1)?.input.UploadId, 'envio-1');
});

test('objeto já presente no R2 não é reenviado: só conferido, e o registro de falha some', async () => {
  const root = await mkdtemp(join(tmpdir(), 'arquivador-'));
  try {
    const file = join(root, 'edicao.pdf');
    const content = Buffer.from('%PDF-1.7\nconteudo de teste\n%%EOF\n');
    await writeFile(file, content);
    await archiver.recordFailure(file, new Error('falha anterior'));
    const calls: string[] = [];
    const sha256 = createHash('sha256').update(content).digest('hex');
    const storage = {
      async exists(key: string) { calls.push('exists'); assert.ok(key.includes(`/${sha256}/edicao.pdf`)); return true; },
      async put() { calls.push('put'); return true; },
      async verify(_key: string, bytes: number) { calls.push('verify'); assert.equal(bytes, content.length); return { sha256, bytes: content.length }; },
    };
    const done = await archiver.archiveFile(root, { file, kind: 'pdf', sourceUrl: 'https://exemplo.gov.br/edicao.pdf' }, storage, false);
    assert.equal(done.uploaded, false);
    assert.deepEqual(calls, ['exists', 'verify']);
    assert.equal(await archiver.readFailure(file), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
