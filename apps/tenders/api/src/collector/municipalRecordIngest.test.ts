import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import express from 'express';
import { Pool } from 'pg';
import {
  MUNICIPAL_RECORDS_KEY, municipalFilesFor, readMunicipalCatalog, type MunicipalRecordInput,
} from '../contractStore/municipalRecords';
import { openTestContractStore, sampleContract, withTempDirectory } from '../contractStore/storeTestSupport';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { contractRoutes } from '../routes/contracts';
import { tendersApiDepsFromPool } from '../routes/deps';
import { mergeMunicipalAmendments } from '../services/contractDetail';
import { parseCliArgs } from './cli';
import { ingestMunicipalRecords, matchesMunicipalIdentity } from './municipalRecordIngest';
import { pncpMunicipalTerm } from './municipalRecordRuns';
import { servedPncpUrl } from '../pncpEndpoints';

const contract = sampleContract(12);
const source = 'https://pncp.gov.br/app/contratos/00394460005887/2026/12';
const fileUrl = 'https://pncp.gov.br/api/pncp/v1/orgaos/00394460005887/contratos/2026/12/termos/1/arquivos/1';
const pdf = Buffer.from('%PDF-1.5\n% original de teste\n');
const digest = createHash('sha256').update(pdf).digest('hex');
const input: MunicipalRecordInput = {
  contractKey: contract.pncpControlNumber, supplierCnpj: contract.supplierDocument!, agencyCnpj: contract.agencyCnpj!,
  contractNumber: contract.contractNumber!, year: contract.contractYear, sources: [source],
  files: [], originFiles: [],
  terms: [{
    id: 'local:1', pncpSequence: 1, kind: 'aditivo', label: 'Aditivo', number: '01/2026',
    signedAt: '2026-02-01', reduction: '157.98', valueBasis: 'mensal', verified: true, sources: [source],
    files: [{ title: 'Aditivo 1.pdf', url: fileUrl }],
  }],
};

test('reimportar o lote reaproveita a cópia e mantém a correção documental do valor', async () => {
  const { storage } = createMemoryStorage();
  const fetcher: typeof fetch = async (url) => {
    assert.equal(url, servedPncpUrl(fileUrl));
    return new Response(pdf);
  };
  const first = await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [input], { fetcher });
  assert.equal(first.archived, 1);
  assert.equal(first.failedRecords.size, 0);
  const fromPortal = pncpMunicipalTerm({
    sequencialTermoContrato: 1, tipoTermoContratoNome: 'Aditivo', numeroTermoContrato: '1',
    dataAssinatura: '2026-02-02', valorAcrescido: 800,
  }, source)!;
  const second = await ingestMunicipalRecords(storage, first.catalog, [{ ...input, terms: [fromPortal] }], { fetcher });
  assert.equal(second.archived, 0);
  const record = second.catalog.records[0]!;
  assert.equal(record.terms.length, 1);
  const view = mergeMunicipalAmendments([{
    sequence: 1, type: 'Aditivo', number: '1', signedAt: '2026-02-02', endDate: null, addedValue: 800, changesTerm: false,
  }], record);
  assert.equal(view[0]?.reduction, 157.98);
  assert.equal(view[0]?.valueBasis, 'mensal');
  assert.equal(view[0]?.addedValue, null);
  assert.equal(view[0]?.signedAt, '2026-02-01');
  assert.equal(municipalFilesFor(record, { termId: 'local:1' })[0]?.digest, digest);
  const repeated = await ingestMunicipalRecords(storage, second.catalog, [input], { fetcher });
  assert.equal(repeated.archived, 0);
  assert.equal(repeated.catalog.records[0]?.terms.length, 1);
  assert.ok(await storage.getObject(MUNICIPAL_RECORDS_KEY));
});

