import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { after, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq, sql } from 'drizzle-orm';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { TendersDb } from '../collector/database';
import { addCalendarDays, brasiliaDate } from '../collector/dates';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  trackNotice,
  withRollback,
} from '../collector/dbTestSupport';
import { preparations, tenderDocuments, tenderNotices, tenderPeople, tenderProposalAnalyses } from '../db/schema';
import { createRequireTenderAccess } from '../middleware/tenderAccess';
import type { ObjectStorage } from '../objectStorage';
import { createMemoryStorage } from '../objectStorageTestSupport';
import type { TendersApiDeps } from '../routes/deps';
import { DOWNLOAD_RATE_LIMIT, preparationRoutes } from '../routes/preparations';
import { openArchive } from './archiveReader';
import { saveStudio, studioPdf } from './documentStudio';
import { changePreparation, readPreparation } from './preparations';
import type { Preparation } from './preparationRules';
import type { AnalyzedRequirement, ProposalAnalysisResult } from './proposalAnalysisTypes';
import { deleteDocument, readVaultDocumentFile, updateDocument } from './vaultDocuments';

const inDays = (days: number) => addCalendarDays(brasiliaDate(new Date()), days);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const upload = { bytes: PDF, contentType: 'application/pdf', extension: 'pdf', fileName: 'via-nova.pdf' };

/** Uma conta com o edital em Vou participar, que fecha em dez dias. */
async function scenario(db: TendersDb, label: string) {
  const { accountId, ownerId: userId } = await createTestAccount(db, label);
  const actor = { accountId, userId, role: 'TITULAR' as const };
  const noticeId = await insertTestNotice(db, { proposalClosesAt: inDays(10) + 'T09:00:00-03:00' });
  await trackNotice(db, { accountId, noticeId, status: 'PARTICIPAR', userId });
  const read = () => readPreparation(db, actor, noticeId);
  /** Manda o pedido com a revisão que está na tela, como a web. */
  const change = async (body: object) => changePreparation(db, actor, noticeId, { revision: (await read()).revision, ...body });
  const add = async (fields: object) => {
    await change({ action: 'add', fields });
    return (await read()).rows.at(-1)!;
  };
  const rowOf = async (id: string) => (await read()).rows.find(({ item }) => item.id === id)!;
  const addDocument = async (type: string, values: Partial<typeof tenderDocuments.$inferInsert> = {}) => {
    const [document] = await db.insert(tenderDocuments).values({
      accountId, type, issuedOn: inDays(-5), fileKey: 'documentos/' + randomUUID(), fileName: type + '.pdf', fileType: 'application/pdf',
      fileSize: PDF.length, ...values,
    }).returning({ id: tenderDocuments.id });
    return document!.id;
  };
  return { accountId, userId, actor, noticeId, read, change, add, rowOf, addDocument };
}

const writing = (noticeId: number, documentType: string, requirementId?: string) => ({
  kind: 'document', documentType, requirementId, noticeId, representativeId: null, partnerId: null, proposalId: null, letterheadId: 'none',
  values: {}, body: { type: 'doc', content: [{ type: 'paragraph' }] },
  layout: { top: 18, bottom: 18, left: 18, right: 18, spacing: 1, after: 0 },
});

function requirement(clause: string, type: string | null, change: Partial<AnalyzedRequirement> = {}): AnalyzedRequirement {
  return { label: type ?? 'Licença ambiental', type, condition: null, maxAgeDays: null, channel: 'file', phase: 'Habilitação',
    suggestedType: type ? null : { name: 'Licença ambiental', page: 'habilitacao' },
    evidence: { source: 1, page: 4, clause, excerpt: clause + ' Apresentar.', verified: true, clauseVerified: true }, ...change };
}

