import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import {
  municipalFileKey, municipalImportSchema, readMunicipalCatalog,
} from '../contractStore/municipalRecords';
import { openTestContractStore, publishWith, sampleContract, withTempDirectory } from '../contractStore/storeTestSupport';
import { contractRoutes } from '../routes/contracts';
import { tendersApiDepsFromPool } from '../routes/deps';
import { readContractSearchRequest } from '../routes/requestReaders';
import { getContractDetail } from '../services/contractDetail';
import { searchContracts } from '../services/contractSearch';
import { isOfficialDocumentUrl } from '../services/officialDocuments';
import type { TendersDb } from './database';
import { mapDomScContract } from './domScRecord';
import { ingestMunicipalRecords } from './municipalRecordIngest';

async function pilotInputs() {
  const fixture = await readFile(join(__dirname, '../../scripts/fixtures/dom-sc-sao-pedro-de-alcantara.json'), 'utf8');
  const { domSc, ...record } = municipalImportSchema.parse(JSON.parse(fixture)).records[0]!;
  assert.ok(domSc);
  const row = mapDomScContract(domSc, record);
  assert.ok(row);
  return { domSc, record, row };
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const noRows = () => Object.assign(Promise.resolve([]), { limit: async () => [] });
const emptyDb = { select: () => ({ from: () => ({ where: noRows, leftJoin: () => ({ where: noRows }) }) }) } as unknown as TendersDb;

test('piloto do DOM/SC pesquisa o instrumento correto e entrega os PDFs do acervo', async () => {
  const { record, row } = await pilotInputs();
  const sameNumber = sampleContract(237, {
    agencyCnpj: row.agencyCnpj, cityIbgeCode: row.cityIbgeCode, state: 'SC', contractYear: 2025, contractNumber: '237/2025',
  });
  const wrongMunicipality = sampleContract(254, { contractYear: 2025, contractNumber: row.contractNumber, processNumber: '181/2025' });
  const store = await openTestContractStore([row, sameNumber, wrongMunicipality], { today: '2026-12-17' });
  const pool = new Pool({ host: '127.0.0.1', port: 1 });
  const live = process.env['TENDERS_DOM_SC_LIVE_TEST'] === '1';
  let requests = 0;
  let failExtract = true;
  const secondAmendment = record.terms.find(({ id }) => id === 'dom-sc:9055527');
  assert.ok(secondAmendment);
  const delayedFile = secondAmendment.files.find(({ typeName }) => typeName === 'Extrato');
  assert.ok(delayedFile?.url);
  const fixtureFiles = [...record.files, ...record.originFiles, ...record.terms.flatMap(({ files }) => files)];
  assert.equal(fixtureFiles.length, 12);
  const testBytes = new Map(fixtureFiles.map((file) => [file.url, Buffer.from(`%PDF-1.5\n% ${file.title}\n`)]));
  for (const file of fixtureFiles) {
    assert.ok(file.url && isOfficialDocumentUrl(file.url));
    if (!live) file.expectedDigest = sha256(testBytes.get(file.url)!);
  }
  const fetcher: typeof fetch = async (url, options) => {
    if (testBytes.has(String(url))) requests += 1;
    if (failExtract && String(url) === delayedFile.url) return new Response(null, { status: 503 });
    if (live) return fetch(url, options);
    const bytes = testBytes.get(String(url));
    return bytes ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
  };

  try {
    const { storage } = store;
    const partial = await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [record], { fetcher });
    assert.equal(partial.archived, fixtureFiles.length - 1);
    assert.equal(partial.failures, 1);
    assert.equal(requests, fixtureFiles.length);
    failExtract = false;
    const resumed = await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [record], { fetcher });
    assert.equal(resumed.archived, 1);
    assert.equal(resumed.failures, 0);
    assert.equal(requests, fixtureFiles.length + 1);
    const repeated = await ingestMunicipalRecords(storage, resumed.catalog, [record], { fetcher });
    assert.equal(repeated.catalog.revision, resumed.catalog.revision);
    assert.equal(requests, fixtureFiles.length + 1);
    assert.equal((await storage.listKeys(municipalFileKey(''))).length, fixtureFiles.length);

    const context = { db: emptyDb, contractStore: store.reader, userFiles: storage, now: () => new Date('2026-12-17T12:00:00Z') };
    const requester = { accountId: 1, userId: 2 };
    async function matchingKeys(text: string, city = '4217253', additionalFilters: Record<string, string> = {}) {
      const { filters } = readContractSearchRequest({ q: text, municipalityCode: city, sphere: 'M', includeClosed: 'true', ...additionalFilters });
      return (await searchContracts(context, requester, filters)).items.map((item) => item.pncpControlNumber);
    }
    assert.deepEqual(await matchingKeys('Pregão Presencial 237/2025'), [row.pncpControlNumber]);
    assert.deepEqual(await matchingKeys('Contrato 237/2025'), [sameNumber.pncpControlNumber]);
    assert.deepEqual(await matchingKeys('Contrato 254/2025', '4217253', { publishedFrom: '2025-12-12', publishedTo: '2025-12-12' }), [row.pncpControlNumber]);
    assert.deepEqual(await matchingKeys('Contrato 254/2025', '4217253', { publishedFrom: '2026-12-11' }), []);
    assert.deepEqual(await matchingKeys('Contrato 254/2025', '3550308'), [wrongMunicipality.pncpControlNumber]);
    assert.deepEqual(await matchingKeys('Processo 237/2025', '4217253', {
      state: 'SC', agencyCnpj: '01613101000109', supplierCnpj: '09599021000140', contractYear: '2025',
    }), [row.pncpControlNumber]);
    assert.deepEqual(await matchingKeys('Processo 237/2025', '4217253', { supplierCnpj: '11222333000181' }), []);
    assert.deepEqual(await matchingKeys('Processo 181/2025'), []);
    assert.deepEqual(await matchingKeys('Processo 181/2025', '3550308'), [wrongMunicipality.pncpControlNumber]);
    const detail = await getContractDetail(context, requester, row.pncpControlNumber);
    assert.equal(detail.purchaseControlNumber, '237/2025');
    assert.equal(detail.processNumber, '237/2025');
    assert.equal(detail.expiresOn, '2027-12-11');
    assert.deepEqual(detail.amendments?.map(({ id }) => id), [
      'dom-sc:7951752', 'dom-sc:8723263', 'dom-sc:8767489', 'dom-sc:9055527',
    ]);
    const firstAmendment = detail.amendments?.find(({ id }) => id === 'dom-sc:8767489');
    assert.equal(firstAmendment?.reduction, 3800);
    assert.equal(firstAmendment?.valueBasis, 'mensal');
    const renewal = detail.amendments?.find(({ id }) => id === secondAmendment.id);
    assert.equal(renewal?.publishedAt, '2026-12-11');
    assert.equal(renewal?.periodValue, 295356.04);
    assert.equal(detail.archivedOriginFiles, true);

    const app = express();
    app.use('/contracts', contractRoutes(tendersApiDepsFromPool(pool, store.reader, storage, null)));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((done, fail) => { server.once('listening', done); server.once('error', fail); });
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const root = `http://127.0.0.1:${address.port}/contracts/${row.pncpControlNumber}`;
      const groups = [
        { path: '/files', files: record.files },
        { path: '/origin-notice/files', files: record.originFiles },
        ...record.terms.map((term) => ({ path: `/municipal-terms/${encodeURIComponent(term.id)}/files`, files: term.files })),
      ];
      for (const group of groups) {
        const response = await fetch(root + group.path);
        assert.equal(response.status, 200);
        const { data } = await response.json() as { data: { downloadId: string; url?: unknown }[] };
        assert.deepEqual(data.map(({ downloadId }) => downloadId), group.files.map(({ expectedDigest }) => expectedDigest));
        for (const doc of data) {
          assert.equal(doc.url, undefined);
          const download = await fetch(`${root}${group.path}/${doc.downloadId}/download`);
          assert.equal(download.status, 200);
          assert.equal(download.headers.get('content-type'), 'application/pdf');
          assert.equal(sha256(new Uint8Array(await download.arrayBuffer())), doc.downloadId);
        }
      }
      const wrongKey = `http://127.0.0.1:${address.port}/contracts/${encodeURIComponent(wrongMunicipality.pncpControlNumber)}`;
      const termDownload = (termId: string) => `/municipal-terms/${encodeURIComponent(termId)}/files/${delayedFile.expectedDigest}/download`;
      assert.equal((await fetch(wrongKey + termDownload(secondAmendment.id))).status, 404);
      assert.equal((await fetch(root + termDownload('dom-sc:8723263'))).status, 404);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  } finally {
    await Promise.all([store.close(), pool.end()]);
  }
});

