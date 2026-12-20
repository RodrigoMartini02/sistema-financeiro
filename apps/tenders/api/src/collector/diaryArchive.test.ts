import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import express from 'express';
import { Pool } from 'pg';
import { diaryArchiveOf, DIARY_ORIGINALS, DIARY_WORK, publishDiaryNoticeFiles, readDiaryNoticeFiles, storedOfficialFileSchema } from '../contractStore/diaryArchives';
import { publishMunicipalCatalog, readMunicipalCatalog } from '../contractStore/municipalRecords';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { openTestContractStore, publishWith, simplePhrases, withTempDirectory } from '../contractStore/storeTestSupport';
import { phraseContractCriteria } from '../contractStore/criteria';
import { queryContractPage } from '../contractStore/queries';
import { contractDocumentMatches } from '../services/contractDiarySearch';
import { contractRoutes } from '../routes/contracts';
import { noticeRoutes } from '../routes/notices';
import type { TendersApiDeps } from '../routes/deps';
import { tendersApiDepsFromPool } from '../routes/deps';
import { readContractSearchRequest } from '../routes/requestReaders';
import { searchContracts } from '../services/contractSearch';
import type { TendersDb } from './database';
import { runDiaryArchiveCycle } from './diaryArchiveRuns';
import { diaryExitCode, diaryRunOptions } from './diaryArchiveCli';
import { diaryPdfPage, flushDiaryPdfContext, type DiaryEvidence, type DiaryPdfContext } from './diaryEvidence';
import { chooseDiaryContract, diaryAttachment, newDiaryContract, publishContractDiary, publishNoticeDiary } from './diaryPublication';
import { extractDomScDiary, readDiaryArchive } from './diaryRead';
import { payloadHash } from './mapping';
import type { CollectorContext } from './runs';

const hash = (body: Buffer) => createHash('sha256').update(body).digest('hex');

function zip(payload: unknown): Buffer {
  const name = Buffer.from('edicao.json');
  const data = Buffer.from(JSON.stringify(payload));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc32(data), 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const record = Buffer.alloc(46);
  record.writeUInt32LE(0x02014b50);
  record.writeUInt16LE(20, 4);
  local.copy(record, 6, 4, 30);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(record.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, record, name, end]);
}

