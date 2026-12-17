import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleInput, suggestPrices, suggestionInput, type ProductRate } from './pricingRules';
import { canManageCompany } from './access';
import { calculateProposal } from './commercialQuote';

const bands = [
  { min: 0, max: 5000, factor: 10000 },
  { min: 5001, max: null, factor: 13000 },
];
const owner = { id: randomUUID(), name: 'Prefeituras', version: 1, criterion: 'population' as const };
const rates: ProductRate[] = [170000, 250000, 250000].map((baseCents) => ({
  id: randomUUID(),
  name: 'Sistema',
  archived: false,
  baseCents,
  owner,
  bands,
}));
const productIds = rates.map((p) => p.id);
const price = (population?: number) => suggestPrices({ productIds, measures: { population } }, rates);

test('aplica fator por produto, com centavos e desconto somente na proposta', () => {
  assert.equal(canManageCompany('TITULAR'), true);
  assert.equal(canManageCompany('COLABORADOR'), true);
  assert.equal(canManageCompany(undefined as never), false);
  const result = price(15000);
  assert.deepEqual(
    result.products.map((p) => p.cents),
    [221000, 325000, 325000],
  );
  assert.equal(result.unitCents, 871000);
  const line = {
    number: '1',
    description: 'Sistemas',
    quantity: '12',
    unit: 'Mês',
    unitPrice: '8710',
    basis: 'price' as const,
    total: null,
    discount: null,
  };
  assert.equal(calculateProposal([line]).prices.total, 10452000);
  assert.equal(calculateProposal([{ ...line, discount: '10' }]).prices.total, 9406800);
  assert.equal(
    suggestPrices({ productIds: productIds.slice(0, 1), measures: { population: 15000 } }, rates).unitCents,
    221000,
  );
  assert.equal(price(0).unitCents, 670000);
  assert.equal(price(5000).unitCents, 670000);
  assert.equal(price(5001).unitCents, 871000);
  assert.equal(price().unitCents, null);
});

test('agrupa critérios, preserva centavos, distingue lacuna e produto indisponível', () => {
  const input = { productIds, measures: { population: 5000, revenueCents: 100000000, employees: 30 } };
  const special: ProductRate = {
    ...rates[0]!,
    baseCents: 1,
    owner: { ...owner, criterion: 'revenueCents' },
    bands: [
      { min: 0, max: 100000000, factor: 15000 },
      { min: 100000001, max: null, factor: 25000 },
    ],
  };
  const calc = (changes: Partial<ProductRate>) =>
    suggestPrices(input, [{ ...special, ...changes }, ...rates.slice(1)]);
  assert.equal(calc({}).unitCents, 500002);
  input.measures.revenueCents++;
  assert.equal(calc({}).unitCents, 500003);
  assert.deepEqual(calc({}).measures, { revenueCents: 100000001, population: 5000 });
  for (const patch of [
    { owner: null },
    { archived: true },
    { baseCents: null },
    { bands: [{ min: 100000002, max: null, factor: 10000 }] },
  ]) {
    assert.equal(calc(patch).unitCents, null);
    assert.ok(calc(patch).products[0]?.problem);
  }
  assert.throws(() => suggestPrices(input, []), /indisponível/);
  assert.equal(
    suggestionInput.safeParse({ ...input, productIds: [...productIds, productIds[0]] }).success,
    false,
  );
  assert.equal(suggestionInput.safeParse({ ...input, baseCents: 123 }).success, false);
});

test('rejeita faixas sobrepostas, invertidas, abertas intermediárias ou sem fator positivo', () => {
  const rule = { name: 'Regra', criterion: 'population', version: 0, active: true, products: [], bands };
  assert.ok(ruleInput.safeParse(rule).success);
  for (const max of [5001, null, -1]) {
    assert.equal(ruleInput.safeParse({ ...rule, bands: [{ ...bands[0], max }, bands[1]] }).success, false);
  }
  for (const change of [{ min: 5001 }, { factor: 0 }, { factor: 123.45 }])
    assert.equal(ruleInput.safeParse({ ...rule, bands: [{ ...bands[0], ...change }] }).success, false);
});
