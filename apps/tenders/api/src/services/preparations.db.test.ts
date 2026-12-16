import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { tenderProposalAnalyses } from '../db/schema';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
  trackNotice,
  insertTestNotice,
} from '../collector/dbTestSupport';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { saveStudio, studioPdf } from './documentStudio';
import { newRequirement } from './preparationRules';
import { changePreparation, readPreparation, preparationSummaries } from './preparations';
import { readVaultDocumentFile } from './vaultDocuments';
import { streamPackage } from './preparationZip';

describe('Preparação de licitação por conta', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('mantém uma via do PDF, isola editais e contas, controla revisão, assinatura e pacote', () =>
    withRollback(async (db) => {
      const { accountId, ownerId: userId } = await createTestAccount(db, 'prep');
      const actor = { accountId, userId, role: 'TITULAR' as const };
      const other = await createTestAccount(db, 'outra-prep');
      const noticeId = await insertTestNotice(db);
      const second = await insertTestNotice(db);
      const read = () => readPreparation(db, actor, noticeId);
      const change = (body: unknown) => changePreparation(db, actor, noticeId, body);
      await assert.rejects(read(), { status: 404 });
      for (const id of [noticeId, second])
        await trackNotice(db, { accountId, noticeId: id, status: 'PARTICIPAR', userId });
      await assert.rejects(
        readPreparation(db, { ...actor, accountId: other.accountId, userId: other.ownerId }, noticeId),
        { status: 404 },
      );
      const { id: unused, files, ...fields } = newRequirement('Declaração ME', 'DECLARACAO_ME_EPP');
      await assert.rejects(change({ revision: 0, action: 'add', fields, accountId: other.accountId }));
      await change({ revision: 0, action: 'add', fields });
      await assert.rejects(change({ revision: 0, action: 'add', fields }), { status: 409 });
      const id = (await read()).state.items[0]!.id;
      const { storage, objects } = createMemoryStorage();
      const editor = randomUUID();
      const payload = {
        kind: 'document',
        documentType: fields.type,
        requirementId: id,
        noticeId,
        representativeId: null,
        partnerId: null,
        proposalId: null,
        letterheadId: 'none',
        values: {},
        body: { type: 'doc', content: [{ type: 'paragraph' }] },
        layout: { top: 18, bottom: 18, left: 18, right: 18, spacing: 1, after: 0 },
      };
      const input = { title: 'ME', revision: 0, payload };
      await saveStudio(db, storage, accountId, editor, input, userId);
      assert.equal((await read()).rows[0]?.status, 'Rascunho');
      const content = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
      const final = { ...input, revision: 1, pdf: 'data:application/pdf;base64,' + content.toString('base64') };
      await saveStudio(db, storage, accountId, editor, final, userId);
      assert.equal((await saveStudio(db, storage, accountId, editor, final, userId)).revision, 2);
      await assert.rejects(saveStudio(db, storage, accountId, editor, { ...final, title: 'Alteração' }, userId), {
        status: 409,
      });
      assert.equal(objects.size, 1);
      const row = (await read()).rows[0]!;
      assert.equal(row.status, 'Assinatura pendente');
      const file = row.ids[0]!;
      assert.deepEqual(
        Buffer.from(
          (
            await readVaultDocumentFile(
              { db, storage, now: () => new Date() },
              actor,
              file,
              new AbortController().signal,
            )
          ).bytes,
        ),
        content,
      );
      await assert.rejects(studioPdf(db, storage, other.accountId, editor), { status: 404 });
      assert.equal((await readPreparation(db, actor, second)).files.length, 0);
      await assert.rejects(change({ action: 'review', revision: 1, id, versions: row.versions }), { status: 409 });
      await change({ action: 'sign', revision: 1, id, versions: row.versions });
      const signed = await read();
      assert.ok(signed.files[0]?.signatureConfirmedAt);
      await change({ action: 'review', revision: 2, id, versions: signed.rows[0]!.versions });
      assert.equal((await read()).counts.percent, 99);
      await assert.rejects(change({ action: 'finish', revision: 3 }), { status: 409 });
      await change({ action: 'validate', revision: 3 });
      await change({ action: 'finish', revision: 4 });
      await change({ action: 'package', files: [file], revision: 5 });
      const ready = await read();
      assert.equal(ready.state.ready, true);
      assert.deepEqual(await preparationSummaries(db, actor, [noticeId, second]), [
        { id: noticeId, total: 1, done: 1, ready: true },
      ]);
      assert.equal(ready.counts.percent, 100);
      assert.equal(ready.state.package?.length, 1);
      const parts: Uint8Array[] = [];
      for await (const part of streamPackage(ready.state.package!, async () => content)) parts.push(part);
      const zip = Buffer.concat(parts);
      assert.ok(zip.includes(content));
      assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
      await change({ action: 'reopen', revision: 6, id });
      assert.equal((await read()).state.ready, false);

      // Mesmo PDF em duas exigências. O filtro define a pasta antes de eliminar duplicatas.
      const category = 'Outra categoria';
      await change({ revision: 7, action: 'add', fields: { ...fields, category, label: 'Outra declaração' } });
      const secondId = (await read()).state.items[1]!.id;
      await change({ revision: 8, action: 'link', id: secondId, files: [file] });
      await assert.rejects(change({ revision: 9, action: 'package', files: [file], category: 'Ausente' }), { status: 409 });
      await change({ revision: 9, action: 'package', files: [file], category });
      const manifest = (await read()).state.package!;
      assert.equal(manifest.length, 1);
      assert.equal(manifest[0]!.name, category + '/' + signed.files[0]!.fileName);
      await change({ revision: 10, action: 'package', files: [file] });
      assert.equal((await read()).state.package?.length, 1);
    }));

  test('reanálise em curso suspende a conclusão manual no quadro e no checklist', () =>
    withRollback(async (db) => {
      const { accountId, ownerId: userId } = await createTestAccount(db, 'prep-reanalise');
      const actor = { accountId, userId, role: 'TITULAR' as const };
      const noticeId = await insertTestNotice(db);
      await trackNotice(db, { accountId, noticeId, status: 'PARTICIPAR', userId });
      const read = () => readPreparation(db, actor, noticeId);
      const change = (body: unknown) => changePreparation(db, actor, noticeId, body);
      const { id: unused, files, ...fields } = newRequirement('Conferência manual', null);
      await change({ revision: 0, action: 'add', fields: { ...fields, notes: 'Conferido no edital' } });
      const row = (await read()).rows[0]!;
      await change({ revision: 1, action: 'review', id: row.item.id, versions: row.versions });
      await change({ revision: 2, action: 'validate' });
      await change({ revision: 3, action: 'finish' });
      assert.equal((await read()).counts.percent, 100);

      await db.insert(tenderProposalAnalyses).values({
        accountId,
        noticeId,
        provider: 'openai',
        executionId: randomUUID(),
        expiresAt: sql`now() + interval '2 minutes'`,
      });
      const during = await read();
      assert.equal(during.counts.canFinish, false);
      assert.equal(during.counts.percent, 99);
      assert.deepEqual(await preparationSummaries(db, actor, [noticeId]), [
        { id: noticeId, total: 1, done: 1, ready: false },
      ]);
      await assert.rejects(change({ revision: 4, action: 'finish' }), { status: 409 });
    }));
});