test('arquivo de outra sequência e cópia local com hash divergente ficam sem vínculo', async () => {
  await withTempDirectory(async (directory) => {
    const file = 'original.pdf';
    await writeFile(join(directory, file), pdf);
    const { storage } = createMemoryStorage();
    const result = await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [{
      ...input, terms: [{ ...input.terms[0]!, files: [
        { title: 'Outra sequência', url: fileUrl.replace('/termos/1/', '/termos/2/') },
        { title: 'Exige conferência', url: 'https://portal.tce.rs.gov.br/app/silicon-download/documento_contrato/5115466' },
        { title: 'Arquivo divergente', localFile: file, expectedDigest: '0'.repeat(64) },
        { title: 'Arquivo conferido', localFile: file, expectedDigest: digest },
      ] }],
    }], { fetcher: async () => assert.fail('Endereço de outro termo não deve ser consultado.'), localDirectory: directory });
    assert.equal(result.failures, 2);
    assert.equal(result.pendingReview, 1);
    assert.equal(result.archived, 1);
    assert.deepEqual(municipalFilesFor(result.catalog.records[0], { pncpSequence: 1 }).map((entry) => entry.name), ['Arquivo conferido.pdf']);
  });
});

test('dois termos com a mesma numeração e datas distintas mantêm seus vínculos', async () => {
  const { storage } = createMemoryStorage();
  const term = input.terms[0]!;
  const result = await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [{ ...input, terms: [
    { ...term, files: [] }, { ...term, id: 'tce:2', signedAt: '2026-05-11', pncpSequence: 2, files: [] },
  ] }]);
  assert.deepEqual(result.catalog.records[0]?.terms.map((entry) => entry.id), ['local:1', 'tce:2']);
});

test('download municipal funciona sem a origem e valida o termo do anexo', async () => {
  const store = await openTestContractStore([contract]);
  const { storage } = createMemoryStorage();
  const pool = new Pool({ host: '127.0.0.1', port: 1 });
  try {
    await ingestMunicipalRecords(storage, await readMunicipalCatalog(storage), [input], { fetcher: async () => new Response(pdf) });
    const app = express();
    const deps = tendersApiDepsFromPool(pool, store.reader, storage, null);
    app.use('/contracts', contractRoutes(deps));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((done, fail) => { server.once('listening', done); server.once('error', fail); });
    try {
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const root = `http://127.0.0.1:${address.port}/contracts/${encodeURIComponent(contract.pncpControlNumber)}`;
      const scope = `${root}/municipal-terms/local:1/files`;
      const documents = await (await fetch(scope)).json() as { data: Array<{ downloadId: string; url?: string }> };
      assert.equal(documents.data[0]?.downloadId, digest);
      assert.equal(documents.data[0]?.url, undefined);
      const response = await fetch(`${scope}/${digest}/download`);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'application/pdf');
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), pdf);
      assert.equal((await fetch(`${root}/municipal-terms/local:2/files/${digest}/download`)).status, 404);
      assert.equal((await fetch(`${root}/files/${digest}/download`)).status, 404);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    }
  } finally {
    await Promise.all([store.close(), pool.end()]);
  }
});

test('o lote exige a mesma esfera, órgão, exercício e fornecedor do contrato publicado', () => {
  const identity = {
    contractKey: contract.pncpControlNumber, sphere: 'M', supplierCnpj: contract.supplierDocument,
    agencyCnpj: contract.agencyCnpj, year: contract.contractYear, contractNumber: contract.contractNumber,
  };
  assert.ok(matchesMunicipalIdentity(input, identity));
  assert.equal(matchesMunicipalIdentity(input, { ...identity, sphere: 'E' }), false);
  assert.equal(matchesMunicipalIdentity(input, { ...identity, agencyCnpj: '11111111000111' }), false);
  assert.equal(matchesMunicipalIdentity(input, { ...identity, supplierCnpj: '11111111000111' }), false);
  assert.equal(matchesMunicipalIdentity(input, { ...identity, year: 2025 }), false);
  assert.equal(matchesMunicipalIdentity(input, { ...identity, contractNumber: '13/2026' }), false);
  assert.deepEqual(parseCliArgs(['municipal-records-import', '--input', 'lote.json']), {
    name: 'municipal-records-import', input: 'lote.json', maxMinutes: 15,
  });
});