function pdf(lines: string[]) {
  const text = `BT /F1 10 Tf 20 800 Td 14 TL ${lines.map((line) => `(${line}) Tj T*`).join(' ')} ET`;
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let output = '%PDF-1.4\n';
  const offsets = bodies.map((body, index) => {
    const offset = Buffer.byteLength(output);
    output += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((offset) =>
    offset.toString().padStart(10, '0') + ' 00000 n ').join('\n')}\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}

function memoryArchive() {
  const { storage, objects } = createMemoryStorage();
  storage.openObject = async (key) => objects.has(key) ? Readable.from([objects.get(key)!]) : null;
  return { storage, objects };
}

const contractLines = [
  'Prefeitura Municipal de Campo Grande',
  'EXTRATO DO CONTRATO N 254/2025',
  'CNPJ DO CONTRATANTE: 12345678000195',
  'CNPJ DO CONTRATADO: 98765432000198',
  'CONTRATADO: Empresa Exemplo',
  'OBJETO: Licenca de software de gestao',
];
const originalKey = (body: Buffer) => DIARY_ORIGINALS + 'diario-ms-2025/edicoes/' + hash(body) + '/2025-06-16-1.pdf';

test('valida caminho, formato, data e identidade do original', () => {
  const key = originalKey(pdf(contractLines));
  const file = diaryArchiveOf(key)!;
  assert.equal(file.state, 'MS');
  assert.equal(file.date, '2025-06-16');
  assert.equal(diaryArchiveOf(key.replace('-16-1.pdf', '-16.pdf'))?.date, '2025-06-16');
  const zipKey = DIARY_ORIGINALS + 'dom-sc-2021-01/' + 'a'.repeat(64) + '/dom-sc-publicacoes-2021-01-22.zip';
  assert.equal(diaryArchiveOf(zipKey)?.format, 'zip');
  assert.equal(diaryArchiveOf(zipKey)?.date, '2021-01-22');
  assert.equal(diaryArchiveOf(key.replace('originais/v1', 'arquivos-privados')), null);
  assert.equal(diaryArchiveOf(key.replace('2025-06-16', '2025-02-30')), null);
  assert.equal(storedOfficialFileSchema.safeParse({
    digest: 'a'.repeat(64), name: 'edicao.pdf', contentType: 'application/pdf', bytes: 50, archiveKey: key,
  }).success, false);
  assert.throws(() => diaryRunOptions(['--follow']), /--apply/);
});

test('ZIP reconhece coleções vazias de edições exclusivas e referências de anos diferentes', async () => {
  const payload = { autopublicacoes: [{
    codigo: 9055527, titulo: '2º TERMO ADITIVO AO CONTRATO Nº 254/2025',
    categoria: 'Contratos', data: '2026-12-17', municipio: 'São Pedro de Alcântara',
    entidade: 'Prefeitura Municipal de São Pedro de Alcântara',
    texto: '<p>Processo Administrativo Nº 181/2025</p><p>Objeto: Serviço de gestão</p>',
  }], edicoes_ordinarias_exclusivas: [[]] };
  const extraction = await extractDomScDiary(zip(payload));
  assert.equal(extraction.acts.length, 1);
  assert.equal(extraction.acts[0]?.kind, 'aditivo');
  assert.equal(extraction.acts[0]?.publishedAt, '2026-12-17');
  assert.equal(extraction.acts[0]?.cityCode, '4217253');
  assert.ok(extraction.acts[0]?.references.some((reference) => reference.kind === 'contrato' && reference.number === '254/2025'));
});

test('PDF arquivado é lido por página e gera um único contrato comprovado e reutiliza o original', async () => {
  const { storage, objects } = memoryArchive();
  const body = pdf(contractLines);
  const key = originalKey(body);
  const archive = diaryArchiveOf(key)!;
  objects.set(key, body);
  const extraction = await readDiaryArchive(storage, archive, AbortSignal.timeout(15_000));
  assert.equal(extraction.acts.length, 1);
  const act = extraction.acts[0]!;
  assert.equal(act.page, 1);
  assert.equal(act.cityCode, '5002704');
  assert.equal(act.agencyCnpj, '12345678000195');
  assert.equal(act.object, 'Licenca de software de gestao');
  const row = newDiaryContract(act)!;
  assert.ok(row.pncpControlNumber.startsWith('municipal-'));
  assert.equal(row.contractNumber, '254/2025');
  const stored = await publishContractDiary(storage, archive, body.length, act, row);
  assert.equal(stored?.files[0]?.archiveKey, key);
  assert.equal(stored?.files[0]?.digest, hash(body));
  assert.equal(objects.size, 1);
  const repeated = await publishContractDiary(storage, archive, body.length, act, row, stored!);
  assert.equal(repeated?.files.length, 1);
  await publishMunicipalCatalog(storage, [repeated!]);
  const catalogue = await readMunicipalCatalog(storage);
  assert.equal(catalogue.records[0]?.files[0]?.archiveKey, key);
  const file = await diaryAttachment(storage, archive, body.length, act, [])!;
  await publishDiaryNoticeFiles(storage, 10, [file!, file!]);
  await publishDiaryNoticeFiles(storage, 10, [file!]);
  assert.equal((await readDiaryNoticeFiles(storage, 10)).length, 1);
  assert.deepEqual(Buffer.from((await storage.getObject(key))!), body);
  objects.set(key, Buffer.from('cópia diferente'));
  await assert.rejects(readDiaryArchive(storage, archive, AbortSignal.timeout(15_000)), /SHA-256/);
});

test('página sem texto permanece pendente e pode ser retomada pelo leitor OCR', async () => {
  const { storage, objects } = memoryArchive();
  const body = pdf([]);
  const key = originalKey(body);
  const archive = diaryArchiveOf(key)!;
  objects.set(key, body);
  const pending = await readDiaryArchive(storage, archive, AbortSignal.timeout(15_000));
  assert.deepEqual(pending.unreadablePages, [1]);
  assert.equal(pending.acts.length, 0);
  const recovered = await readDiaryArchive(storage, archive, AbortSignal.timeout(15_000), async (_file, page) => {
    assert.equal(page, 1);
    return contractLines.join('\n');
  }, pending);
  assert.deepEqual(recovered.unreadablePages, []);
  assert.equal(recovered.acts.length, 1);
  assert.equal(newDiaryContract(recovered.acts[0]!)?.contractNumber, '254/2025');
});

test('não cria contrato usando o cabeçalho de outro órgão nem associa referências ambíguas', () => {
  const archive = diaryArchiveOf(originalKey(pdf(contractLines)))!;
  const acts: DiaryEvidence[] = [];
  diaryPdfPage(archive, 1, contractLines.join('\n'), (act) => acts.push(act));
  const act = acts[0]!;
  const base = {
    numero_controle_pncp: 'municipal-' + '1'.repeat(40), numero_contrato: '254', ano_contrato: 2025,
    orgao_cnpj: act.agencyCnpj, orgao_razao_social: act.agency, esfera: 'M', uf: act.state, municipio_ibge: act.cityCode,
    fornecedor_documento: act.supplierCnpj, link_fonte: null,
  };
  assert.equal(chooseDiaryContract(act, [{ ...base, orgao_cnpj: '11111111000111' }]), null);
  assert.equal(chooseDiaryContract(act, [base, { ...base, numero_controle_pncp: 'municipal-' + '2'.repeat(40) }]), null);
  assert.equal(chooseDiaryContract(act, [base])?.pncpControlNumber, base.numero_controle_pncp);
  assert.equal(newDiaryContract({ ...act, supplierCnpj: null })?.supplierDocument, null);
  assert.equal(newDiaryContract({ ...act, cityCode: null, agency: null }), null);
});

test('descobre novos objetos, confirma o processamento recuperável e preserva a fila de revisão', async () => {
  const { storage, objects } = memoryArchive();
  const context = { storage, logger: { warn() {} } } as unknown as CollectorContext;
  const options = diaryRunOptions(['--apply']);
  const body = zip({ autopublicacoes: [], edicoes_ordinarias_exclusivas: [] });
  const key = `${DIARY_ORIGINALS}dom-sc-2025-06/${hash(body)}/dom-sc-publicacoes-2025-06-16-id.zip`;
  objects.set(key, body);
  const initial = await runDiaryArchiveCycle(context, options, AbortSignal.timeout(10_000));
  assert.equal(initial.completed, 1);
  const repeated = await runDiaryArchiveCycle(context, options, AbortSignal.timeout(10_000));
  assert.equal(repeated.started, 0);
  const another = pdf(['Publicacao oficial sem uma referencia identificavel neste ensaio longo.']);
  objects.set(originalKey(another), another);
  const resumed = await runDiaryArchiveCycle(context, options, AbortSignal.timeout(10_000));
  assert.equal(resumed.confirmed, 1);
  assert.equal(resumed.reviewed, 1);
  const review = await runDiaryArchiveCycle(context, options, AbortSignal.timeout(10_000));
  assert.equal(review.started, 0);

  const legacy = `${DIARY_ORIGINALS}dom-sc-2021-01/${hash(body)}/dom-sc-publicacoes-2021-01-22.zip`;
  objects.set(legacy, body);
  objects.set(`${DIARY_WORK}progresso/${payloadHash(legacy)}.json`, Buffer.from(JSON.stringify({
    key: legacy, examined: 0, cursor: 0, incorporated: [], failures: {},
    reasons: ['Formato ou origem do arquivo ainda sem adaptador.'], retryAt: Date.now() + 86_400_000,
  })));
  const recognized = await runDiaryArchiveCycle(context, options, AbortSignal.timeout(10_000));
  assert.equal(recognized.started, 1);
  assert.equal(recognized.completed, 1);
});

test('mantém o órgão entre páginas, ignora índice e lê número agrupado de contrato do exercício anterior', () => {
  const archive = diaryArchiveOf(originalKey(pdf(contractLines)))!;
  const context: DiaryPdfContext = {};
  const acts: DiaryEvidence[] = [];
  const emit = (act: DiaryEvidence) => acts.push(act);
  diaryPdfPage(archive, 1, 'ÍNDICE\nPREFEITURA MUNICIPAL DE CAMPO GRANDE ............... 5\nEXTRATO DO CONTRATO 1/2025 ............... 6', emit, context);
  diaryPdfPage(archive, 5, 'PREFEITURA MUNICIPAL DE\nCAMPO GRANDE\nPortaria de pessoal', emit, context);
  diaryPdfPage(archive, 6, 'EXTRATO DO SEGUNDO TERMO ADITIVO AO CONTRATO Nº 2.401/2021\nPREGAO PRESENCIAL N° 025/2021\nOBJETO: Servico', emit, context);
  diaryPdfPage(archive, 7, 'DATA DA ASSINATURA: 01/06/2025\nVIGENCIA: de 01/06/2025 a 30/06/2026\nMatéria enviada por: operador', emit, context);
  flushDiaryPdfContext(archive, context, emit);
  assert.equal(acts.length, 1);
  assert.equal(acts[0]?.kind, 'aditivo');
  assert.equal(acts[0]?.cityCode, '5002704');
  assert.equal(acts[0]?.termNumber, '2');
  assert.equal(acts[0]?.termEnd, '2026-06-30');
  assert.ok(acts[0]?.references.some((reference) => reference.kind === 'contrato' && reference.number === '2401/2021'));
});

test('contrato incorporado aparece no catálogo normal, mantém vínculo e retorna os bytes pela rota atual', async () => {
  const body = pdf(contractLines);
  const key = originalKey(body);
  const archive = diaryArchiveOf(key)!;
  const evidence: DiaryEvidence[] = [];
  diaryPdfPage(archive, 1, contractLines.join('\n'), (act) => evidence.push(act));
  const act = evidence[0]!;
  const row = newDiaryContract(act)!;
  const fixture = await openTestContractStore([row], { today: '2026-12-17' });
  const pool = new Pool({ host: '127.0.0.1', port: 1 });
  const noRows = () => Object.assign(Promise.resolve([]), { limit: async () => [] });
  const db = { select: () => ({ from: () => ({ where: noRows, leftJoin: () => ({ where: noRows }) }) }) } as unknown as TendersDb;
  try {
    const { storage, objects } = fixture;
    objects.set(key, body);
    const record = await publishContractDiary(storage, archive, body.length, act, row);
    assert.ok(record);
    const amended = await publishContractDiary(storage, archive, body.length, {
      ...act, kind: 'aditivo', code: 'a'.repeat(64), title: 'Segundo aditivo', termNumber: '2/2026', publishedAt: '2026-12-17',
    }, row, record);
    assert.ok(amended);
    await publishMunicipalCatalog(storage, [amended]);
    const request = { accountId: 1, userId: 2 };
    const query = { db, contractStore: fixture.reader, userFiles: storage, now: () => new Date('2026-12-17T12:00:00Z') };
    const { filters } = readContractSearchRequest({ q: 'Contrato 254/2025', municipalityCode: '5002704', sphere: 'M', includeClosed: 'true' });
    assert.deepEqual((await searchContracts(query, request, filters)).items.map((item) => item.pncpControlNumber), [row.pncpControlNumber]);
    const termQuery = readContractSearchRequest({ q: 'Aditivo 2/2026', municipalityCode: '5002704', includeClosed: 'true' }).filters;
    const documentMatches = await contractDocumentMatches(storage, termQuery);
    const phrased = await phraseContractCriteria(simplePhrases, termQuery.criteria);
    const foundTerm = await fixture.reader.query((connection) => queryContractPage(connection, {
      dataset: 'contratos', phrased, documentMatches, activeOn: null, keys: null, contractTypes: [], spheres: ['M'],
      numberGroups: termQuery.numberGroups, numberReference: termQuery.numberReference, contractYear: null,
      publishedFrom: null, publishedBefore: null, expiryFrom: null, expiryTo: null, sort: 'publishedDesc', page: 1, perPage: 10,
    }));
    assert.deepEqual(foundTerm.rows.map((item) => item.numero_controle_pncp), [row.pncpControlNumber]);
    const app = express();
    app.use('/contracts', contractRoutes(tendersApiDepsFromPool(pool, fixture.reader, storage, null)));
    const server = app.listen(0, '127.0.0.1');
    try {
      await new Promise<void>((done, fail) => { server.once('listening', done); server.once('error', fail); });
      const address = server.address();
      assert.ok(address && typeof address !== 'string');
      const path = `http://127.0.0.1:${address.port}/contracts/${row.pncpControlNumber}/files`;
      const list = await fetch(path);
      assert.equal(list.status, 200);
      const listing = await list.json() as { data: { downloadId: string }[] };
      assert.equal(listing.data[0]?.downloadId, hash(body));
      const response = await fetch(path + '/' + hash(body) + '/download');
      assert.equal(response.status, 200);
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
      const forbidden = await fetch(path + '/' + '0'.repeat(64) + '/download');
      assert.equal(forbidden.status, 404);
    } finally {
      await new Promise<void>((done, fail) => server.close((error) => error ? fail(error) : done()));
    }
    await withTempDirectory(async (directory) => {
      await publishWith(storage, join(directory, 'alteracoes'), 2, async (writer) => {
        const targets = await writer.readDiaryEvidenceTargets([], [{ city: '5002704', year: 2025, number: '254' }]);
        assert.equal(targets.length, 1);
        assert.equal(targets[0]?.numero_controle_pncp, row.pncpControlNumber);
        await writer.saveDiaryExpiry([{ key: row.pncpControlNumber, expiresOn: '2027-06-30' }]);
        assert.equal((await writer.readStates([row.pncpControlNumber])).get(row.pncpControlNumber)?.expiresOn, '2027-06-30');
      });
    });
  } finally {
    await pool.end();
    await fixture.close();
  }
});

test('edital já existente recebe o arquivo do diário e o download funciona com a consulta externa indisponível', async () => {
  const { storage, objects } = memoryArchive();
  const lines = ['Prefeitura Municipal de Campo Grande', 'AVISO DE LICITACAO PREGAO ELETRONICO N 25/2025',
    'CNPJ DO ORGAO: 12345678000195', '12345678000195-1-000025/2025', 'OBJETO: Licenca de software'];
  const body = pdf(lines);
  const key = originalKey(body);
  const archive = diaryArchiveOf(key)!;
  objects.set(key, body);
  const acts: DiaryEvidence[] = [];
  diaryPdfPage(archive, 1, lines.join('\n'), (act) => acts.push(act));
  assert.equal(acts.length, 1);
  const act = acts[0]!;
  const row = { id: 19, agencyCnpj: act.agencyCnpj, agencyName: act.agency, cityCode: act.cityCode, state: 'MS',
    purchaseYear: 2025, purchaseNumber: '25', modalityId: 6, processNumber: null, control: '12345678000195-1-000025/2025' };
  const db = {
    select: (projection: Record<string, unknown>) => {
      if (!('control' in projection) && !(Object.keys(projection).length === 1 && 'id' in projection)) throw Error('Fonte indisponível no ensaio.');
      return { from: () => ({ where: () => ({ limit: async () => [row] }) }) };
    },
  } as unknown as TendersDb;
  assert.equal(await publishNoticeDiary(db, storage, archive, body.length, act), true);
  assert.equal(await publishNoticeDiary(db, storage, archive, body.length, act), true);
  const app = express();
  app.use('/notices', noticeRoutes({ db, userFiles: storage } as TendersApiDeps));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((done, fail) => { server.once('listening', done); server.once('error', fail); });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const path = `http://127.0.0.1:${address.port}/notices/19/files`;
    const response = await fetch(path);
    assert.equal(response.status, 200);
    const result = await response.json() as { data: { records: { downloadId: string }[] } };
    assert.deepEqual(result.data.records.map((file) => file.downloadId), [hash(body)]);
    const download = await fetch(path + '/' + hash(body) + '/download');
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), body);
  } finally {
    await new Promise<void>((done, fail) => server.close((error) => error ? fail(error) : done()));
  }
});

