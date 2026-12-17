import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleProduct, sampleSheet } from './commercialFixtures.testHelpers';
import { quotePrices, checkIssue, currentStatus, expiration, quoteInput, type QuoteLine } from './commercialQuote';

const sheet = sampleSheet();
const setup = sampleProduct('IMP', 'once'),
  hour = sampleProduct('H', 'hour'),
  production = sampleProduct('AC', 'production'),
  included = sampleProduct('INC', 'once', true);
setup.profile.service = 'implementation';
for (const product of [setup, hour, production, included]) {
  sheet.products.push(product);
  sheet.rules.rates.push({ productId: product.id, base: null, onsite: null, remote: null });
}
const component = (index: number) => ({ productId: sheet.products[index]!.id });
function line(index: number | number[], price: number | null, count = 1, mode?: 'onsite' | 'remote'): QuoteLine {
  return {
    components: [index].flat().map((i) => ({ ...component(i), mode })),
    unit: '',
    description: '',
    quantity: String(count),
    negotiated: price === null ? null : Math.round(price * 100),
    discount: 0,
    charge: count === 0 ? 'rate' : 'bill',
  };
}
const calculate = (...lines: QuoteLine[]) => quotePrices(sheet, 15000, 12, lines);
test('orçamento agrupado preserva a sugestão e a negociação, total de 42.800', () => {
  const result = calculate(
    line([0, 1, 2], 2500),
    line(9, 5000),
    line(10, 160, 30, 'onsite'),
    line(10, 150, 20, 'remote'),
  );
  assert.equal(result.total, 4280000);
  assert.equal(result.items[0]?.components.length, 3);
  assert.notEqual(result.items[0]?.suggested, 250000);
  assert.equal(result.words, 'quarenta e dois mil e oitocentos reais');
  checkIssue(result, structuredClone(result));
  assert.throws(() => checkIssue(result, { ...result, total: 1 }));
  assert.throws(() => checkIssue(result, { ...result, services: 1 }));
});
test('horas apenas cotadas preservam tarifas, total de 59.000', () => {
  const result = calculate(line(0, 4500), line(9, 5000), line(10, 160, 0, 'onsite'), line(10, 150, 0, 'remote'));
  assert.deepEqual(
    result.items.slice(2).map((item) => [item.unitCents, item.total]),
    [
      [16000, 0],
      [15000, 0],
    ],
  );
  assert.equal(result.total, 5900000);
});
test('duas mensalidades, implantação e horas por modalidade somam 294.400', () => {
  const result = calculate(
    line(0, 5500),
    line(1, 14500),
    line(9, 30000),
    line(10, 200, 50, 'onsite'),
    line(10, 180, 80, 'remote'),
  );
  assert.equal(result.items[0]?.total, 6600000);
  assert.deepEqual(
    [result.monthly, result.period, result.services, result.total],
    [2000000, 24000000, 5440000, 29440000],
  );
});
test('implantação inclusa sem cobrança, total de 62.400', () => {
  const result = calculate(line(0, 5200), { ...line(9, null), charge: 'included' });
  assert.equal(result.total, 6240000);
  assert.equal(result.items[1]?.service, 'implementation');
  assert.equal(result.items[1]?.total, 0);
});
test('desconto explícito uma vez, inclusive centavos e valor por extenso', () => {
  const result = calculate({ ...line(9, 10.01), discount: 1000 });
  assert.equal(result.total, 901);
  assert.equal(result.words, 'nove reais e um centavo');
  assert.throws(() => calculate(line([0, 1], 2500), line(0, 300)));
  assert.throws(() => calculate(line(12, 300)));
  assert.throws(() => calculate(line([0, 9], 300)));
  assert.throws(() => calculate({ ...line(10, 120, 1, 'remote'), charge: 'rate' }));
});
test('produção mínima e tarifa pendente não viram gratuidade', () => {
  for (const item of [line(11, null), { ...line(11, 2), quantity: null }, line(10, null, 0, 'remote')]) {
    const result = calculate(item);
    assert.equal(result.words, null);
    assert.equal(result.total, null);
    assert.throws(() => checkIssue(result, result));
  }
  assert.equal(calculate(line(11, 2, 30)).total, 6000);
});
test('validade inclui último dia, mantém estados concluídos e não recebe totais do cliente', () => {
  const expiry = expiration('2026-12-17', 60);
  assert.equal(expiry, '2027-02-15');
  for (const status of ['draft', 'sent', 'negotiation', 'approved', 'rejected'] as const) {
    assert.equal(currentStatus(status, expiry, expiry), status);
    assert.equal(
      currentStatus(status, expiry, '2027-02-16'),
      ['approved', 'rejected'].includes(status) ? status : 'expired',
    );
  }
  const input = {
    customerId: setup.id,
    tableId: sheet.id,
    title: 'Teste',
    date: sheet.start,
    validDays: 60,
    salesperson: 'Equipe',
    months: 12,
    version: 1,
    presentation: '',
    object: 'Serviços',
    conditions: '',
    payment: 'Mensal',
    paperId: 'company',
    materialIds: [],
    lines: [line(0, 5)],
  };
  assert.ok(quoteInput.safeParse(input).success);
  for (const patch of [{ object: '' }, { accountId: 2 }, { total: 1 }, { months: 0 }])
    assert.ok(!quoteInput.safeParse({ ...input, ...patch }).success);
});
