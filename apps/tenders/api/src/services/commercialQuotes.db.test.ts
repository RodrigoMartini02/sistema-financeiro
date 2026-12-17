import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
} from '../collector/dbTestSupport';
import { saveCustomer } from './customers';
import { saveProduct } from './commercialCatalog';
import { saveSheet, getSheet } from './commercialPrices';
import { saveQuote, getQuote, listQuotes, changeStatus } from './commercialQuotes';
import { sampleSheet } from './commercialFixtures.testHelpers';
import type { QuoteInput } from './commercialQuote';

describe('Orçamentos por conta e revisão', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('numeração, cópia histórica, acesso por ID e concorrência', () =>
    withRollback(async (db) => {
      const { accountId: a, ownerId: user } = await createTestAccount(db, 'orcamento');
      const { accountId: b, ownerId: other } = await createTestAccount(db, 'outra');
      const customer = await saveCustomer(db, a, undefined, {
        cnpj: '22493902000140',
        legalName: 'Cliente de exemplo',
        parentId: null,
        revision: 0,
        archived: false,
        profile: {
          entityType: 'Prefeitura',
          tradeName: '',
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
        },
      });
      const sheet = sampleSheet();
      const { id: unused, ...sample } = sheet.products[0]!;
      const product = await saveProduct(db, a, undefined, { ...sample, revision: 0 });
      const { id, version } = await saveSheet(db, a, undefined, {
        name: 'Tabela',
        start: sheet.start,
        end: null,
        version: 0,
        rules: { ...sheet.rules, rates: [{ ...sheet.rules.rates[0]!, productId: product.id }] },
      });
      const input: QuoteInput = {
        tableId: id,
        version,
        customerId: customer.id,
        title: 'Título de teste',
        salesperson: 'Equipe',
        date: sheet.start,
        validDays: 60,
        months: 12,
        presentation: '',
        object: 'Teste',
        payment: 'Mensal',
        conditions: '',
        population: 15000,
        materialIds: [],
        paperId: 'none',
        lines: [
          {
            components: [{ productId: product.id }],
            unit: '',
            description: '',
            quantity: '1',
            charge: 'bill',
            discount: 0,
            negotiated: 250000,
          },
        ],
      };
      const first = await saveQuote(db, a, user, input);
      const next = await saveQuote(db, a, user, input);
      await assert.rejects(getQuote(db, b, first.id, input.date), { status: 404 });
      await assert.rejects(getSheet(db, b, id, version), { status: 404 });
      await assert.rejects(saveQuote(db, b, other, input));
      await assert.rejects(changeStatus(db, b, other, first.id, input.date, { ...first, status: 'sent' }));
      assert.equal((await listQuotes(db, b, input.date, { q: '', page: 0 })).length, 0);
      await saveCustomer(db, a, customer.id, { ...customer, legalName: 'Nome novo' });
      await saveQuote(db, a, user, { ...input, months: 6 }, first);
      await assert.rejects(saveQuote(db, a, user, input, first), { status: 409 });
      const old = await getQuote(db, a, first.id, input.date, 1);
      const current = await getQuote(db, a, first.id, input.date);
      assert.deepEqual([old.customerName, old.total, old.number], [customer.legalName, 3000000, 1]);
      assert.deepEqual(
        [current.customerName, current.total, current.number, current.events.length],
        ['Nome novo', 1500000, 1, 2],
      );
      assert.equal((await getQuote(db, a, next.id, input.date)).number, 2);
    }));
});
