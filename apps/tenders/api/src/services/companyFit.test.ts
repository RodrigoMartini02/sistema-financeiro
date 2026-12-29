import assert from 'node:assert/strict';
import test from 'node:test';
import { fitsCompany, type CompanyFacts, type CompanyFit } from './companyFit';

const company = (change: Partial<CompanyFacts>): CompanyFacts =>
  ({ size: null, legalType: null, legalNature: null, document: null, ...change });
const ltda = company({ size: 'EPP', legalType: 'LTDA', legalNature: 'Sociedade Empresária Limitada', document: '12.345.678/0001-90' });
const mei = company({ size: 'MEI', legalNature: 'Empresário (Individual)', document: '12345678000190' });
const large = company({ size: 'DEMAIS', legalType: 'SA', legalNature: 'Sociedade Anônima Fechada', document: '12345678000270' });
const blank = company({});

/** Uma linha por texto lido nos editais do teste: LTDA de pequeno porte, MEI, S.A. filial e cadastro vazio. */
const cases: [string | null, CompanyFit, CompanyFit, CompanyFit, CompanyFit][] = [
  [null, 'yes', 'yes', 'yes', 'yes'],
  ['ME ou EPP', 'yes', 'yes', 'no', 'unknown'],
  ['exceto ME, EPP e MEI', 'no', 'no', 'yes', 'unknown'],
  ['MEI', 'no', 'yes', 'no', 'unknown'],
  ['empresário individual', 'no', 'yes', 'no', 'unknown'],
  ['sociedade empresária ou EIRELI', 'yes', 'no', 'yes', 'unknown'],
  ['sociedade empresária ou sociedade limitada unipessoal', 'yes', 'no', 'yes', 'unknown'],
  ['sociedade limitada (LTDA)', 'yes', 'no', 'no', 'unknown'],
  ['sociedade por ações', 'no', 'no', 'yes', 'unknown'],
  ['sociedade simples', 'no', 'no', 'no', 'unknown'],
  ['sociedade civil', 'no', 'no', 'no', 'unknown'],
  ['cooperativa', 'no', 'no', 'no', 'unknown'],
  ['empresa estrangeira', 'no', 'no', 'no', 'unknown'],
  ['sucursal, filial ou agência', 'no', 'no', 'yes', 'unknown'],
  ['optante do Simples Nacional', 'unknown', 'unknown', 'unknown', 'unknown'],
  ['itens de areia e brita', 'unknown', 'unknown', 'unknown', 'unknown'],
  ['revendedor ou distribuidor', 'unknown', 'unknown', 'unknown', 'unknown'],
  ['empresa tributada pelo regime não cumulativo de PIS e COFINS', 'unknown', 'unknown', 'unknown', 'unknown'],
];

test('"só para" responde pelo cadastro e fica em dúvida no que não conhece', () => {
  for (const [text, ...expected] of cases) {
    assert.deepEqual([ltda, mei, large, blank].map((facts) => fitsCompany(text, facts)), expected, String(text));
  }
});

test('exceção, lei com barra, matriz e filial, tipo jurídico sem natureza', () => {
  assert.equal(fitsCompany('todos os licitantes, exceto cooperativas', ltda), 'yes');
  assert.equal(fitsCompany('sociedade empresária, salvo S.A.', large), 'no');
  assert.equal(fitsCompany('exceto itens 1 e 2', ltda), 'unknown');
  assert.equal(fitsCompany('beneficiária da LC 123/2006', large), 'no');
  assert.equal(fitsCompany('ME/EPP', ltda), 'yes');
  assert.equal(fitsCompany('matriz e filial', ltda), 'yes');
  assert.equal(fitsCompany('pessoa física', ltda), 'no');
  assert.equal(fitsCompany('empresa individual de responsabilidade limitada', company({ legalType: 'SLU' })), 'yes');
  assert.equal(fitsCompany('EIRELI', company({ legalType: 'LTDA' })), 'unknown');
  assert.equal(fitsCompany('cooperativa', company({ legalType: 'OUTROS', legalNature: 'Cooperativa' })), 'yes');
  assert.equal(fitsCompany('cooperativa', company({ legalType: 'OUTROS' })), 'unknown');
  assert.equal(fitsCompany('sociedade simples', company({ legalNature: 'Sociedade Simples Limitada' })), 'yes');
  assert.equal(fitsCompany('empresário individual', company({ size: 'MEI' })), 'yes');
});
