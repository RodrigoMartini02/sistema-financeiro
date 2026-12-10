import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import type { DuckDBConnection } from '@duckdb/node-api';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { EMPTY_CONTRACT_CRITERIA, searchContracts } from '../services/contractSearch';
import { untimedRead } from '../utils/serverTiming';
import { localPath } from './localCopy';
import { manifestFiles, parseManifest } from './manifest';
import { MANIFEST_KEY } from './layout';
import { ContractStoreReader, ContractStoreTimeoutError, ContractStoreUnavailableError, type ContractStoreReaderOptions } from './reader';
import { publishWith, quietLogger, sampleContract, withTempDirectory } from './storeTestSupport';

// Leitura do armazém de contratos no Web Service, com o R2 simulado: o
// gravador publica numa pasta, e o leitor copia para outra.

async function withReader(
  storage: ObjectStorage,
  directory: string,
  run: (reader: ContractStoreReader) => Promise<void>,
  options: Partial<ContractStoreReaderOptions> = {},
): Promise<void> {
  const reader = await ContractStoreReader.create({ storage, directory, logger: quietLogger, ...options });
  try {
    await run(reader);
  } finally {
    await reader.close();
  }
}

async function count(reader: ContractStoreReader, view: 'vigentes' | 'contratos' | 'fornecedor'): Promise<number> {
  return reader.query(async (connection) => Number((await connection.runAndReadAll(`SELECT count(*) FROM ${view}`)).getRows()[0]?.[0]));
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

test('sem cópia pronta, a busca recusa com ContractStoreUnavailableError', async () => {
  await withTempDirectory(async (directory) => {
    const { storage } = createMemoryStorage();
    await withReader(storage, directory, async (reader) => {
      assert.equal(reader.status().ready, false);
      await assert.rejects(count(reader, 'contratos'), ContractStoreUnavailableError);
    });
  });
});

test('a API de busca entrega a página publicada com favoritos enquanto o acervo ainda está sendo copiado', async (t) => {
  await withTempDirectory(async (root) => {
    const { storage, objects } = createMemoryStorage();
    const municipal = Array.from({ length: 55 }, (_, index) => sampleContract(index + 1));
    await publishWith(storage, join(root, 'gravador'), 1, async (writer) => {
      await writer.upsert([
        ...municipal,
        sampleContract(56, { contractTypeId: 7, publishedAt: '2026-10-01T00:00:00' }),
        sampleContract(57, { governmentSphere: ' f ' }),
        sampleContract(58, { governmentSphere: 'E' }),
      ]);
    });
    const manifest = parseManifest(objects.get(MANIFEST_KEY)!);
    assert.equal(manifest.initialPage?.spheres.M.length, 51);
    assert.deepEqual(manifest.initialPage?.spheres.F.map((row) => row.sequencial_contrato), [57]);
    assert.deepEqual(manifest.initialPage?.spheres.E.map((row) => row.sequencial_contrato), [58]);
    assert.equal(parseManifest(Buffer.from(JSON.stringify({
      ...manifest,
      revision: 'winners-only',
    }))).initialPage?.contractsVersion, manifest.initialPage?.contractsVersion);
    assert.equal(parseManifest(Buffer.from(JSON.stringify({
      ...manifest,
      initialPage: { ...manifest.initialPage, contractsVersion: 'f'.repeat(64) },
    }))).initialPage, undefined);

    let beginCopy!: () => void;
    let finishCopy!: () => void;
    const copyStarted = new Promise<void>((resolve) => { beginCopy = resolve; });
    const copyAllowed = new Promise<void>((resolve) => { finishCopy = resolve; });
    const delayedStorage: ObjectStorage = {
      ...storage,
      async downloadToFile(key, path) {
        beginCopy();
        await copyAllowed;
        await storage.downloadToFile(key, path);
      },
    };
    await withReader(delayedStorage, join(root, 'leitor'), async (reader) => {
      const db = {
        select: () => ({ from: () => ({ where: async () => [{ key: municipal[0]!.pncpControlNumber }] }) }),
      } as unknown as TendersDb;
      const context = { db, contractStore: reader, coverage: 'M' as const, now: () => new Date('2026-10-19T18:00:00Z') };
      const requester = { accountId: 1, userId: 1 };
      const filters = {
        criteria: EMPTY_CONTRACT_CRITERIA, favoritesOnly: false, includeClosed: true, excludeCommitments: true,
        publishedFrom: null, publishedTo: null, expiryFrom: null, expiryTo: null,
        contractTypes: [], spheres: [], numberGroups: [], contractYear: null,
        sort: 'publishedDesc' as const, page: 1, perPage: 30, allowInitialPage: true,
      };

      const refreshing = reader.refresh();
      const startedAt = performance.now();
      const opening = searchContracts(context, requester, filters, untimedRead, 'page');
      await copyStarted;
      let initial: Awaited<ReturnType<typeof searchContracts>>;
      try {
        assert.equal(reader.status().ready, false);
        initial = await opening;
        t.diagnostic(`Primeira página com a cópia bloqueada: ${Math.round(performance.now() - startedAt)} ms`);
        assert.equal(initial.items.length, 30);
        assert.equal(initial.items[0]?.isFavorite, true);
        assert.equal(initial.items[1]?.isFavorite, false);
        assert.equal(initial.hasNext, true);
        assert.equal(reader.status().ready, false);
        await assert.rejects(searchContracts(context, requester, { ...filters, page: 2 }, untimedRead, 'page'), ContractStoreUnavailableError);
        await assert.rejects(searchContracts(context, requester, {
          ...filters, criteria: { ...filters.criteria, states: ['SP'] },
        }, untimedRead, 'page'), ContractStoreUnavailableError);
      } finally {
        finishCopy();
        await refreshing;
      }
      const normal = await searchContracts(context, requester, { ...filters, allowInitialPage: false }, untimedRead, 'page');
      assert.deepEqual(initial, normal);
      const second = await searchContracts(context, requester, { ...filters, page: 2 }, untimedRead, 'page');
      assert.equal(second.items.length, 25);
      assert.equal(second.items[0]?.pncpControlNumber, municipal[30]!.pncpControlNumber);
    });
  });
});

test('armazém sem nenhuma publicação: pronto, com as visões vazias', async () => {
  await withTempDirectory(async (directory) => {
    const { storage } = createMemoryStorage();
    await withReader(storage, directory, async (reader) => {
      assert.equal(await reader.refresh(), true);
      assert.deepEqual(reader.status(), { ready: true, revision: null, publishedAt: null, today: null, totals: null });
      assert.equal(await count(reader, 'contratos'), 0);
      assert.equal(await count(reader, 'vigentes'), 0);
      assert.equal(await count(reader, 'fornecedor'), 0);
      assert.equal(await reader.refresh(), false, 'continua sem publicação: nada a trocar');
    });
  });
});

test('copia a publicação seguinte mesmo com o id de execução reiniciado; a mesma versão não é baixada de novo', async () => {
  await withTempDirectory(async (root) => {
    const { storage } = createMemoryStorage();
    const writerDirectory = join(root, 'gravador');
    const readerDirectory = join(root, 'leitor');
    await publishWith(storage, writerDirectory, 1, async (writer) => void (await writer.upsert([sampleContract(1), sampleContract(2), sampleContract(3, { expiresOn: '2025-01-01' })])));

    await withReader(storage, readerDirectory, async (reader) => {
      assert.equal(await reader.refresh(), true);
      const firstRevision = reader.status().revision;
      assert.match(firstRevision ?? '', /^1\.1-/);
      assert.deepEqual(reader.status().totals, { contracts: 3, active: 2, withoutExpiry: 0 });
      assert.equal(await count(reader, 'contratos'), 3);
      assert.equal(await count(reader, 'vigentes'), 2);
      assert.equal(await count(reader, 'fornecedor'), 3);
      assert.equal(await reader.refresh(), false);

      await publishWith(storage, writerDirectory, 1, async (writer) => void (await writer.upsert([sampleContract(4), sampleContract(5)])));
      assert.equal(await reader.refresh(), true);
      assert.match(reader.status().revision ?? '', /^1\.1-/);
      assert.notEqual(reader.status().revision, firstRevision);
      assert.equal(await count(reader, 'contratos'), 5);
      const storedObject = await reader.query(async (connection: DuckDBConnection) =>
        (await connection.runAndReadAll(`SELECT objeto FROM contratos WHERE sequencial_contrato = 5`)).getRows()[0]?.[0],
      );
      assert.equal(storedObject, 'Serviço de limpeza 5');
    });
  });
});

test('arquivos da versão anterior ficam até a troca seguinte (uma busca pode estar lendo deles)', async () => {
  await withTempDirectory(async (root) => {
    const { storage, objects } = createMemoryStorage();
    const writerDirectory = join(root, 'gravador');
    const readerDirectory = join(root, 'leitor');
    const manifest = () => parseManifest(objects.get(MANIFEST_KEY) ?? new Uint8Array());

    await publishWith(storage, writerDirectory, 1, async (writer) => void (await writer.upsert([sampleContract(1)])));
    await withReader(storage, readerDirectory, async (reader) => {
      await reader.refresh();
      const firstFiles = manifestFiles(manifest()).map((file) => localPath(readerDirectory, file.path));
      assert.ok((await Promise.all(firstFiles.map(exists))).every(Boolean));

      await publishWith(storage, writerDirectory, 2, async (writer) => void (await writer.upsert([sampleContract(1, { payloadHash: 'v2' })])));
      await reader.refresh();
      assert.ok((await Promise.all(firstFiles.map(exists))).every(Boolean), 'a versão anterior continua na pasta');

      await publishWith(storage, writerDirectory, 3, async (writer) => void (await writer.upsert([sampleContract(1, { payloadHash: 'v3' })])));
      await reader.refresh();
      const current = new Set(manifestFiles(manifest()).map((file) => localPath(readerDirectory, file.path)));
      const firstOnly = firstFiles.filter((path) => !current.has(path));
      assert.ok(firstOnly.length > 0);
      assert.ok((await Promise.all(firstOnly.map(exists))).every((found) => !found), 'duas trocas depois, saiu');
    });
  });
});

test('busca que passa do limite de tempo é interrompida com ContractStoreTimeoutError', async () => {
  await withTempDirectory(async (directory) => {
    const { storage } = createMemoryStorage();
    await withReader(
      storage,
      directory,
      async (reader) => {
        await reader.refresh();
        await assert.rejects(
          reader.query((connection) => connection.runAndReadAll('SELECT sum(x) FROM range(100000000000) t(x)')),
          ContractStoreTimeoutError,
        );
        assert.equal(await count(reader, 'contratos'), 0, 'a conexão volta para a fila e funciona');
      },
      { queryTimeoutMs: 100, maxConcurrentQueries: 1 },
    );
  });
});

test('fila: com uma conexão, a segunda busca espera a primeira; espera longa demais vira ContractStoreTimeoutError', async () => {
  await withTempDirectory(async (directory) => {
    const { storage } = createMemoryStorage();
    await withReader(
      storage,
      directory,
      async (reader) => {
        await reader.refresh();
        const order: string[] = [];
        let releaseFirst = () => {};
        const first = reader.query(async () => {
          order.push('primeira começou');
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
          order.push('primeira terminou');
        });
        const second = reader.query(async () => {
          order.push('segunda começou');
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
        assert.deepEqual(order, ['primeira começou'], 'a segunda está na fila');
        releaseFirst();
        await Promise.all([first, second]);
        assert.deepEqual(order, ['primeira começou', 'primeira terminou', 'segunda começou']);

        let releaseHolder = () => {};
        const holder = reader.query(
          () =>
            new Promise<void>((resolve) => {
              releaseHolder = resolve;
            }),
        );
        await assert.rejects(reader.query(async () => 'nunca'), ContractStoreTimeoutError);
        releaseHolder();
        await holder;
      },
      { queryTimeoutMs: 200, maxConcurrentQueries: 1 },
    );
  });
});

test('R2 fora do ar: sem cópia continua indisponível; com cópia, a versão em uso continua', async () => {
  await withTempDirectory(async (root) => {
    let down = false;
    const { storage } = createMemoryStorage(() => down);
    await publishWith(storage, join(root, 'gravador'), 1, async (writer) => void (await writer.upsert([sampleContract(1)])));

    down = true;
    await withReader(storage, join(root, 'leitor'), async (reader) => {
      assert.equal(await reader.refresh(), false);
      assert.equal(reader.status().ready, false);
      down = false;
      assert.equal(await reader.refresh(), true);
      down = true;
      assert.equal(await reader.refresh(), false);
      assert.match(reader.status().revision ?? '', /^1\.1-/);
      assert.equal(await count(reader, 'contratos'), 1);
    });
  });
});

test('download ultrapassado por várias publicações tenta o manifesto atual sem expor uma versão parcial', async () => {
  await withTempDirectory(async (root) => {
    const { storage } = createMemoryStorage();
    const directory = join(root, 'gravador');
    const publishVersion = (version: number) => publishWith(storage, directory, version, async (writer) => {
      await writer.upsert([sampleContract(1, { payloadHash: `hash-v${version}`, contractObject: `Objeto v${version}` })]);
    });
    await publishVersion(1);
    let advanceWhileDownloading = false;
    const readerStorage: ObjectStorage = {
      ...storage,
      async downloadToFile(key, path) {
        if (advanceWhileDownloading) {
          advanceWhileDownloading = false;
          await publishVersion(3);
          await publishVersion(4);
        }
        await storage.downloadToFile(key, path);
      },
    };
    await withReader(readerStorage, join(root, 'leitor'), async (reader) => {
      assert.equal(await reader.refresh(), true);
      await publishVersion(2);
      advanceWhileDownloading = true;
      assert.equal(await reader.refresh(), true);
      assert.match(reader.status().revision ?? '', /^4\.1-/);
      assert.equal(await count(reader, 'contratos'), 1);
      assert.equal(await reader.query(async (connection) => (await connection.runAndReadAll('SELECT objeto FROM contratos')).getRows()[0]?.[0]), 'Objeto v4');
    });
  });
});

test('consulta atravessa três versões sem perder arquivos; limpeza pendente ocorre sem uma nova publicação', async () => {
  await withTempDirectory(async (root) => {
    const { storage, objects } = createMemoryStorage();
    const directory = join(root, 'gravador');
    const readerDirectory = join(root, 'leitor');
    const publishVersion = (version: number) => publishWith(storage, directory, version, async (writer) => {
      await writer.upsert([sampleContract(1, { payloadHash: `hash-v${version}` })]);
    });
    await publishVersion(1);
    const first = parseManifest(objects.get(MANIFEST_KEY) ?? new Uint8Array()).datasets.contratos[0];
    assert.ok(first);
    await withReader(storage, readerDirectory, async (reader) => {
      await reader.refresh();
      let release = () => {};
      let started = () => {};
      const running = new Promise<void>((resolve) => { started = resolve; });
      const query = reader.query(async () => {
        started();
        await new Promise<void>((resolve) => { release = resolve; });
      });
      await running;
      try {
        await publishVersion(2);
        await reader.refresh();
        await publishVersion(3);
        await reader.refresh();
        assert.equal(await exists(localPath(readerDirectory, first.path)), true);
      } finally {
        release();
        await query;
      }
      assert.equal(await reader.refresh(), false, 'a versão não mudou, mas a limpeza pode prosseguir');
      assert.equal(await exists(localPath(readerDirectory, first.path)), false);
    }, { queryTimeoutMs: 30_000 });
  });
});