/** Banco de ensaio com a trava da coleta sempre ocupada (o PNCP rodando). */
const busyLockPool = { connect: async () => ({ query: async () => ({ rows: [{ acquired: false }] }), release() {} }) };
const quietLogger = { warn() {}, info() {}, error() {} };

test('com a trava da coleta ocupada, o edital existente recebe o diário e a edição conclui', async () => {
  const { storage, objects } = memoryArchive();
  const lines = ['Prefeitura Municipal de Campo Grande', 'AVISO DE LICITACAO PREGAO ELETRONICO N 25/2025',
    'CNPJ DO ORGAO: 12345678000195', '12345678000195-1-000025/2025', 'OBJETO: Licenca de software'];
  const body = pdf(lines);
  objects.set(originalKey(body), body);
  const acts: DiaryEvidence[] = [];
  diaryPdfPage(diaryArchiveOf(originalKey(body))!, 1, lines.join('\n'), (act) => acts.push(act));
  const act = acts[0]!;
  const row = { id: 19, agencyCnpj: act.agencyCnpj, agencyName: act.agency, cityCode: act.cityCode, state: 'MS',
    purchaseYear: 2025, purchaseNumber: '25', modalityId: 6, processNumber: null, control: '12345678000195-1-000025/2025' };
  const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [row] }) }) }) } as unknown as TendersDb;
  const context = { storage, db, pool: busyLockPool, logger: quietLogger } as unknown as CollectorContext;
  const result = await runDiaryArchiveCycle(context, diaryRunOptions(['--apply']), AbortSignal.timeout(10_000));
  assert.equal(result.linked, 1);
  assert.equal(result.completed, 1);
  assert.equal(result.waitingLock, false);
  assert.equal(diaryExitCode(result), 0);
  assert.deepEqual((await readDiaryNoticeFiles(storage, 19)).map((file) => file.digest), [hash(body)]);
});