/** As rotas de verdade, com o acesso conferido no banco, como no servidor. */
async function serve(db: TendersDb, storage: ObjectStorage | null,
  run: (get: (userId: number, path: string) => Promise<globalThis.Response>) => Promise<void>) {
  let id = 0;
  const app = express();
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.tendersUser = { id, type: 'titular', document: '', passwordVersion: 0, authenticatedAt: null };
    next();
  });
  app.use(createRequireTenderAccess(db), preparationRoutes({ db, userFiles: storage, now: () => new Date() } as TendersApiDeps));
  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  try {
    await run((userId, path) => {
      id = userId;
      return fetch(`http://127.0.0.1:${port}${path}`);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Exigências do edital por conta', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('a lista é da conta e do edital em Vou participar, só com tipos ativos e com a revisão da tela', () => withRollback(async (db) => {
    const { actor, noticeId, read, change, add } = await scenario(db, 'lista');
    const other = await scenario(db, 'lista-outra');
    const untracked = await insertTestNotice(db);
    await assert.rejects(readPreparation(db, actor, untracked), { status: 404 });
    await assert.rejects(readPreparation(db, other.actor, noticeId), { status: 404 });
    await assert.rejects(changePreparation(db, other.actor, noticeId, { revision: 0, action: 'add', fields: { label: 'Alheia' } }), { status: 404 });

    const fields = { label: 'Cadastro no SICAF', type: 'SICAF' };
    await assert.rejects(change({ action: 'add', fields, accountId: other.accountId }), { status: 400 });
    await assert.rejects(change({ action: 'add', fields: { type: 'SICAF' } }), { status: 400 });
    await assert.rejects(change({ action: 'add', fields: { ...fields, type: 'INEXISTENTE' } }), { status: 400 });
    await assert.rejects(change({ action: 'add', fields: { ...fields, type: 'ORCAMENTO' } }), { status: 400 });
    await assert.rejects(change({ action: 'finish' }), { status: 400 });
    const row = await add(fields);
    assert.deepEqual([row.signal, row.reasons, row.action, row.page], ['missing', ['Não anexado'], 'attach', 'habilitacao']);
    await assert.rejects(change({ revision: 0, action: 'add', fields }), { status: 409 });
    await assert.rejects(change({ action: 'review', id: row.item.id, versions: [] }), { status: 409 });
    await assert.rejects(change({ action: 'reopen', id: randomUUID() }), { status: 409 });
    const { revision, counts, analysed, outdated, partial } = await read();
    assert.deepEqual([revision, analysed, outdated, partial], [1, false, false, false]);
    assert.deepEqual(counts.habilitacao, { ok: 0, check: 0, missing: 1, reviewed: 0, total: 1 });
  }));

  test('declaração: do rascunho à assinatura, uma via só, e nada vale para outro edital ou conta', () => withRollback(async (db) => {
    const { accountId, userId, actor, noticeId, read, change, add, rowOf } = await scenario(db, 'declaracao');
    const other = await createTestAccount(db, 'declaracao-outra');
    const second = await insertTestNotice(db);
    await trackNotice(db, { accountId, noticeId: second, status: 'PARTICIPAR', userId });
    const { item: { id } } = await add({ label: 'Declaração de ME', type: 'DECLARACAO_ME_EPP', officialModel: 'Anexo III' });
    assert.deepEqual([(await rowOf(id)).action, (await rowOf(id)).page], ['create', 'declaracoes']);

    const { storage, objects } = createMemoryStorage();
    const editor = randomUUID();
    const input = { title: 'ME', revision: 0, payload: writing(noticeId, 'DECLARACAO_ME_EPP', id) };
    await assert.rejects(saveStudio(db, storage, accountId, randomUUID(), { ...input, payload: writing(noticeId, 'DECLARACAO_MENOR', id) }, userId), { status: 409 });
    await saveStudio(db, storage, accountId, editor, input, userId);
    const draft = await rowOf(id);
    assert.deepEqual([draft.signal, draft.reasons, draft.action, draft.draft?.id, draft.reviewable], ['check', ['Rascunho no editor'], 'continue', editor, false]);
    const final = { ...input, revision: 1, pdf: 'data:application/pdf;base64,' + PDF.toString('base64') };
    // A emissão vai para o cofre como documento da empresa: o dependente não emite (task F) e o PDF não fica no R2.
    await assert.rejects(saveStudio(db, storage, accountId, editor, final, userId, 'DEPENDENTE'), { status: 403 });
    assert.equal(objects.size, 0);
    await saveStudio(db, storage, accountId, editor, final, userId);
    assert.equal((await saveStudio(db, storage, accountId, editor, final, userId)).revision, 2);
    await assert.rejects(saveStudio(db, storage, accountId, editor, { ...final, title: 'Alteração' }, userId), { status: 409 });
    assert.equal(objects.size, 1);

    const issued = await rowOf(id);
    assert.deepEqual([issued.signal, issued.reasons, issued.action], ['check', ['Assinatura pendente'], 'sign']);
    const context = { db, storage, now: () => new Date() };
    assert.deepEqual(Buffer.from((await readVaultDocumentFile(context, actor, issued.ids[0]!, new AbortController().signal)).bytes), PDF);
    await assert.rejects(studioPdf(db, storage, other.accountId, editor), { status: 404 });
    assert.equal((await readPreparation(db, actor, second)).files.length, 0);
    await assert.rejects(change({ action: 'review', id, versions: issued.versions }), { status: 409 });
    await assert.rejects(change({ action: 'sign', id, versions: ['1:antiga'] }), { status: 409 });
    await change({ action: 'sign', id, versions: issued.versions });
    const signed = await rowOf(id);
    assert.deepEqual([signed.signal, signed.reasons, signed.action, signed.reviewed], ['ok', [], 'view', null]);
    assert.ok((await read()).files[0]?.signatureConfirmedAt);
    await change({ action: 'review', id, versions: signed.versions });
    assert.equal((await rowOf(id)).reviewed?.name, 'Teste licitações declaracao-titular');

    // A via nova da declaração continua sendo desta exigência, sem a conferência e à espera da assinatura.
    const next = await updateDocument(context, actor, signed.ids[0]!, {}, upload);
    const replaced = await rowOf(id);
    assert.deepEqual([replaced.ids, replaced.action, replaced.reviewed], [[next.id], 'sign', null]);
  }));

  test('a declaração conjunta pode ser criada a partir de outra declaração e atende as demais, a conferir', () => withRollback(async (db) => {
    const { accountId, userId, noticeId, add, rowOf } = await scenario(db, 'conjunta');
    const [minor, reserve, sicaf] = [await add({ label: 'Menor', type: 'DECLARACAO_MENOR' }),
      await add({ label: 'Cargos', type: 'DECLARACAO_RESERVA_CARGOS' }), await add({ label: 'SICAF', type: 'SICAF' })];
    const { storage } = createMemoryStorage();
    const save = (requirementId: string) => saveStudio(db, storage, accountId, randomUUID(), { title: 'Conjunta', revision: 0,
      payload: writing(noticeId, 'DECLARACAO_CONJUNTA', requirementId), pdf: 'data:application/pdf;base64,' + PDF.toString('base64') }, userId);
    await assert.rejects(save(sicaf.item.id), { status: 409 });
    await save(minor.item.id);
    assert.deepEqual((await rowOf(minor.item.id)).reasons, ['Assinatura pendente']);
    assert.deepEqual((await rowOf(reserve.item.id)).reasons, ['Assinatura pendente', 'Declaração conjunta: confira se inclui esta']);
  }));

  test('a pessoa escolhe os arquivos, confere com nome e data, e a via nova desfaz a conferência', () => withRollback(async (db) => {
    const { actor, change, add, rowOf, addDocument } = await scenario(db, 'escolha');
    const other = await scenario(db, 'escolha-outra');
    const { item: { id } } = await add({ label: 'Contrato social', type: 'CONTRATO_SOCIAL' });
    const [first, second] = [await addDocument('CONTRATO_SOCIAL'), await addDocument('CONTRATO_SOCIAL')];
    assert.deepEqual((await rowOf(id)).reasons, ['2 arquivos: confirme quais vão']);
    await assert.rejects(change({ action: 'link', id, files: [await other.addDocument('CONTRATO_SOCIAL')] }), { status: 409 });
    await assert.rejects(change({ action: 'link', id, files: [await addDocument('PROPOSTA_COMERCIAL')] }), { status: 409 });
    await change({ action: 'link', id, files: [second, second] });
    const chosen = await rowOf(id);
    assert.deepEqual([chosen.ids, chosen.item.files, chosen.signal], [[second], [second], 'ok']);

    await assert.rejects(change({ action: 'review', id, versions: [first + ':outra'] }), { status: 409 });
    await change({ action: 'review', id, versions: chosen.versions });
    const reviewed = await rowOf(id);
    assert.equal(reviewed.reviewed?.name, 'Teste licitações escolha-titular');
    assert.equal(brasiliaDate(new Date(reviewed.reviewed.at)), inDays(0));
    // Mudar só o texto não desfaz a conferência; o prazo desfaz.
    await change({ action: 'edit', id, fields: { notes: 'Pedir ao contador' } });
    assert.ok((await rowOf(id)).reviewed);
    await change({ action: 'edit', id, fields: { maxAgeDays: 60 } });
    assert.equal((await rowOf(id)).reviewed, null);
    await change({ action: 'review', id, versions: chosen.versions });

    const context = { db, storage: createMemoryStorage().storage, now: () => new Date() };
    await assert.rejects(deleteDocument(context, actor, second), { status: 409 });
    const next = await updateDocument(context, actor, second, {}, upload);
    const replaced = await rowOf(id);
    assert.deepEqual([replaced.ids, replaced.signal, replaced.reviewed], [[next.id], 'ok', null]);
    await change({ action: 'link', id, files: [] });
    assert.deepEqual((await rowOf(id)).ids.length, 2);
    // Outro tipo recomeça da escolha automática.
    await change({ action: 'link', id, files: [first] });
    await change({ action: 'edit', id, fields: { type: 'SICAF' } });
    assert.deepEqual([(await rowOf(id)).item.files, (await rowOf(id)).action], [[], 'attach']);
  }));

  test('a leitura entra na lista na ordem do edital, uma vez só, e o que a pessoa decidiu fica', () => withRollback(async (db) => {
    const { accountId, noticeId, read, change, rowOf, addDocument } = await scenario(db, 'leitura');
    const [notice] = await db.select({ hash: tenderNotices.payloadHash, deadline: tenderNotices.proposalClosesAt }).from(tenderNotices)
      .where(eq(tenderNotices.id, noticeId));
    const analyze = async (version: string, requirements: AnalyzedRequirement[], values: Partial<ProposalAnalysisResult> = {}, noticeVersion?: string) => {
      const result: ProposalAnalysisResult = { sources: [{ id: 1, name: 'Edital', downloadId: null, status: 'text', contentHash: version }],
        complete: true, sourcesChanged: false, items: [], requirements, notices: [], ...values };
      const row = { sourceVersion: version.padEnd(64, '0'), noticeVersion: noticeVersion ?? [notice!.hash, notice!.deadline].join('|'), result };
      await db.insert(tenderProposalAnalyses).values({ accountId, noticeId, provider: 'anthropic', ...row })
        .onConflictDoUpdate({ target: [tenderProposalAnalyses.accountId, tenderProposalAnalyses.noticeId, tenderProposalAnalyses.provider], set: row });
    };
    const rows = [requirement('8.10', 'CERTIDAO_FGTS'), requirement('8.2', 'CONTRATO_SOCIAL', { condition: 'Em vigor' }), requirement('8.3', null),
      requirement('4.6', 'DECLARACAO_MENOR', { channel: 'portal' }), requirement('5.4', 'PROPOSTA_COMERCIAL', { label: 'Planilha de custos' }),
      requirement('8.4', 'CERTIDAO_ESPECIFICA', { onlyFor: 'cooperativa' }), requirement('20.1', 'ALVARA_FUNCIONAMENTO', { phase: 'Contratação' })];
    await analyze('a', rows, { complete: false });
    assert.deepEqual([(await read()).pending, (await read()).rows.length], [true, 0]);
    await change({ action: 'sync' });
    const revision = (await read()).revision;
    await change({ action: 'sync', revision: 0 });
    const view = await read();
    assert.deepEqual([view.revision, view.pending, view.analysed, view.partial], [revision, false, true, true]);
    assert.deepEqual(view.rows.map(({ item, page, group }) => [item.reference, page, group]), [['4.6', 'declaracoes', 'main'], ['5.4', 'proposta', 'main'],
      ['8.2', 'habilitacao', 'main'], ['8.3', 'habilitacao', 'main'], ['8.4', 'habilitacao', 'main'], ['8.10', 'habilitacao', 'main'],
      ['20.1', 'habilitacao', 'later']]);
    assert.deepEqual(view.reminders, [view.rows[1]!.item.id]);
    assert.deepEqual([view.counts.habilitacao.missing, view.counts.declaracoes.check], [4, 1]);
    await db.execute(sql`update contas set natureza_juridica = 'Sociedade Empresária Limitada' where id = ${accountId}`);
    const cooperative = view.rows[4]!.item.id;
    assert.equal((await rowOf(cooperative)).group, 'company');
    await change({ action: 'edit', id: cooperative, fields: { scope: 'current' } });
    assert.equal((await rowOf(cooperative)).group, 'main');

    // Marcar no portal é conferência sem arquivo; "Não se aplica" tira da lista.
    const [portal, , contract, licence] = view.rows.map(({ item }) => item.id);
    await assert.rejects(change({ action: 'link', id: portal, files: [] }), { status: 409 });
    await change({ action: 'review', id: portal, versions: [] });
    await addDocument('CONTRATO_SOCIAL');
    await change({ action: 'review', id: contract, versions: (await rowOf(contract!)).versions });
    await change({ action: 'edit', id: licence, fields: { scope: 'excluded' } });
    assert.deepEqual([(await rowOf(portal!)).signal, (await rowOf(contract!)).signal, (await rowOf(licence!)).group], ['ok', 'ok', 'excluded']);
    await change({ action: 'validate' });
    assert.equal((await read()).partial, false);

    // O edital mudou: a conferência fica até a leitura nova dizer o que mudou nele.
    await db.update(tenderNotices).set({ payloadHash: 'b'.repeat(64) }).where(eq(tenderNotices.id, noticeId));
    assert.deepEqual([(await read()).outdated, !!(await rowOf(contract!)).reviewed], [true, true]);
    await db.update(tenderProposalAnalyses).set({ executionId: randomUUID(), expiresAt: sql`now() + interval '2 minutes'` });
    await assert.rejects(change({ action: 'validate' }), { status: 409 });
    await db.update(tenderProposalAnalyses).set({ executionId: null, expiresAt: null });
    await analyze('b', [...rows.slice(2), requirement('8.2', 'CONTRATO_SOCIAL', { maxAgeDays: 90 })], {}, ['b'.repeat(64), notice!.deadline].join('|'));
    await change({ action: 'sync' });
    const next = await rowOf(contract!);
    assert.deepEqual([next.item.change, next.reasons, next.reviewed], ['Alterada', ['Mudou na última leitura do edital'], null]);
    assert.deepEqual([(await rowOf(licence!)).group, !!(await rowOf(portal!)).reviewed, (await read()).outdated], ['excluded', true, false]);
    const removed = (await read()).rows.find(({ item }) => item.reference === '8.10')!;
    assert.deepEqual([removed.group, removed.item.removed], ['excluded', true]);
    await change({ action: 'edit', id: removed.item.id, fields: { scope: 'current' } });
    assert.deepEqual([(await rowOf(removed.item.id)).group, (await rowOf(removed.item.id)).item.change], ['main', undefined]);
  }));

  test('baixa o ZIP na ordem do edital, só da própria conta, e nunca entrega um pela metade', (t) => withRollback(async (db) => {
    const { userId, noticeId, change, add, addDocument } = await scenario(db, 'zip');
    const other = await scenario(db, 'zip-outra');
    await db.update(tenderNotices).set({ purchaseNumber: 'PE 24/2026' }).where(eq(tenderNotices.id, noticeId));
    const broken = new Set<string>();
    const { storage } = createMemoryStorage((key) => broken.has(key));
    const store = async (type: string, content: string, values: Partial<typeof tenderDocuments.$inferInsert> = {}) => {
      const bytes = Buffer.from(content);
      const fileKey = 'documentos/' + randomUUID();
      await storage.putObject(fileKey, bytes, 'application/pdf');
      return { fileKey, bytes, id: await addDocument(type, { fileKey, fileSize: bytes.length, ...values }) };
    };
    await add({ label: 'Certidão do FGTS', type: 'CERTIDAO_FGTS', reference: '9.1.2 e' });
    await add({ label: 'Contrato social', type: 'CONTRATO_SOCIAL', reference: '9.1.1 b' });
    await add({ label: 'Cadastro no SICAF', type: 'SICAF', reference: '9.1.3' });
    const [fgts, contract] = [await store('CERTIDAO_FGTS', '%PDF fgts', { validUntil: inDays(20) }), await store('CONTRATO_SOCIAL', '%PDF contrato')];
    await store('SICAF', '%PDF vencido', { validUntil: inDays(5) });
    const path = `/${noticeId}/download?conteudo=`;

    await serve(db, storage, async (get) => {
      const all = await get(userId, path + 'tudo');
      assert.deepEqual([all.status, all.headers.get('content-type'), all.headers.get('cache-control')], [200, 'application/zip', 'private, no-store']);
      assert.match(all.headers.get('content-disposition') ?? '', /^attachment; filename="Documentos PE 24-2026\.zip"/);
      const archive = await openArchive(Buffer.from(await all.arrayBuffer()));
      assert.deepEqual(archive.names, ['1 - Habilitação/01 - 9.1.1 b - Contrato social.pdf', '1 - Habilitação/02 - 9.1.2 e - Certidão do FGTS.pdf']);
      assert.deepEqual([await archive.read(archive.names[0]!, 100), await archive.read(archive.names[1]!, 100)], [contract.bytes, fgts.bytes]);

      const message = async (response: globalThis.Response) => [response.status, ((await response.json()) as { message: string }).message];
      assert.deepEqual(await message(await get(userId, path + 'contabeis')), [404, 'Ainda não há arquivo para baixar.']);
      assert.deepEqual(await message(await get(userId, path + 'proposta')), [400, 'Escolha o que baixar.']);
      assert.equal((await get(other.userId, path + 'tudo')).status, 404, 'o edital é de outra conta');

      // Fora do ar antes de começar, volta a mensagem; no meio do envio, a conexão cai em vez de sobrar um ZIP incompleto.
      const logged = t.mock.method(console, 'error', () => {});
      broken.add(contract.fileKey);
      assert.deepEqual(await message(await get(userId, path + 'tudo')), [500, 'Não foi possível montar o ZIP agora. Tente de novo ou baixe por assunto.']);
      broken.clear();
      broken.add(fgts.fileKey);
      await assert.rejects(get(userId, path + 'tudo').then((response) => response.arrayBuffer()));
      // O navegador percebe a queda antes de o servidor terminar de registrar.
      for (let wait = 0; logged.mock.callCount() < 2 && wait < 100; wait += 1) await delay(10);
      assert.equal(logged.mock.callCount(), 2);
      broken.clear();

      await change({ action: 'edit', id: (await add({ label: 'Repetido', type: 'CONTRATO_SOCIAL', reference: '10.1' })).item.id, fields: { scope: 'excluded' } });
      const company = await openArchive(Buffer.from(await (await get(userId, path + 'empresa')).arrayBuffer()));
      assert.deepEqual(company.names, ['01 - 9.1.1 b - Contrato social.pdf']);
      const used = 6;
      for (let request = used; request < DOWNLOAD_RATE_LIMIT.max; request += 1) assert.equal((await get(userId, path + 'proposta')).status, 400);
      assert.equal((await get(userId, path + 'tudo')).status, 429);
      assert.equal((await get(userId, '/' + noticeId)).status, 200, 'o limite é só do download');
    });
    await serve(db, null, async (get) => assert.equal((await get(userId, path + 'tudo')).status, 503));
  }));

  test('abre a preparação gravada antes desta versão, e o documento de pessoa pede de quem é', () => withRollback(async (db) => {
    const { accountId, userId, noticeId, read, change, rowOf, addDocument } = await scenario(db, 'antiga');
    const id = randomUUID();
    const old = { id, label: 'Identidade do sócio', type: 'DOCUMENTO_PESSOAL', category: 'Pessoais', notes: '', condition: '', phase: 'Habilitação', lot: '',
      due: '', reference: '8.1', signature: false, anonymous: false, officialModel: '', scope: 'evaluate', maxAgeDays: null, files: [], edited: true,
      signed: [], detached: true };
    const state = { items: [old], sources: [], complete: true, ready: true, noticeVersion: 'antiga' } as unknown as Preparation;
    await db.insert(preparations).values({ accountId, noticeId, userId, revision: 1, state });
    assert.deepEqual([(await rowOf(id)).group, (await rowOf(id)).action, (await read()).outdated], ['main', 'attach', true]);
    const people = await db.insert(tenderPeople).values(['12345678901', '12345678902'].map((cpf) => ({ accountId, name: 'Pessoa ' + cpf, cpf, roles: ['SOCIO' as const] })))
      .returning({ id: tenderPeople.id });
    const [first] = [await addDocument('DOCUMENTO_PESSOAL', { personId: people[0]!.id }), await addDocument('DOCUMENTO_PESSOAL', { personId: people[1]!.id })];
    assert.deepEqual([(await rowOf(id)).reasons, (await rowOf(id)).action], [['Escolha de quem é'], 'choose']);
    await change({ action: 'link', id, files: [first] });
    assert.deepEqual([(await rowOf(id)).ids, (await rowOf(id)).signal], [[first], 'ok']);
    await change({ action: 'edit', id, fields: { reference: '8.1.2' } });
    assert.ok((await rowOf(id)).item.edits?.includes('type'));
  }));
});
