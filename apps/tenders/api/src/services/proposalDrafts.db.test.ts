import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import { closeLocalTestDatabase, createTestAccount, databaseTestsSkipReason, withRollback } from '../collector/dbTestSupport';
import { createProposalAdaptation, getProposalDraft, listProposalDrafts, readProposalDraftInput as readDraft, saveProposalDraft } from './proposalDrafts';
import { TEST_DOCUMENT_TYPES } from './documentTypesTestSupport';

const readProposalDraftInput = (body: unknown) => readDraft(body, TEST_DOCUMENT_TYPES);

describe('rascunhos de propostas (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('persiste a ordem, limita a revisão e isola as contas', () => withRollback(async (db) => {
    const owner = await createTestAccount(db, 'propostas-conta');
    const other = await createTestAccount(db, 'propostas-outra');
    const id = randomUUID();
    const items = ['Primeiro', 'Segundo'].map((description, index) => ({
      number: String(index + 1), description, quantity: '2', unit: 'un.',
      unitPrice: '1.50', discount: null, total: null, basis: 'price' as const,
    }));
    const first = readProposalDraftInput({ title: 'Rascunho', revision: 0, items });
    assert.equal((await saveProposalDraft(db, owner.accountId, id, first)).revision, 1);
    assert.deepEqual((await getProposalDraft(db, owner.accountId, id)).items.map((item) => item.description), ['Primeiro', 'Segundo']);
    assert.equal((await listProposalDrafts(db, other.accountId)).length, 0);
    await assert.rejects(getProposalDraft(db, other.accountId, id), { status: 404 });
    await assert.rejects(saveProposalDraft(db, other.accountId, id, { ...first, revision: 1 }), { status: 404 });
    const updated = await saveProposalDraft(db, owner.accountId, id, { ...first, items: [...first.items].reverse(), revision: 1 });
    assert.equal(updated.revision, 2);
    await assert.rejects(saveProposalDraft(db, owner.accountId, id, { ...first, revision: 1 }), { status: 409 });
    assert.deepEqual((await getProposalDraft(db, owner.accountId, id)).items.map((item) => item.description), ['Segundo', 'Primeiro']);
  }));

  test('readequada tem revisão própria e preserva uma única original na lista', () => withRollback(async (db) => {
    const { accountId } = await createTestAccount(db, 'readequada');
    const other = await createTestAccount(db, 'readequada-outra');
    const id = randomUUID();
    const line = { number: '1', description: 'Item original', quantity: '2', unit: 'un.',
      unitPrice: '10.00', discount: null, total: null, basis: 'price' as const };
    const first = readProposalDraftInput({ title: 'Original', revision: 0, items: [line] });
    await saveProposalDraft(db, accountId, id, first);
    await assert.rejects(createProposalAdaptation(db, other.accountId, id, 1), { status: 404 });
    await assert.rejects(createProposalAdaptation(db, accountId, id, 2), { status: 409 });
    const adaptation = await createProposalAdaptation(db, accountId, id, 1);
    assert.equal(adaptation.originalId, id);
    assert.equal(adaptation.items[0]?.description, 'Item original');
    assert.equal((await createProposalAdaptation(db, accountId, id, 1)).id, adaptation.id);
    assert.deepEqual((await listProposalDrafts(db, accountId)).map(({ id, adaptationId }) => ({ id, adaptationId })),
      [{ id, adaptationId: adaptation.id }]);
    await assert.rejects(createProposalAdaptation(db, accountId, adaptation.id, 1), { status: 409 });
    await saveProposalDraft(db, accountId, adaptation.id, readProposalDraftInput({
      title: 'Readequada', revision: 1, items: [{ ...line, description: 'Item readequado', unitPrice: '9.00' }],
    }));
    const original = await getProposalDraft(db, accountId, id);
    assert.equal(original.items[0]?.description, 'Item original');
    assert.equal(original.revision, 1);
    assert.equal((await getProposalDraft(db, accountId, adaptation.id)).items[0]?.description, 'Item readequado');
  }));
});
