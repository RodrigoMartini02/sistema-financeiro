import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
} from '../collector/dbTestSupport';
import { listStudio, openStudio, saveStudio } from './documentStudio';

describe('Documentos por conta (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('isola itens e histórico, sem sobrescrever edições concorrentes', () =>
    withRollback(async (db) => {
      const { accountId } = await createTestAccount(db, 'editor');
      const other = await createTestAccount(db, 'editor-outra');
      const id = randomUUID();
      const input = {
        revision: 0,
        title: 'Empresa',
        payload: { kind: 'letterhead', paper: { pieces: [], watermark: '', numbers: true } },
      };
      assert.equal((await saveStudio(db, null, accountId, id, input)).revision, 1);
      assert.deepEqual(await listStudio(db, other.accountId, 0), []);
      await assert.rejects(openStudio(db, other.accountId, id), { status: 404 });
      await assert.rejects(saveStudio(db, null, other.accountId, id, { ...input, revision: 1 }), { status: 409 });
      await saveStudio(db, null, accountId, id, { ...input, title: 'Novo', revision: 1 });
      await assert.rejects(saveStudio(db, null, accountId, id, { ...input, revision: 1 }), { status: 409 });
      assert.equal((await listStudio(db, accountId, 0)).length, 1);
      assert.equal((await listStudio(db, accountId, 0, id)).length, 2);
      assert.equal((await openStudio(db, accountId, id, 1)).title, 'Empresa');
      assert.equal((await openStudio(db, accountId, id)).title, 'Novo');
    }));
});
