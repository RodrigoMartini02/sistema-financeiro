import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  withRollback,
} from '../collector/dbTestSupport';
import { customerHistory, getCustomer, saveCustomer, noticeCustomer, linkNotice, searchCustomers } from './customers';
import { readRecipient } from './commercialRecipient';

describe('Clientes por conta', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('isola CNPJ e vínculos manuais sem alterar o edital compartilhado', () =>
    withRollback(async (db) => {
      const { accountId: a } = await createTestAccount(db, 'clientes');
      const { accountId: b } = await createTestAccount(db, 'outros');
      const profile = {
        tradeName: '',
        entityType: 'Prefeitura',
        street: '',
        number: '',
        complement: '',
        district: '',
        city: 'Exemplo',
        state: 'SC',
        zipCode: '',
        email: '',
        phone: '',
        website: '',
        departments: [],
        contacts: [],
      };
      const input = {
        cnpj: '22493902000140',
        legalName: 'Município de Exemplo',
        parentId: null,
        archived: false,
        revision: 0,
        profile,
      };
      const first = await saveCustomer(db, a, undefined, input);
      const other = await saveCustomer(db, b, undefined, input);
      await assert.rejects(saveCustomer(db, a, undefined, input), { status: 409 });
      await assert.rejects(getCustomer(db, b, first.id), { status: 404 });
      await assert.rejects(readRecipient(db, b, { customerId: first.id }), { status: 404 });
      const unit = await saveCustomer(db, a, undefined, {
        ...input,
        cnpj: '00000000000191',
        legalName: 'Unidade de Exemplo',
        parentId: first.id,
      });
      const options = await searchCustomers(db, a, 'Exemplo', false, 0, first.id);
      assert.deepEqual(options.map((row) => row.id), [unit.id]);
      assert.deepEqual(await searchCustomers(db, b, '', false, 0, first.id), []);
      const { recipient } = await readRecipient(db, a, { customerId: first.id, unitId: unit.id });
      assert.equal(recipient.unitName, unit.legalName);
      const bid = await insertTestNotice(db, { agencyCnpj: input.cnpj });
      assert.equal((await noticeCustomer(db, a, bid)).customer?.id, first.id);
      await assert.rejects(linkNotice(db, a, bid, other.id, true), { status: 404 });
      await linkNotice(db, a, bid, null, false);
      assert.equal((await noticeCustomer(db, a, bid)).customer, null);
      assert.equal((await noticeCustomer(db, b, bid)).customer?.id, other.id);
      assert.equal(
        (await customerHistory(db, a, first.id, 0)).bids.some((x) => x.id === bid),
        false,
      );
      const missing = await insertTestNotice(db, { agencyCnpj: null });
      await assert.rejects(linkNotice(db, a, missing, first.id, false), { status: 409 });
      await linkNotice(db, a, missing, first.id, true);
      assert.equal((await noticeCustomer(db, b, missing)).customer, null);
      assert.ok((await customerHistory(db, a, first.id, 0)).bids.some((x) => x.id === missing));
    }));
});
