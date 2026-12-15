import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { crc32, gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { readManifest } from '../contractStore/manifest';
import { ContractStoreReader } from '../contractStore/reader';
import { publishWith, sampleContract, withTempDirectory } from '../contractStore/storeTestSupport';
import { tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { readSearchCoverage } from '../services/searchCoverage';
import { getContractDetail } from '../services/contractDetail';
import { closeLocalTestDatabase, createTestCollectorContext, databaseTestsSkipReason, withRollback } from './dbTestSupport';
import { readMunicipalProgress, REFRESH_OPERATION } from './municipalProgress';
import { runDueMunicipalRefresh } from './municipalRefresh';
import { readMunicipalHistoryQueue, runMunicipalHistory } from './municipalRuns';
import { parseMunicipalRefresh } from './municipalSchedule';
import { mapMunicipalContract, municipalWindowKey, parseMunicipalWindow } from './municipalSources';

/** ZIP sem compressão com uma única tabela, sem depender de arquivos externos. */
function zipTable(filename: string, contents: string): Buffer {
  const name = Buffer.from(filename);
  const data = Buffer.from(contents);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc32(data), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50, 0);
  directory.writeUInt16LE(20, 4);
  local.copy(directory, 6, 4, 30);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, directory, name, end]);
}

describe('atualização versionada da fonte municipal', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('confirma a janela de contratos duplicados sem publicar outro Parquet', async (t) => {
    await withTempDirectory(async (directory) => withRollback(async (db) => {
      const { storage, objects } = createMemoryStorage();
      const window = parseMunicipalWindow('tce-ma:2107308:2025');
      const original = sampleContract(1, { contractYear: window.year, cityIbgeCode: window.municipality.code, state: 'MA' });
      const now = () => new Date('2026-12-06T12:00:00Z');
      await publishWith(storage, directory, 1, async (writer) => void (await writer.upsert([original])), {
        now, today: '2026-12-06',
      });
      const before = await readManifest(storage);
      assert.ok(before);

      t.mock.method(globalThis, 'fetch', async () => Response.json({
        content: [{
          id: '24206570-1c7e-4acf-a666-33b832fc1e9a',
          enteIdEnvio: 2107308, anoContrato: 2025, numeroContrato: '1/2025',
          objeto: 'Contrato também publicado no PNCP', idContratoPncp: original.pncpControlNumber,
        }],
        totalElements: 1, totalPages: 1, number: 0, size: 100, numberOfElements: 1,
      }));
      const context = createTestCollectorContext(db, {
        storage, contractWorkDirectory: directory, now, contractsFetch: () => { throw new Error('PNCP fora do teste'); },
      });
      const outcome = await runMunicipalHistory(context, window, 'contracts');
      assert.ok(!outcome.skipped && outcome.details['completed'] === true, JSON.stringify(outcome));
      assert.equal(outcome.details['pncpDuplicates'], 1);
      assert.equal(outcome.newCount, 0);
      assert.equal((await readManifest(storage))?.revision, before.revision);
      const source = [...objects].find(([key]) => key.includes('tce-ma'));
      assert.ok(source);
      const archived = JSON.parse(gunzipSync(source[1]).toString('utf8').trim());
      assert.equal(archived.record.contratoPncpCorrespondente, original.pncpControlNumber);
    }));
  });

  test('retoma após carga inicial, confirma 304 e preserva o marco quando o R2 falha', async (t) => {
    await withTempDirectory(async (directory) => withRollback(async (db) => {
      let now = new Date();
      const queue = parseMunicipalRefresh('tce-rs:4305702:2025:45601@60', now);
      const window = queue[0]!.window;
      let version = 'v1';
      let archiveFailure = false;
      let sourceFailure = false;
      let zipDownloads = 0;
      const { storage, objects } = createMemoryStorage((key) => archiveFailure && key.includes('tce-rs'));
      t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
        assert.equal(new URL(input).hostname, 'dados.tce.rs.gov.br');
        if (input.endsWith('orgaos_auditados_rs.csv')) {
          return new Response('CD_ORGAO,ESFERA,CD_MUNICIPIO_IBGE,CNPJ\n45601,MUNICIPAL,4305702,12345678000195\n');
        }
        const notice = input.includes('/licitacao/');
        if (sourceFailure && notice) return new Response(null, { status: 503 });
        const etag = `"${version}"`;
        if (new Headers(init.headers).get('if-none-match') === etag) return new Response(null, { status: 304 });
        zipDownloads += 1;
        const csv = notice
          ? `CD_ORGAO,ANO_LICITACAO,NR_LICITACAO,CD_TIPO_MODALIDADE,DS_OBJETO\n45601,2025,848484,1,Edital ${version}\n`
          : `CD_ORGAO,ANO_CONTRATO,NR_CONTRATO,TP_INSTRUMENTO,DS_OBJETO,VL_CONTRATO,ANO_LICITACAO,NR_LICITACAO,CD_TIPO_MODALIDADE\n45601,2025,848484,C,Contrato ${version},100,2025,848484,1\n`;
        return new Response(new Uint8Array(zipTable(notice ? 'licitacao.csv' : 'contrato.csv', csv)), { headers: { etag } });
      });
      const context = createTestCollectorContext(db, {
        contractsFetch: () => { throw new Error('PNCP fora do teste'); },
        now: () => now, storage, contractWorkDirectory: directory,
      });
      context.config.municipalRefresh = queue;
      const repeat = () => runDueMunicipalRefresh(context, now.getTime() + 15 * 60_000);
      const progress = () => readMunicipalProgress(db, { windows: [municipalWindowKey(window)], operation: REFRESH_OPERATION });
      const manifest = () => readManifest(storage);
      const notices = () => db.select({ description: tenderNotices.procurementObject }).from(tenderNotices)
        .innerJoin(tenderNoticeSourceRefs, eq(tenderNoticeSourceRefs.noticeId, tenderNotices.id))
        .where(eq(tenderNoticeSourceRefs.source, 'tce-rs'));
      const advance = () => { now = new Date(now.getTime() + 2 * 60 * 60_000); };

      await runMunicipalHistory(context, window, 'notices');
      await runMunicipalHistory(context, window, 'contracts');
      assert.ok((await readMunicipalHistoryQueue(context, [window])).every((item) => item.confirmed));
      assert.equal((await progress()).confirmed.length, 0);
      const initialRevision = (await manifest())?.revision;
      const initialObjects = objects.size;
      assert.ok(initialRevision);
      assert.deepEqual(await repeat(), { attempted: 2, failed: 0 });
      assert.equal(zipDownloads, 2);
      assert.equal(objects.size, initialObjects);
      assert.deepEqual(await repeat(), { attempted: 0, failed: 0 });

      advance();
      assert.deepEqual(await repeat(), { attempted: 2, failed: 0 });
      assert.equal(zipDownloads, 2);
      assert.equal(objects.size, initialObjects);
      assert.equal((await manifest())?.revision, initialRevision);
      assert.ok((await progress()).confirmed.every(({ details }) => details['unchangedVersion'] === true && details['sourceRecords'] === 1));

      advance();
      version = 'v2';
      archiveFailure = true;
      assert.deepEqual(await repeat(), { attempted: 2, failed: 2 });
      assert.deepEqual(await notices(), [{ description: 'Edital v1' }]);
      assert.equal((await manifest())?.revision, initialRevision);
      assert.ok((await progress()).confirmed.every(({ details }) => (details['sourceVersion'] as { etag: string }).etag === '"v1"'));

      advance();
      archiveFailure = false;
      assert.deepEqual(await repeat(), { attempted: 2, failed: 0 });
      assert.deepEqual(await notices(), [{ description: 'Edital v2' }]);
      assert.notEqual((await manifest())?.revision, initialRevision);
      const contract = mapMunicipalContract(window, {
        ANO_CONTRATO: '2025', NR_CONTRATO: '848484', TP_INSTRUMENTO: 'C', DS_OBJETO: 'Contrato v2',
      });
      assert.ok(contract);
      const reader = await ContractStoreReader.create({ storage, directory: join(directory, 'leitura'), logger: context.logger });
      try {
        await reader.refresh();
        const detail = await getContractDetail({ db, contractStore: reader, now: () => now }, { userId: 0, accountId: 0 }, contract.pncpControlNumber);
        assert.equal(detail.contractObject, 'Contrato v2');
        assert.ok(detail.originNoticeId);
        assert.equal(detail.purchaseControlNumber, null);
        assert.equal(detail.originPncpLink, null);
      } finally {
        await reader.close();
      }
      assert.ok((await progress()).confirmed.every(({ details }) => (details['sourceVersion'] as { etag: string }).etag === '"v2"'));

      advance();
      sourceFailure = true;
      assert.deepEqual(await repeat(), { attempted: 2, failed: 1 });
      const scope = { sphere: 'M', municipalities: [window.municipality.code], year: window.year } as const;
      const noticeCoverage = await readSearchCoverage(db, { ...scope, dataset: 'notices' }, now);
      const contractCoverage = await readSearchCoverage(db, { ...scope, dataset: 'contracts' }, now);
      assert.equal(noticeCoverage.sources.find(({ id }) => id === 'tce-rs')?.status, 'unavailable');
      assert.equal(contractCoverage.sources.find(({ id }) => id === 'tce-rs')?.status, 'partial');
      assert.ok(noticeCoverage.sources.find(({ id }) => id === 'tce-rs')?.confirmedAt);
    }));
  });

  test('grava e revisa mais de um lote de editais sem recriar IDs após a carga local', async (t) => {
    await withRollback(async (db) => {
      const [item] = parseMunicipalRefresh('tce-pr:4100103:2022@10080', new Date());
      const window = item!.window;
      const { storage } = createMemoryStorage();
      let revision = 1;
      t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
        assert.equal(input, 'https://pit.tce.pr.gov.br/Arquivos/2022/2022_410010_Licitacao.zip');
        const etag = `"v${revision}"`;
        if (new Headers(init.headers).get('if-none-match') === etag) return new Response(null, { status: 304 });
        const rows = Array.from({ length: 501 }, (_, index) => {
          const version = index < 500 ? revision : 1;
          return `<Licitacao cdIBGE="410010" nrAnoLicitacao="2022" idPessoa="42" idLicitacao="${index + 1}" nrLicitacao="${index + 1}" dsObjeto="Objeto ${version}" dtEdital="2022-01-0${version}T00:00:00"/>`;
        });
        const zip = zipTable('2022_410010_Licitacao.xml', `<root>${rows.join('')}</root>`);
        const prefix = zip.subarray(0, 65_536);
        const range = new Headers(init.headers).get('range');
        if (range === 'bytes=0-65535') {
          return new Response(new Uint8Array(prefix), {
            status: 206, headers: { etag, 'content-range': `bytes 0-${prefix.length - 1}/${zip.length}` },
          });
        }
        const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
        assert.ok(match);
        const [, start, end] = match;
        assert.equal(Number(start), prefix.length);
        assert.equal(new Headers(init.headers).get('if-range'), etag);
        return new Response(new Uint8Array(zip.subarray(Number(start), Number(end) + 1)), {
          status: 206, headers: { etag, 'content-range': `bytes ${start}-${end}/${zip.length}` },
        });
      });
      const context = createTestCollectorContext(db, {
        contractsFetch: () => { throw new Error('PNCP fora do teste'); }, storage,
      });
      const read = () => db.select({ id: tenderNotices.id, title: tenderNotices.procurementObject, date: tenderNoticeSourceRefs.sourceDate,
        nativeId: tenderNoticeSourceRefs.nativeId }).from(tenderNoticeSourceRefs)
        .innerJoin(tenderNotices, eq(tenderNoticeSourceRefs.noticeId, tenderNotices.id))
        .where(eq(tenderNoticeSourceRefs.source, 'tce-pr')).orderBy(tenderNotices.id);

      const start = Date.now();
      const initial = await runMunicipalHistory(context, window, 'notices');
      assert.ok(!initial.skipped && initial.details['completed'] === true, JSON.stringify(initial));
      assert.equal(initial.newCount, 501);
      const before = await read();
      assert.equal(before.length, 501);
      assert.equal(new Set(before.map(({ id }) => id)).size, 501);
      revision = 2;
      const updated = await runMunicipalHistory(context, window, 'notices', Infinity, { cadenceMinutes: 10_080, version: { etag: '"v1"' } });
      assert.ok(!updated.skipped && updated.details['completed'] === true, JSON.stringify(updated));
      assert.equal(updated.newCount, 0);
      assert.equal(updated.updatedCount, 500);
      const afterUpdate = await read();
      assert.deepEqual(afterUpdate.map(({ id, nativeId }) => ({ id, nativeId })), before.map(({ id, nativeId }) => ({ id, nativeId })));
      assert.equal(afterUpdate.filter(({ title, date }) => title === 'Objeto 2' && date === '2022-01-02').length, 500);
      const unchanged = await runMunicipalHistory(context, window, 'notices', Infinity, { cadenceMinutes: 10_080, version: { etag: '"v2"' }, records: 501 });
      assert.ok(!unchanged.skipped && unchanged.details['unchangedVersion'] === true);
      assert.equal(unchanged.updatedCount, 0);
      t.diagnostic(`501 novos editais, 500 revisões e resposta 304 em ${Date.now() - start} ms no PostgreSQL isolado.`);
    });
  });

  test('o cron aproveita a cadência da última carga local em fonte sem versão HTTP', async (t) => {
    await withRollback(async (db) => {
      let now = new Date();
      const queue = parseMunicipalRefresh('tce-ma:2107308:2022@60', now);
      const window = queue[0]!.window;
      const { storage } = createMemoryStorage();
      let requests = 0;
      t.mock.method(globalThis, 'fetch', async () => {
        requests += 1;
        return Response.json({ content: [], totalElements: 0, totalPages: 0, number: 0, numberOfElements: 0, size: 100 });
      });
      const context = createTestCollectorContext(db, {
        contractsFetch: () => { throw new Error('PNCP fora do teste'); }, storage, now: () => now,
      });
      context.config.municipalRefresh = queue;
      for (const dataset of ['notices', 'contracts'] as const) {
        const history = await runMunicipalHistory(context, window, dataset);
        assert.ok(!history.skipped && history.details['completed'] === true);
      }
      assert.deepEqual(await runDueMunicipalRefresh(context, now.getTime() + 60_000), { attempted: 0, failed: 0 });
      assert.equal(requests, 2);
      now = new Date(now.getTime() + 120 * 60_000);
      assert.deepEqual(await runDueMunicipalRefresh(context, now.getTime() + 60_000), { attempted: 2, failed: 0 });
      assert.equal(requests, 4);
    });
  });
});
