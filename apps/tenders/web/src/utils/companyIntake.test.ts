import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeCompanyFile } from './companyIntake';
import { companyReadiness, suggestedTerms } from './companyReadiness';
import { parseSearchSubmission } from './searchKeywords';
import { matchContract, preparePartners } from './partnerImport';
import type { CompanyProfile, DocumentTypeInfo, VaultDocument } from '../types';

const type = (id: string, name: string, overrides: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo => ({
  id, name, page: 'habilitacao', owner: 'EMPRESA', validityRequired: false, defaultValidityDays: null, latestOnly: true,
  accountingYear: false, linksContract: false, issuerUrl: null, archived: false, ...overrides,
});
const TYPES = [
  type('CERTIDAO_TRABALHISTA', 'CNDT', { validityRequired: true }),
  type('CERTIDAO_FEDERAL', 'Certidão Negativa de Débitos Federais', { validityRequired: true }),
  type('CERTIDAO_ESTADUAL', 'CND Estadual', { validityRequired: true }),
  type('CERTIDAO_MUNICIPAL', 'CND Municipal', { validityRequired: true }),
  type('CERTIDAO_FGTS', 'Certificado de Regularidade do FGTS', { validityRequired: true }),
  type('BALANCO', 'Balanço patrimonial', { accountingYear: true }),
  type('ATESTADO_CAPACIDADE', 'Atestado de capacidade técnica', { linksContract: true, latestOnly: false }),
  type('CONTRATO_SOCIAL', 'Contrato social e alterações'),
  type('CNH', 'Documento de identidade', { owner: 'PESSOA' }),
  type('ANTIGO', 'Certidão estadual antiga', { archived: true }),
];
const company = { document: '11222333000181', legalName: 'Exemplo Ltda.' };
const pages = (text: string) => [{ page: 1, text }];
const inspect = (text: string) => analyzeCompanyFile('arquivo.pdf', pages(text), company, [], TYPES);
const header = 'CNPJ 11.222.333/0001-81 Exemplo Ltda. ';

test('datas impressas, divergências de nome e documentos de outra empresa', () => {
  const cert = 'Certidão Negativa de Débitos Trabalhistas. Emissão 12/01/2025. Válida até 12/07/2025. ';
  const result = inspect(header + cert);
  assert.equal(result.type, 'CERTIDAO_TRABALHISTA');
  assert.equal(result.issuedOn, '2025-01-12');
  assert.equal(result.validUntil, '2025-07-12');
  assert.equal(result.differentCompany, false);
  assert.equal(inspect('CNPJ 98.765.432/0001-12 ' + cert).differentCompany, true);
  assert.ok(inspect('CNPJ 11.222.333/0001-81 Antiga S.A. ' + cert).warnings.some(s => s.includes('razão social')));
  assert.equal(inspect(header + cert + 'Validade 11/08/2025').validUntil, '');
});

test('documentos pessoais só recebem sugestão com nome e CPF de uma única pessoa', () => {
  const people = [{ id: 1, name: 'João Garcia', cpf: '12345678909' }, { id: 2, name: 'Alice Ferreira', cpf: '52998224725' }];
  const read = (value: string) => analyzeCompanyFile('arquivo.pdf', pages('CARTEIRA NACIONAL DE HABILITAÇÃO ' + value), company, people, TYPES);
  assert.equal(read('JOAO GARCIA CPF 123.456.789-09').type, 'CNH');
  assert.equal(read('JOAO GARCIA CPF 123.456.789-09').personId, '1');
  assert.equal(read('Alice Ferreira CPF 123.456.789-09').personId, '');
  assert.equal(read('João Garcia CPF 123.456.789-09 Alice Ferreira CPF 52998224725').personId, '');
});

test('distingue certidões, exercício, dados financeiros e serviços dos atestados', () => {
  for (const [title, id] of [['Certidão Estadual', 'ESTADUAL'], ['Certidão Municipal', 'MUNICIPAL'],
    ['Créditos tributários federais', 'FEDERAL'], ['Certificado de regularidade do FGTS', 'FGTS']]) {
    assert.equal(inspect(header + title).type, 'CERTIDAO_' + id);
  }
  const balance = inspect(header + 'Balanço patrimonial. Exercício 2025. Ativo total R$ 90.000,00');
  assert.equal(balance.type, 'BALANCO');
  assert.equal(balance.year, '2025');
  assert.ok(balance.summary.includes('ATIVO TOTAL 90.000,00'));
  const evidence = inspect(header + 'Atestado de capacidade técnica. Contratante Município. Objeto: Manutenção elétrica. Serviços de pintura.');
  assert.equal(evidence.type, 'ATESTADO_CAPACIDADE');
  assert.match(evidence.description, /MANUTENCAO ELETRICA/);
  assert.equal(evidence.summary.length, 3);
});

test('não mistura as qualificações de sócios do mesmo contrato', () => {
  const text = header + 'Contrato social. NIRE 12345678901. Capital social R$ 90.000,00. ' +
    'João Garcia, brasileiro, solteiro, RG 12345 SSP/PR, CPF 123.456.789-09, residente na Rua Azul, 8, CEP 01001-000. ' +
    'Alice Ferreira, casada, CPF 529.982.247-25.';
  const rows = preparePartners([{ name: 'João Garcia', role: 'SOCIO', cpfMiddle: '456789' },
    { name: 'Alice Ferreira', role: 'SOCIO_ADMINISTRADOR', cpfMiddle: '982247' }], []);
  const result = matchContract(rows, pages(text), company.document);
  assert.equal(result[0].details?.maritalStatus, 'SOLTEIRO');
  assert.equal(result[0].details?.rgState, 'PR');
  assert.equal(result[0].details?.zipCode, '01001-000');
  assert.equal(result[1].details?.maritalStatus, 'CASADA');
  assert.equal(result[1].details?.rg, undefined);
  assert.deepEqual(inspect(text).summary, ['NIRE 12345678901', 'Capital 90.000,00']);
});

test('leitura só sugere tipos ativos da conta e, sem tipo compatível, deixa a escolha para a pessoa', () => {
  assert.equal(inspect(header + 'Contrato social consolidado. NIRE 12345678901.').type, 'CONTRATO_SOCIAL');
  assert.equal(analyzeCompanyFile('arquivo.pdf', pages(header + 'Certidão Estadual'), company, []).type, '');
  assert.equal(inspect(header + 'Certidão de falência e recuperação judicial').type, '', 'a conta não tem esse tipo');
});

test('checklist ignora via vencida ou histórica e buscas combinam atividades e atestado', () => {
  const profile = { ...company, mainCnae: { code: '7112000', description: 'Serviços de engenharia' },
    secondaryCnaes: [{ code: '7111100', description: 'Serviços de arquitetura' }] } as CompanyProfile;
  const docs = [{ type: 'ATESTADO_CAPACIDADE', status: 'VALID', current: true, description: 'Objeto Manutenção elétrica' },
    { type: 'BALANCO', status: 'EXPIRED', current: true },
    { type: 'BALANCO', status: 'VALID', current: false }] as VaultDocument[];
  const readiness = companyReadiness(profile, [], docs, TYPES);
  assert.equal(readiness.progress, 17);
  assert.equal(readiness.checks.find(check => check.label === 'Regularidade fiscal')?.hint, '0 de 5 certidões vigentes');
  assert.equal(companyReadiness(profile, [], docs, []).checks.find(check => check.label === 'Regularidade fiscal')?.hint,
    'Cadastre os tipos de certidão com validade');
  assert.deepEqual(suggestedTerms(profile, docs, TYPES), ['engenharia', 'manutenção elétrica', 'arquitetura']);
  assert.deepEqual(suggestedTerms(profile, docs), ['engenharia', 'arquitetura'], 'sem o catálogo, não há atestado');
});

test('sugestões não repetem palavras, ignoram atestados anteriores e entram na pesquisa só por escolha', () => {
  const profile = { mainCnae: { code: '1', description: 'Serviços de programação' },
    secondaryCnaes: [{ code: '2', description: 'PROGRAMACAO, consultoria' }] };
  const docs = [
    { type: 'ATESTADO_CAPACIDADE', current: false, description: 'Atividade antiga' },
    { type: 'ATESTADO_CAPACIDADE', current: true, description: 'Objeto Desenvolvimento' },
  ] as VaultDocument[];
  const suggestions = suggestedTerms(profile, docs, TYPES);
  assert.deepEqual(suggestions, ['programação', 'desenvolvimento', 'consultoria']);
  const selected = [suggestions[1]!];
  assert.deepEqual(parseSearchSubmission('Software, desenvolvimento', selected), {
    kind: 'keywords', terms: ['desenvolvimento', 'Software'],
  });
  assert.deepEqual(selected, ['desenvolvimento']);
});

test('sugestões respeitam o limite de 16 e aceitam uma empresa sem dados', () => {
  const empty = { mainCnae: null, secondaryCnaes: [] };
  assert.deepEqual(suggestedTerms(empty, []), []);
  const secondaryCnaes = Array.from({ length: 21 }, (_, index) => ({ code: String(index), description: 'Ramo ' + index }));
  assert.equal(suggestedTerms({ ...empty, secondaryCnaes }, []).length, 16);
});