test('a conciliação do DOM/SC sinaliza controles oficiais ambíguos e exige a cidade correspondente', async () => {
  const { domSc, record, row } = await pilotInputs();
  assert.equal(mapDomScContract({ ...domSc, cityIbgeCode: '3550308' }, record), null);
  const contractParts = { ...row, initialValue: '500.00', globalValue: '500.00' };
  const first = '01613101000109-2-000010/2025';
  const second = '01613101000109-2-000011/2025';
  const local = { ...contractParts, contractNumber: '255/2025', pncpControlNumber: `municipal-${'a'.repeat(40)}` };
  const store = await openTestContractStore([]);
  try {
    await withTempDirectory(async (directory) => {
      await publishWith(store.storage, join(directory, 'first'), 2, async (writer) => {
        await writer.upsert([{ ...contractParts, pncpControlNumber: first }, { ...contractParts, pncpControlNumber: second }, local]);
      });
      await publishWith(store.storage, join(directory, 'second'), 3, async (writer) => {
        const pending = new Set<string>();
        const ambiguous = await writer.findMunicipalContractMatches([{ row: contractParts, officialControlNumber: null }], { ambiguous: pending });
        assert.equal(ambiguous.size, 0);
        assert.deepEqual([...pending], [row.pncpControlNumber]);
        const confirmed = await writer.findMunicipalContractMatches([{ row: contractParts, officialControlNumber: first }]);
        assert.equal(confirmed.get(row.pncpControlNumber), first);
        const different = await writer.findMunicipalContractMatches([{ row: { ...contractParts, cityIbgeCode: '4205407' }, officialControlNumber: first }]);
        assert.equal(different.size, 0);
        const municipal = await writer.findMunicipalContractMatches([{
          row: { ...contractParts, contractNumber: local.contractNumber }, officialControlNumber: null,
        }], { includeMunicipal: true });
        assert.equal(municipal.get(row.pncpControlNumber), local.pncpControlNumber);
      });
    });
  } finally {
    await store.close();
  }
});
