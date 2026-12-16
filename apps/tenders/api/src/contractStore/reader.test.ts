import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import type { DuckDBConnection } from '@duckdb/node-api';
import type { TendersDb } from '../collector/database';
import { createCollectorLogger } from '../collector/logger';
import type { ObjectStorage } from '../objectStorage';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { EMPTY_CONTRACT_CRITERIA, searchContracts } from '../services/contractSearch';
import { createServerTiming, untimedRead } from '../utils/serverTiming';
import { localPath } from './localCopy';
import { manifestFiles, parseManifest, serializeManifest } from './manifest';
import { MANIFEST_KEY } from './layout';
import { phraseContractCriteria } from './criteria';
import { queryContractPage } from './queries';
import { ContractStoreReader, ContractStoreTimeoutError, ContractStoreUnavailableError, type ContractStoreReaderOptions } from './reader';
import { publishWith, quietLogger, sampleContract, simplePhrases, withTempDirectory } from './storeTestSupport';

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

test('consulta por CNPJ abre só as partes necessárias antes de a cópia geral ficar pronta', async () => {
  await withTempDirectory(async (directory) => {
    const { storage, objects } = createMemoryStorage();
    const supplier = '11222333000181';
    const municipal = Array.from({ length: 29 }, (_, index) => sampleContract(index + 1, {
      agencyName: 'Prefeitura de Petrópolis', supplierDocument: supplier, state: 'RJ', contractYear: 2025 + index % 2,
    }));
    await publishWith(storage, join(directory, 'writer'), 1, (writer) => writer.upsert([
      ...municipal,
      sampleContract(30, { supplierDocument: supplier, agencyName: 'Petrópolis', governmentSphere: 'E' }),
      sampleContract(31, { supplierDocument: '22333444000100', agencyName: 'Petrópolis' }),
    ]).then(() => {}));
    const manifest = parseManifest(objects.get(MANIFEST_KEY)!);
    const blockedFile = manifest.datasets.vigentes[0]!.path;
    let unblock = () => {};
    let signalCopyStarted = () => {};
    const blocked = new Promise<void>((resolve) => { unblock = resolve; });
    const copyStarted = new Promise<void>((resolve) => { signalCopyStarted = resolve; });
    const requested: string[] = [];
    const wrapped: ObjectStorage = {
      ...storage,
      async downloadToFile(key, file) {
        requested.push(key);
        if (key === blockedFile) {
          signalCopyStarted();
          await blocked;
        }
        await storage.downloadToFile(key, file);
      },
    };
    await withReader(wrapped, join(directory, 'reader'), async (reader) => {
      const refresh = reader.refresh();
      try {
        await copyStarted;
        assert.equal(reader.status().ready, false);
        const phrased = await phraseContractCriteria(simplePhrases, { ...EMPTY_CONTRACT_CRITERIA, supplierCnpjs: [supplier] });
        const search = {
          dataset: 'contratos' as const, phrased, keys: null, activeOn: null, spheres: ['M'], numberGroups: [],
          contractTypes: [], supplierSearch: { text: 'petropolis', numberGroups: [], originReferences: [] },
          contractYear: null, publishedFrom: null, publishedBefore: null, expiryFrom: null, expiryTo: null,
          sort: 'publishedDesc' as const, page: 1, perPage: 50,
        };
        const scoped = await reader.querySupplier([supplier], (connection, source) => {
          assert.ok(source?.includes('read_parquet'));
          return queryContractPage(connection, { ...search, source }, untimedRead, 'page');
        });
        assert.equal(scoped.rows.length, 29);
        assert.equal(scoped.total, 29);
        assert.equal(scoped.hasNext, false);
        assert.ok(requested.some((key) => manifest.datasets.fornecedor.some((file) => key === file.path)));
        assert.ok(requested.filter((key) => manifest.datasets.vigentes.some((file) => key === file.path)).length === 1);

        unblock();
        assert.equal(await refresh, true);
        const ordinary = await reader.query((connection) => queryContractPage(connection, search, untimedRead, 'page'));
        assert.deepEqual(scoped, ordinary);
      } finally {
        unblock();
        await refresh;
      }
    });
  });
});

