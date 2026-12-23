import assert from 'node:assert/strict';
import test from 'node:test';
import { readProposalDraftInput as readDraft } from './proposalDrafts';
import { TEST_DOCUMENT_TYPES } from './documentTypesTestSupport';

const readProposalDraftInput = (body: unknown) => readDraft(body, TEST_DOCUMENT_TYPES);
import { priceProposalLine, type ProposalLine } from './proposalPricing';

const sample: ProposalLine = {
  number: '1', description: 'Serviço', unit: 'hora', quantity: '2.5',
  unitPrice: '19.995', discount: '10', total: null, basis: 'price',
};

test('proposta: aplica desconto antes de arredondar cada linha em centavos', () => {
  const result = priceProposalLine(sample);
  assert.ok('line' in result);
  assert.equal(result.line.total, '44.99');
  assert.equal(result.cents, 4499n);
});

test('proposta: total digitado define a base de cálculo e permite reabrir um rascunho', () => {
  const input = readProposalDraftInput({
    title: 'Proposta', revision: 0,
    items: [{ ...sample, basis: 'total', quantity: '3', discount: null, total: '100.00' }],
  });
  assert.equal(input.items[0]?.unitPrice, '33.333333');
  assert.equal(input.items[0]?.total, '100.00');
  assert.deepEqual(readProposalDraftInput(input), input);
});

test('proposta: rascunho incompleto, desconto integral e limites inválidos', () => {
  const input = readProposalDraftInput({ title: 'Rascunho', revision: 0, items: [{ ...sample, quantity: null }] });
  assert.equal(input.items[0]?.total, null);
  const draft = { title: 'Proposta', revision: 0 };
  assert.throws(() => readProposalDraftInput({ ...draft, items: [{ ...sample, quantity: '0' }] }), /maior que zero/);
  assert.throws(() => readProposalDraftInput({ ...draft, items: [{ ...sample, unitPrice: '-40' }] }), /Confira/);
  assert.throws(() => readProposalDraftInput({ ...draft, items: [{ ...sample, discount: '101' }] }), /entre 0% e 100%/);
  assert.throws(() => readProposalDraftInput({
    ...draft, items: [{ ...sample, basis: 'total', total: '1', discount: '100' }],
  }), /deve ser zero/);
  assert.equal(readProposalDraftInput({ ...draft, items: [{ ...sample, discount: '100' }] }).items[0]?.total, '0.00');
});
