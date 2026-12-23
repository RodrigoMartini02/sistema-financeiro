import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluate,
  mergeAnalysis,
  newRequirement,
  progress,
  type Candidate,
  type Preparation,
} from './preparationRules';
import { sourceBatches } from './proposalAnalysis';
import { TEST_DOCUMENT_TYPES as catalog } from './documentTypesTestSupport';

const deadline = '2026-12-01';
const type = 'CERTIDAO_FEDERAL';
const file = {
  id: 1,
  type,
  version: 'v1',
  current: true,
  issuedOn: '2026-11-10',
  validUntil: '2027-01-01',
} as Candidate;
test('validade, emissão, revisão, assinatura e versão comercial são independentes', () => {
  const item = newRequirement('Fiscal', type, catalog);
  const status = (change: Partial<Candidate>) => evaluate(item, [{ ...file, ...change }], [], deadline, catalog).status;
  assert.equal(status({}), 'Disponível');
  assert.equal(status({ validUntil: '2026-11-30' }), 'Vencido');
  assert.equal(status({ validUntil: null }), 'Necessita conferência');
  item.maxAgeDays = 10;
  assert.equal(status({}), 'Fora do prazo de emissão');
  item.maxAgeDays = 30;
  item.signature = true;
  assert.equal(status({}), 'Assinatura pendente');
  item.signed = ['1:v1'];
  item.review = { by: 7, at: deadline, versions: item.signed };
  assert.equal(status({}), 'Conferido');
  assert.equal(status({ version: 'v2' }), 'Assinatura pendente');
  assert.equal(status({ outdated: true }), 'Proposta desatualizada');
  item.files = [1];
  assert.equal(status({ current: false }), 'Revisão necessária');
});
test('retificação preserva alterações humanas e não remove itens na leitura parcial', () => {
  const manual = { ...newRequirement('Visita', null, catalog), manual: true, notes: 'Equipe confirmou' };
  const state: Preparation = { items: [manual], complete: false, sources: [], noticeVersion: 'n' };
  const evidence = { source: 1, page: 3, clause: '7', verified: true, excerpt: 'Comprovar regularidade.' };
  const row = { label: 'Federal', type, condition: null, maxAgeDays: null, evidence };
  const result = {
    sources: [{ id: 1, name: 'Edital', downloadId: null, status: 'text' as const, contentHash: 'abc' }],
    items: [],
    complete: true,
    sourcesChanged: false,
    requirements: [
      row,
      { ...row, label: 'Se necessário', condition: 'Consórcio' },
      { ...row, label: 'Garantia', phase: 'Vencedor' },
    ],
  };
  mergeAnalysis(state, result, catalog);
  assert.deepEqual(
    state.items.map((i) => i.scope),
    ['current', 'current', 'evaluate', 'future'],
  );
  const prior = state.items[1]!;
  prior.edited = true;
  prior.notes = 'Validado pela equipe';
  prior.files = [1];
  prior.review = { by: 1, at: deadline, versions: ['1:v1'] };
  state.analysis = 'a';
  mergeAnalysis(state, { ...result, complete: false, requirements: [{ ...row, maxAgeDays: 30 }] }, catalog);
  assert.equal(state.items[0]?.id, manual.id);
  const next = state.items[1]!;
  assert.equal(next.id, prior.id);
  assert.equal(next.notes, prior.notes);
  assert.deepEqual(next.files, [1]);
  assert.equal(next.review, undefined);
  assert.equal(next.scope, 'evaluate');
  assert.equal(state.items.filter((i) => i.removed).length, 0);
  mergeAnalysis(state, { ...result, requirements: [] }, catalog);
  assert.equal(state.items.filter((i) => i.removed).length, 2);
});
test('itens futuros e excluídos não pesam e leitura parcial exige validação', () => {
  const item = newRequirement('Confirmar visita', null, catalog);
  item.notes = 'Visita confirmada';
  item.review = { by: 2, at: deadline, versions: [] };
  const rows = (['current', 'future', 'excluded'] as const).map((scope) =>
    evaluate({ ...item, scope }, [], [], deadline, catalog),
  );
  assert.equal(progress(rows, false).percent, 99);
  assert.equal(progress(rows, true).percent, 100);
  assert.equal(progress(rows, true).total, 1);
  assert.equal(progress([], true).canFinish, false);
});
test('páginas extensas preservam arquivo, paginação e todo o texto nos lotes', () => {
  const body = 'x'.repeat(170);
  const batches = sourceBatches([{ text: 'Edital 1\nPágina 3\n' + body + '\nPágina 4\nfim' }], 45);
  const parts = batches.flat().map((p) => ('text' in p ? p.text : ''));
  assert.ok(parts.length > 3);
  assert.ok(parts.every((p) => p.startsWith('Edital 1\nPágina ') && p.length <= 45));
  assert.equal(parts.map((p) => p.split('\n')[2]).join(''), body + 'fim');
});
test('exigência sem tipo da conta: a sugestão da análise vira "Tipo a criar" até haver documento ou tipo', () => {
  const evidence = { source: 1, page: 2, clause: '9.1', verified: true, excerpt: 'Certidão de registro no CREA.' };
  const state: Preparation = { items: [], complete: false, sources: [], noticeVersion: 'n' };
  mergeAnalysis(state, {
    sources: [{ id: 1, name: 'Edital', downloadId: null, status: 'text' as const, contentHash: 'h' }],
    items: [], complete: true, sourcesChanged: false,
    requirements: [{ label: 'Registro no CREA', type: null, condition: null, maxAgeDays: null, evidence,
      suggestedType: { name: 'Certidão de registro no CREA', page: 'habilitacao' } }],
  }, catalog);
  const item = { ...state.items[0]!, scope: 'current' as const };
  assert.equal(item.category, 'Documentos de habilitação');
  const row = evaluate(item, [], [], deadline, catalog);
  assert.equal(row.status, 'Tipo a criar');
  assert.deepEqual(row.missingType, { name: 'Certidão de registro no CREA', page: 'habilitacao' });
  assert.equal(evaluate({ ...item, type: 'REGISTRO_CONSELHO' }, [], [], deadline, catalog).status, 'Pendente');
  assert.equal(evaluate({ ...item, source: { ...item.source!, suggestedType: null } }, [], [], deadline, catalog).status, 'Pendente');
});
test('documento de pessoa e atestado pedem conferência; declaração assinada não pede assinatura de novo', () => {
  const power = { ...newRequirement('Procuração', 'PROCURACAO', catalog), personId: 3 };
  const powerFile = { ...file, type: 'PROCURACAO', personId: 3, validUntil: null } as Candidate;
  assert.equal(evaluate(power, [powerFile], [], deadline, catalog).status, 'Necessita conferência');
  const declaration = newRequirement('ME/EPP', 'DECLARACAO_ME_EPP', catalog);
  assert.equal(declaration.signature, true);
  assert.equal(declaration.category, 'Declarações');
  const signed = { ...file, type: 'DECLARACAO_ME_EPP', validUntil: null, signatureConfirmedAt: '2026-11-11T10:00:00-03:00' } as Candidate;
  assert.notEqual(evaluate(declaration, [signed], [], deadline, catalog).status, 'Assinatura pendente');
});