test('a API de busca entrega a página publicada com favoritos enquanto o acervo ainda está sendo copiado', async (t) => {
  await withTempDirectory(async (root) => {
    const { storage, objects } = createMemoryStorage();
    const municipal = Array.from({ length: 55 }, (_, index) => sampleContract(index + 1,
      index === 16 ? { contractObject: 'Serviço de dedetização' } : {}));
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
    await storage.putObject(MANIFEST_KEY, serializeManifest({ ...manifest, initialPage: undefined }), 'application/json');
    const repair = await publishWith(storage, join(root, 'gravador'), 2, async () => {});
    assert.ok(repair);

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
    const logs: Array<Record<string, unknown>> = [];
    const logger = createCollectorLogger('info', (line) => logs.push(JSON.parse(line)));
    await withReader(delayedStorage, join(root, 'leitor'), async (reader) => {
      const searchResponses = [
        { rows: [{ ord: '1', frases: [' dedetizacao '] }] },
        { rows: [{ trecho: 'Serviço de dedetização' }] },
      ];
      const db = {
        select: () => ({ from: () => ({ where: async () => [{ key: municipal[0]!.pncpControlNumber }] }) }),
        execute: async () => {
          const result = searchResponses.shift();
          assert.ok(result);
          return result;
        },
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
      const openingTiming = createServerTiming();
      const opening = searchContracts(context, requester, filters, openingTiming.measure, 'page');
      await copyStarted;
      let initial: Awaited<ReturnType<typeof searchContracts>>;
      try {
        assert.equal(reader.status().ready, false);
        initial = await opening;
        const header = openingTiming.header('contracts');
        t.diagnostic(`Primeira página com a cópia bloqueada: ${Math.round(performance.now() - startedAt)} ms (${header})`);
        assert.match(header, /\binitial_page;dur=/);
        assert.doesNotMatch(header, /\bduckdb(?:_queue)?;dur=/);
        assert.ok(logs.some((event) => event['path'] === 'initial_page' && event['revision'] === repair.revision && event['sphere'] === 'M'));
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
      const secondTiming = createServerTiming();
      const second = await searchContracts(context, requester, { ...filters, page: 2 }, secondTiming.measure, 'page');
      assert.equal(second.items.length, 25);
      assert.equal(second.items[0]?.pncpControlNumber, municipal[30]!.pncpControlNumber);
      assert.match(secondTiming.header('contracts'), /\bduckdb;dur=/);

      const keywordsTiming = createServerTiming();
      const keywords = await searchContracts(context, requester, {
        ...filters, criteria: { ...filters.criteria, terms: ['dedetização'] },
      }, keywordsTiming.measure, 'page');
      assert.deepEqual(keywords.items.map((item) => item.pncpControlNumber), [municipal[16]!.pncpControlNumber]);
      assert.match(keywordsTiming.header('contracts'), /\bduckdb;dur=/);
      assert.ok(logs.some((event) => event['path'] === 'duckdb' && event['reason'] === 'incompatible_query'));
      t.diagnostic(`Segunda página: ${secondTiming.header('contracts')}. Palavras-chave: ${keywordsTiming.header('contracts')}`);
    }, { logger });
  });
});

test('o leitor adota a revisão reparada sem baixar de novo os arquivos', async () => {
  await withTempDirectory(async (root) => {
    const { storage, objects } = createMemoryStorage();
    const writerDirectory = join(root, 'gravador');
    await publishWith(storage, writerDirectory, 1, async (writer) => void (await writer.upsert([sampleContract(1)])));
    const manifest = parseManifest(objects.get(MANIFEST_KEY)!);
    await storage.putObject(MANIFEST_KEY, serializeManifest({ ...manifest, initialPage: undefined }), 'application/json');
    const downloads: string[] = [];
    const recordedStorage: ObjectStorage = {
      ...storage,
      async downloadToFile(key, path) {
        downloads.push(key);
        await storage.downloadToFile(key, path);
      },
    };
    const logs: Array<Record<string, unknown>> = [];
    const logger = createCollectorLogger('info', (line) => logs.push(JSON.parse(line)));
    await withReader(recordedStorage, join(root, 'leitor'), async (reader) => {
      assert.equal(await reader.refresh(), true);
      assert.ok(downloads.length > 0);
      assert.equal(await reader.readInitialPage('M'), undefined);
      assert.ok(logs.some((event) => event['path'] === 'duckdb' && event['reason'] === 'initial_page_unavailable'));

      const downloaded = downloads.length;
      const repair = await publishWith(storage, writerDirectory, 2, async () => {});
      assert.equal(await reader.refresh(), true);
      assert.equal(reader.status().revision, repair?.revision);
      assert.equal(downloads.length, downloaded);
      assert.deepEqual(await reader.readInitialPage('M'), manifest.initialPage?.spheres.M);
      assert.deepEqual(await reader.readInitialPage('E'), [], 'uma esfera sem contratos tem uma página válida');
      assert.equal(await count(reader, 'contratos'), 1);
    }, { logger });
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

test('fila: com uma conexão, a segunda busca espera a primeira; espera longa demais vira ContractStoreTimeoutError', async (t) => {
  await withTempDirectory(async (directory) => {
    const { storage } = createMemoryStorage();
    await withReader(
      storage,
      directory,
      async (reader) => {
        await reader.refresh();
        t.mock.timers.enable({ apis: ['setTimeout'] });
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
        await new Promise((resolve) => setImmediate(resolve));
        assert.deepEqual(order, ['primeira começou'], 'a segunda está na fila');
        releaseFirst();
        await Promise.all([first, second]);
        assert.deepEqual(order, ['primeira começou', 'primeira terminou', 'segunda começou']);

        // Quem ocupa a conexão também tem prazo. Avance o relógio só após a primeira consulta começar.
        let releaseHolder = () => {};
        const holder = reader.query(
          () =>
            new Promise<void>((resolve) => {
              releaseHolder = resolve;
            }),
        );
        await new Promise((resolve) => setImmediate(resolve));
        const holderTimeout = assert.rejects(holder, ContractStoreTimeoutError);
        const queueTimeout = assert.rejects(reader.query(async () => assert.fail('não deve sair da fila')), ContractStoreTimeoutError);
        t.mock.timers.tick(201);
        releaseHolder();
        await Promise.all([holderTimeout, queueTimeout]);
        t.mock.timers.reset();
        assert.equal(await count(reader, 'contratos'), 0, 'a conexão continua utilizável');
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
