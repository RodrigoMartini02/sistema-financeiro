import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleProduct, sampleSheet } from '../../../../api/src/services/commercialFixtures.testHelpers';
import { quotePrices, type QuoteInput, type QuoteDetail } from '../../../../api/src/services/commercialQuote';
import { signature } from '../documents/format';
import { quoteDocument } from './quoteDocument';

test('modelo comercial usa uma única revisão para tabelas, destinatário e assinatura institucional', () => {
  const table = sampleSheet();
  const extra = sampleProduct('H', 'hour');
  table.products.push(extra);
  table.rules.rates.push({ productId: extra.id, base: null, remote: 15000, onsite: null });
  const input: QuoteInput = {
    customerId: 'cliente',
    title: 'Oferta',
    date: '2026-01-01',
    validDays: 60,
    salesperson: 'Comercial',
    tableId: table.id,
    version: table.version,
    months: 12,
    population: 15000,
    presentation: 'Empresa',
    object: 'Objeto comercial',
    payment: 'Mensal',
    conditions: '',
    paperId: 'company',
    materialIds: [],
    lines: [
      {
        components: table.products.slice(0, 2).map((p) => ({ productId: p.id })),
        description: 'Solução integrada',
        unit: 'un',
        quantity: '1',
        charge: 'bill',
        discount: 0,
        negotiated: 520000,
      },
      {
        components: [{ productId: extra.id, mode: 'remote' }],
        charge: 'rate',
        description: '',
        unit: 'h',
        quantity: '0',
        discount: 0,
        negotiated: null,
      },
    ],
  };
  const prices = quotePrices(table, 15000, input.months, input.lines);
  const values = {
    'company.name': 'Empresa fictícia',
    'company.cnpj': '00.000.000/0001-00',
    'customer.recipient': 'Ao Município',
    'customer.contact': 'Contato de exemplo',
  };
  const record: QuoteDetail = {
    year: 2026,
    number: 17,
    id: 'teste',
    date: input.date,
    title: input.title,
    customerName: 'Município',
    expires: '2026-03-02',
    total: prices.total,
    revision: 2,
    current: 2,
    change: 2,
    status: 'draft',
    events: [],
    history: [],
    pdfId: null,
    wordId: null,
    snapshot: { model: 1, input, prices, tableName: table.name, values, materials: [], solutions: [], paper: null },
  };
  const { context, writing } = quoteDocument(record);
  assert.equal(context.values['quote.reference'], '17/2026 · Revisão 2');
  assert.equal(context.values['quote.words'], 'sessenta e dois mil e quatrocentos reais');
  assert.equal(context.values['quote.total'], 'R$ 62.400,00');
  assert.deepEqual(context.grids['quote.recurring'][1], [
    '1',
    'Solução integrada',
    'un',
    '1 × 12',
    '5.200,00',
    '62.400,00',
  ]);
  assert.deepEqual(context.grids['quote.services'][1].slice(3), ['0', '150,00', '0,00']);
  assert.match(context.grids['quote.services'][1][1], /apenas cotado/);
  assert.deepEqual(signature(writing.layout, context), ['Empresa fictícia', 'CNPJ nº 00.000.000/0001-00']);
  assert.match(JSON.stringify(writing.body), /customer.contact/);
  table.products[0].name = 'Nome alterado';
  table.rules.rates[0].base = 999;
  assert.deepEqual(quoteDocument(record), { context, writing });
});
