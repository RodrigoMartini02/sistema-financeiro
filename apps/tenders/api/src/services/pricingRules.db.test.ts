import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  withRollback,
} from '../collector/dbTestSupport';
import { commercialProducts } from '../db/schema';
import { getRule, listRules, priceSelection, pricingCatalog, saveRule } from './pricingStore';
import type { RuleInput } from './pricingRules';

describe('regras comerciais', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('vínculos por conta, transferência atômica, versões e desativação', () =>
    withRollback(async (db) => {
      const { accountId: a } = await createTestAccount(db, 'precos');
      const { accountId: b } = await createTestAccount(db, 'outra');
      const [first, second, foreign] = [randomUUID(), randomUUID(), randomUUID()] as const;
      await db.insert(commercialProducts).values(
        [first, second, foreign].map((id) => ({
          id,
          accountId: id === foreign ? b : a,
          name: 'Novo ' + id,
          profile: { description: '' },
          archived: false,
        })),
      );
      const rule: RuleInput = {
        version: 0,
        name: 'Faixa',
        active: true,
        criterion: 'employees',
        bands: [{ min: 0, max: 30, factor: 13000 }],
        products: [first, second].map((productId) => ({ productId, baseCents: 170000 })),
      };
      const source = await saveRule(db, a, undefined, rule);
      const search = { page: 0, q: '', archived: 'false' as const };
      const input = { productIds: [first, second], measures: { employees: 30 } };
      assert.equal((await listRules(db, a, search))[0]?.productCount, 2);
      assert.equal((await listRules(db, b, search)).length, 0);
      assert.equal((await pricingCatalog(db, b, search))[0]?.owner, null);
      assert.equal((await priceSelection(db, a, input)).unitCents, 442000);
      await assert.rejects(getRule(db, b, source.id));
      await assert.rejects(priceSelection(db, b, input));
      await assert.rejects(saveRule(db, b, undefined, rule));
      await assert.rejects(saveRule(db, a, undefined, rule));
      const move = {
        ...rule,
        name: 'Transferência',
        products: [{ productId: first, baseCents: 250000, transferFrom: source }],
      };
      const target = await saveRule(db, a, undefined, move);
      await assert.rejects(saveRule(db, a, undefined, move));
      await assert.rejects(saveRule(db, a, source.id, { ...rule, version: source.version }));
      const old = await getRule(db, a, source.id);
      assert.equal(old.version, 2);
      assert.deepEqual(
        old.products.map((p) => p.id),
        [second],
      );
      assert.equal((await priceSelection(db, a, input)).unitCents, 546000);
      await saveRule(db, a, target.id, { ...move, version: target.version, active: false });
      assert.equal((await priceSelection(db, a, input)).unitCents, null);
      assert.equal((await listRules(db, a, { ...search, archived: 'true' }))[0]?.id, target.id);
    }));
});
