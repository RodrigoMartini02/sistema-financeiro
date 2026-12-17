import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  withRollback,
} from '../collector/dbTestSupport';
import {
  customerMunicipalities,
  customerHistory,
  getCustomer,
  saveCustomer,
  noticeCustomer,
  linkNotice,
  searchCustomers,
} from './customers';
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
        municipalityCode: '4204202',
        city: 'Chapecó',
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
      assert.deepEqual(
        options.map((row) => row.id),
        [unit.id],
      );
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
  test('separa secretarias, preserva vínculos manuais e filtra por município antes de paginar', () =>
    withRollback(async (db) => {
      const { accountId } = await createTestAccount(db, 'secretarias');
      const cnpj = '22493902000140';
      const input = {
        cnpj,
        legalName: 'Município de Chapecó',
        revision: 0,
        archived: false,
        parentId: null,
        profile: {
          entityType: 'Secretaria',
          municipalityCode: '4204202',
          displayName: 'Obras',
          city: '',
          state: '',
          tradeName: '',
          zipCode: '',
          street: 'Rua A',
          number: '',
          district: '',
          complement: '',
          email: '',
          phone: '',
          website: '',
          departments: [],
          contacts: [],
        },
      };
      const works = await saveCustomer(db, accountId, undefined, input);
      const measured = await saveCustomer(db, accountId, works.id, {
        ...input, revision: works.revision,
        profile: { ...input.profile, employees: 500, fleetSize: 0, revenueCents: 15000001 },
      });
      const legacy = await saveCustomer(db, accountId, works.id, { ...input, revision: measured.revision });
      assert.equal(legacy.profile.employees, 500);
      assert.equal(legacy.profile.fleetSize, 0);
      assert.equal(legacy.profile.revenueCents, 15000001);
      const cleared = await saveCustomer(db, accountId, works.id, {
        ...input, revision: legacy.revision, profile: { ...input.profile, employees: null },
      });
      assert.equal(cleared.profile.employees, null);
      assert.equal(cleared.profile.fleetSize, 0);
      const education = await saveCustomer(db, accountId, undefined, {
        ...input,
        profile: { ...input.profile, displayName: 'Educação', street: 'Rua B' },
      });
      const bid = await insertTestNotice(db, { agencyCnpj: cnpj });
      assert.equal((await noticeCustomer(db, accountId, bid)).ambiguous, true);
      assert.equal((await noticeCustomer(db, accountId, bid)).customer, null);
      assert.equal((await customerHistory(db, accountId, works.id, 0)).bids.length, 0);
      await linkNotice(db, accountId, bid, education.id, false);
      assert.equal((await noticeCustomer(db, accountId, bid)).customer?.id, education.id);
      assert.equal((await getCustomer(db, accountId, works.id)).profile.street, 'Rua A');
      for (let i = 0; i < 20; i++)
        await saveCustomer(db, accountId, undefined, {
          ...input,
          cnpj: null,
          legalName: '',
          profile: { ...input.profile, displayName: 'Unidade ' + i },
        });
      assert.deepEqual(await customerMunicipalities(db, accountId), ['Chapecó/SC']);
      const first = await searchCustomers(db, accountId, '', false, 0, undefined, 'Chapecó/SC');
      assert.equal(first.length, 21);
      assert.equal(first.find((item) => item.id === education.id)?.entityType, 'Secretaria');
      assert.deepEqual(await searchCustomers(db, accountId, '', false, 0, undefined, 'Chapecó/PR'), []);
      const tail = await searchCustomers(db, accountId, 'chapeco', false, 1, undefined, 'Chapecó/SC');
      assert.equal(tail.length, 2);
      assert.equal((await searchCustomers(db, accountId, 'educacao', false, 0))[0]?.id, education.id);
    }));
});