test('com a trava da coleta ocupada, só o edital novo espera; a edição avança e volta em 30 min', async () => {
  const { storage, objects } = memoryArchive();
  const lines = ['Prefeitura Municipal de Campo Grande', 'AVISO DE LICITACAO PREGAO ELETRONICO N 26/2025',
    'CNPJ DO ORGAO: 12345678000195', 'OBJETO: Licenca de software para a secretaria de saude'];
  const body = pdf(lines);
  const key = originalKey(body);
  objects.set(key, body);
  const db = { select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }) } as unknown as TendersDb;
  const context = { storage, db, pool: busyLockPool, logger: quietLogger } as unknown as CollectorContext;
  const before = Date.now();
  const result = await runDiaryArchiveCycle(context, diaryRunOptions(['--apply']), AbortSignal.timeout(10_000));
  assert.equal(result.waitingLock, true);
  assert.equal(result.linked, 0);
  assert.equal(diaryExitCode(result), 75);
  const progress = JSON.parse(Buffer.from(objects.get(`${DIARY_WORK}progresso/${payloadHash(key)}.json`)!).toString('utf8')) as {
    cursor: number; failures: Record<string, string>; retryAt: number;
  };
  assert.deepEqual(Object.values(progress.failures).map((reason) => reason.split(':')[0]), ['Aguardando trava']);
  assert.ok(progress.retryAt >= before + 29 * 60_000 && progress.retryAt <= Date.now() + 30 * 60_000);
});
