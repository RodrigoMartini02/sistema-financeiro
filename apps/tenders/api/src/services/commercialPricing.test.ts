import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  simulate,
  validateSheet,
  monthlyPrices,
  effectiveVersions,
  simulationInput,
  sheetInput,
} from './commercialPricing';
import { sampleSheet, sampleProduct } from './commercialFixtures.testHelpers';

test('simulador comercial reproduz as oito faixas e todos os limites inclusivos', () => {
  const table = sampleSheet();
  validateSheet(table, table.products);
  const selections = table.products.map((p) => ({ productId: p.id, quantity: '1' }));
  const calculate = (population: number | null) => simulate(table, { population, months: 12, version: 1, selections });
  const expected = [11050, 13850, 18000, 22200, 26300, 34650, 41550, 48500];
  table.rules.bands.forEach(({ min, max }, index) => {
    for (const value of [min, max]) assert.equal(calculate(value).monthly, expected[index]! * 100);
  });
  assert.equal(calculate(null).total, null);
  assert.equal(calculate(300001).total, null);
  const sample = calculate(15000);
  assert.equal(
    sample.items.reduce((sum, r) => sum + r.standaloneCents!, 0),
    2700000,
  );
  assert.equal(sample.monthly, 1800000);
  assert.equal(sample.total, 21600000);
  assert.deepEqual(monthlyPrices(250000, 13000, table.rules), { packageCents: 325000, standaloneCents: 487500 });
  assert.equal(monthlyPrices(12500, 10000, table.rules).packageCents, 15000);
});
test('pacote parcial exige regra explícita e não duplica módulos, apoio ou itens rateados', () => {
  const table = sampleSheet();
  const productId = table.products[0]!.id;
  const input = { version: 1, population: 5001, months: 3, selections: [{ productId, quantity: '1' }] };
  assert.equal(simulate(table, input).monthly, 255000);
  table.rules.partial = true;
  for (const code of ['4.2', '4.13', 'Apoio de 4.6']) {
    const p = sampleProduct(code, 'once', true);
    table.products.push(p);
    table.rules.rates.push({ productId: p.id, base: null, onsite: null, remote: null });
    input.selections.push({ productId: p.id, quantity: '1' });
  }
  assert.equal(simulate(table, input).total, 510000);
  input.selections.push(input.selections[0]!);
  assert.throws(() => simulate(table, input), /repetidos/);
});
test('produção exige volume e tarifa sem fator, as horas têm modalidades distintas', () => {
  const table = sampleSheet();
  const scan = sampleProduct('4.12', 'production'),
    hours = sampleProduct('H', 'hour');
  table.products.push(scan, hours);
  const rate = { productId: scan.id, base: null as number | null, onsite: null, remote: null };
  table.rules.rates.push(rate, { productId: hours.id, base: null, onsite: 16000, remote: 15000 });
  const input = simulationInput.parse({
    version: 1,
    population: null,
    months: 6,
    selections: [
      { productId: scan.id, quantity: '30' },
      { productId: hours.id, quantity: '3', mode: 'onsite' },
      { productId: hours.id, quantity: '2', mode: 'remote' },
    ],
  });
  assert.equal(simulate(table, input).total, null);
  rate.base = 25;
  assert.equal(simulate(table, input).total, 78750);
  input.selections[0]!.quantity = '0';
  assert.equal(simulate(table, input).total, null);
});
test('simulador distingue horas em branco de cotação e considera a quantidade mensal', () => {
  const table = sampleSheet();
  const hour = sampleProduct('H', 'hour');
  table.products.push(hour);
  table.rules.rates.push({ productId: hour.id, base: null, onsite: 16000, remote: null });
  const input = simulationInput.parse({
    version: 1, population: 5001, months: 2,
    selections: [
      { productId: table.products[0]!.id, quantity: '2' },
      { productId: hour.id, quantity: null, mode: 'onsite' },
    ],
  });
  const pending = simulate(table, input);
  assert.equal(pending.total, null);
  assert.equal(pending.items[1]!.reason, 'Quantidade pendente');
  input.selections[1]!.quantity = '0';
  assert.equal(simulate(table, input).total, 1020000);
  input.selections[1]!.mode = 'remote';
  assert.equal(simulate(table, input).total, null);
});
test('vigência e sobreposição, limites de versão e parâmetros monetários', () => {
  const sheet = sampleSheet();
  const { id, products, ...body } = sheet;
  const v2 = { ...sheet, version: 2, start: '2026-03-01', end: '2026-04-30' };
  assert.equal(effectiveVersions([v2, sheet], '2026-02-28')[0]?.version, 1);
  assert.equal(effectiveVersions([sheet, v2], '2026-04-30')[0]?.version, 2);
  assert.deepEqual(effectiveVersions([v2], '2026-05-01'), []);
  assert.throws(() => validateSheet({ ...body, end: '2025-01-01' }, products));
  assert.ok(sheetInput.safeParse(body).success);
  assert.ok(!sheetInput.safeParse({ ...body, rules: { ...body.rules, markup: -1 } }).success);
  body.rules.bands[1]!.min = 5000;
  assert.throws(() => validateSheet(body, products), /sobreposição/);
});
