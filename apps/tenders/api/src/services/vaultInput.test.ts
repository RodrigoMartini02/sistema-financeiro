import assert from 'node:assert/strict';
import test from 'node:test';
import { TEST_DOCUMENT_TYPES, testDocumentType } from './documentTypesTestSupport';
import { RequestInputError } from '../utils/requestInput';
import {
  MAX_PERSON_NAME_LENGTH,
  assertDocumentFields,
  readDocumentChanges,
  readNewDocumentInput,
  readPersonChanges,
  readPersonInput,
} from './vaultInput';

const readInput = (body: unknown) => readNewDocumentInput(body, TEST_DOCUMENT_TYPES);

// Pedidos do cofre (item 5): pessoas (nome, CPF válido, papéis da lista) e documentos (o tipo do catálogo, a pessoa só no
// grupo Pessoais, emissão sempre obrigatória, vencimento conforme o tipo, emissão até o vencimento).

function assertRejects(read: () => unknown, message: string | RegExp): void {
  assert.throws(
    read,
    (error: unknown) =>
      error instanceof RequestInputError && error.status === 400 && (typeof message === 'string' ? error.message === message : message.test(error.message)),
  );
}

const VALID_CPF = '529.982.247-25';
const PERSON = { name: '  Ana   Souza ', cpf: VALID_CPF, roles: ['SOCIO', 'REPRESENTANTE'] };

test('emissão obrigatória em todo documento e vencimento nos tipos que vencem', () => {
  const documents = [{ type: 'CARTAO_CNPJ' }, { type: 'DECLARACAO' },
    { type: 'CERTIDAO_FGTS' }, { type: 'PROPOSTA_COMERCIAL' }];
  for (const document of documents) {
    const saved = readInput({ ...document, issuedOn: '2026-12-20', validUntil: '2027-02-18' });
    assert.equal(saved.issuedOn, '2026-12-20', document.type);
    assert.equal(saved.validUntil, '2027-02-18', document.type);
    assertRejects(() => readInput({ ...document, validUntil: '2027-02-18' }), 'Informe a data de emissão');
    assertRejects(() => readInput({ ...document, issuedOn: '2026-12-20' }), 'Informe o vencimento do documento');
    assertRejects(() => readInput({ ...document, issuedOn: '2026-12-20', validUntil: '' }), 'Informe o vencimento do documento');
  }
  assertRejects(() => readInput({ type: 'CARTAO_CNPJ', issuedOn: '2026-12-20', validUntil: '2026-12-19' }), 'A emissão não pode ser depois do vencimento');
  assert.deepEqual(readDocumentChanges({ validUntil: '' }).changes, { validUntil: null }, 'a exigência do tipo é conferida com o que ficaria gravado');
  assertRejects(() => readDocumentChanges({ issuedOn: null }), 'Informe a data de emissão');
});

test('vencimento opcional aceita em branco ou com data; tipo que não vence grava sem data, mesmo que ela venha', () => {
  const issuedOn = '2026-12-20';
  for (const document of [{ type: 'PROCURACAO', personId: 1 }, { type: 'REGISTRO_INPI' }, { type: 'ALVARA_FUNCIONAMENTO' }, { type: 'OUTRO_EMPRESA' }]) {
    assert.equal(readInput({ ...document, issuedOn }).validUntil, null, document.type);
    assert.equal(readInput({ ...document, issuedOn, validUntil: '2027-02-18' }).validUntil, '2027-02-18', document.type);
    assertRejects(() => readInput({ ...document, issuedOn, validUntil: '2026-12-19' }), 'A emissão não pode ser depois do vencimento');
  }
  for (const type of ['CONTRATO_SOCIAL', 'ATESTADO_CAPACIDADE', 'BALANCO']) {
    assert.equal(readInput({ type, issuedOn }).validUntil, null, type);
    assert.equal(readInput({ type, issuedOn, validUntil: '2027-02-18' }).validUntil, null, type);
    assertRejects(() => readInput({ type }), 'Informe a data de emissão');
  }
});

test('pessoa: nome sem espaços sobrando, CPF só com os dígitos, papéis e campos opcionais', () => {
  assert.deepEqual(readPersonInput({ ...PERSON, jobTitle: ' Diretora ', email: ' ANA@Exemplo.com ', phone: '(98) 99999-0000' }), {
    name: 'Ana Souza',
    cpf: '52998224725',
    roles: ['SOCIO', 'REPRESENTANTE'],
    jobTitle: 'Diretora',
    email: 'ana@exemplo.com',
    phone: '(98) 99999-0000',
  });
  assert.deepEqual(readPersonInput({ ...PERSON, jobTitle: '', email: '  ' }), {
    name: 'Ana Souza',
    cpf: '52998224725',
    roles: ['SOCIO', 'REPRESENTANTE'],
    jobTitle: null,
    email: null,
    phone: null,
  });
  assert.deepEqual(readPersonInput({ ...PERSON, roles: ['SOCIO', 'SOCIO', 'SOCIO'] }).roles, ['SOCIO'], 'papel repetido vira um só');
});

test('pessoa: recusa nome vazio ou longo, CPF inválido, papel fora da lista ou ausente e e-mail inválido', () => {
  assertRejects(() => readPersonInput({ ...PERSON, name: '   ' }), 'Informe o nome da pessoa');
  assertRejects(() => readPersonInput({ ...PERSON, name: undefined }), 'Informe o nome da pessoa');
  assertRejects(() => readPersonInput({ ...PERSON, name: 'a'.repeat(MAX_PERSON_NAME_LENGTH + 1) }), `Nome: até ${MAX_PERSON_NAME_LENGTH} caracteres`);
  assertRejects(() => readPersonInput({ ...PERSON, cpf: '111.111.111-11' }), 'CPF inválido: confira os 11 dígitos');
  assertRejects(() => readPersonInput({ ...PERSON, cpf: '529.982.247-26' }), 'CPF inválido: confira os 11 dígitos');
  assertRejects(() => readPersonInput({ ...PERSON, cpf: '123' }), 'CPF inválido: confira os 11 dígitos');
  assertRejects(() => readPersonInput({ ...PERSON, cpf: undefined }), 'CPF inválido: confira os 11 dígitos');
  assertRejects(() => readPersonInput({ ...PERSON, cpf: 52998224725 }), 'CPF inválido: confira os 11 dígitos');
  assertRejects(() => readPersonInput({ ...PERSON, roles: [] }), 'Escolha ao menos um papel para a pessoa');
  assertRejects(() => readPersonInput({ ...PERSON, roles: undefined }), 'Escolha ao menos um papel para a pessoa');
  assertRejects(() => readPersonInput({ ...PERSON, roles: 'SOCIO' }), 'Escolha ao menos um papel para a pessoa');
  assertRejects(() => readPersonInput({ ...PERSON, roles: ['SOCIO', 'CHEFE'] }), 'Papel inválido');
  assertRejects(() => readPersonInput({ ...PERSON, roles: [1] }), 'Papel inválido');
  assertRejects(() => readPersonInput({ ...PERSON, email: 'sem-arroba' }), 'Informe um e-mail válido');
  assertRejects(() => readPersonInput({ ...PERSON, jobTitle: 'x'.repeat(81) }), 'Cargo: até 80 caracteres');
  assertRejects(() => readPersonInput({ ...PERSON, phone: '9'.repeat(21) }), 'Telefone: até 20 caracteres');
  assertRejects(() => readPersonInput(null), 'Pedido inválido');
  assertRejects(() => readPersonInput([]), 'Pedido inválido');
});

test('pessoa, edição: só o que veio; vazio limpa o que pode ficar vazio; sem nada, erro', () => {
  assert.deepEqual(readPersonChanges({ name: ' Ana Maria ' }), { name: 'Ana Maria' });
  assert.deepEqual(readPersonChanges({ cpf: VALID_CPF, roles: ['REPRESENTANTE'] }), { cpf: '52998224725', roles: ['REPRESENTANTE'] });
  assert.deepEqual(readPersonChanges({ jobTitle: '', email: null, phone: '' }), { jobTitle: null, email: null, phone: null });
  assertRejects(() => readPersonChanges({}), 'Informe o que alterar');
  assertRejects(() => readPersonChanges({ roles: [] }), 'Escolha ao menos um papel para a pessoa');
  assertRejects(() => readPersonChanges({ cpf: '000.000.000-00' }), 'CPF inválido: confira os 11 dígitos');
});

const DATES = { issuedOn: '2026-11-01', validUntil: '2026-12-01' };

test('documento da empresa: tipo do catálogo, sem pessoa, datas conferidas', () => {
  const input = readInput({ type: 'CERTIDAO_FGTS', ...DATES, description: 'de um cliente antigo' });
  assert.equal(input.type.id, 'CERTIDAO_FGTS');
  assert.equal(input.personId, null);
  assert.equal(input.issuedOn, '2026-11-01');
  assert.equal(input.validUntil, '2026-12-01');
  assert.equal('description' in input, false, 'o campo Descrição saiu: o que ainda chegar é ignorado');

  assertRejects(() => readInput({ type: 'INEXISTENTE', ...DATES }), 'Tipo de documento inválido');
  assertRejects(() => readInput({ ...DATES }), 'Tipo de documento inválido');
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', personId: 5, ...DATES }), 'Este tipo de documento é da empresa e não tem pessoa');
  assert.equal(readInput({ type: 'CERTIDAO_FGTS', personId: null, ...DATES }).personId, null);
});

test('documento: orçamento fora do acervo e emissão até o vencimento', () => {
  assertRejects(() => readInput({ type: 'ORCAMENTO', ...DATES }), 'Tipo de documento inválido');
  assertRejects(
    () => readInput({ type: 'CERTIDAO_FGTS', issuedOn: '2026-12-02', validUntil: '2026-12-01' }),
    'A emissão não pode ser depois do vencimento',
  );
  assert.equal(readInput({ type: 'CERTIDAO_FGTS', issuedOn: '2026-12-01', validUntil: '2026-12-01' }).issuedOn, '2026-12-01');
});

test('documento: datas inválidas ou fora de 1900 a 2100 são recusadas', () => {
  const issuedOn = '2026-01-01';
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', issuedOn, validUntil: '2026-02-30' }), 'Data de vencimento inválida');
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', issuedOn, validUntil: '01/12/2026' }), 'Data de vencimento inválida');
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', issuedOn, validUntil: 20261201 }), 'Data de vencimento inválida');
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', issuedOn, validUntil: '0026-12-01' }), 'Data de vencimento inválida');
  assertRejects(() => readInput({ type: 'CERTIDAO_FGTS', issuedOn, validUntil: '2126-12-01' }), 'Data de vencimento inválida');
  assertRejects(() => readInput({ type: 'CONTRATO_SOCIAL', issuedOn: '1899-12-31', validUntil: '2030-01-01' }), 'Data de emissão inválida');
  assert.equal(readInput({ type: 'CONTRATO_SOCIAL', issuedOn: '1998-05-20', validUntil: '2030-01-01' }).issuedOn, '1998-05-20');
});

test('documento de pessoa (grupo Pessoais): a pessoa é obrigatória e precisa ser um inteiro positivo', () => {
  assert.equal(readInput({ type: 'DOCUMENTO_IDENTIDADE', personId: 7, ...DATES }).personId, 7);
  assertRejects(() => readInput({ type: 'DOCUMENTO_IDENTIDADE', ...DATES }), 'Escolha a pessoa do documento');
  assertRejects(() => readInput({ type: 'DOCUMENTO_IDENTIDADE', personId: null, ...DATES }), 'Escolha a pessoa do documento');
  assertRejects(() => readInput({ type: 'DOCUMENTO_IDENTIDADE', personId: 0, ...DATES }), 'Escolha a pessoa do documento');
  assertRejects(() => readInput({ type: 'DOCUMENTO_IDENTIDADE', personId: 1.5, ...DATES }), 'Escolha a pessoa do documento');
  assertRejects(() => readInput({ type: 'DOCUMENTO_IDENTIDADE', personId: '7', ...DATES }), 'Escolha a pessoa do documento');
  assert.equal(readInput({ type: 'PROCURACAO', personId: 7, ...DATES }).personId, 7, 'tipo padrão do grupo Pessoais');
});

test('documento, edição: só o que veio, vencimento vazio limpa, emissão não limpa e um arquivo novo conta como alteração', () => {
  assert.deepEqual(readDocumentChanges({ validUntil: '2027-01-01' }), { changes: { validUntil: '2027-01-01' }, hasFile: false });
  assertRejects(() => readDocumentChanges({ description: 'x' }), 'Informe o que alterar');
  assert.deepEqual(readDocumentChanges({ file: { name: 'a.pdf', data: 'x' } }), { changes: {}, hasFile: true });
  assert.deepEqual(readDocumentChanges({ type: 'CARTAO_CNPJ', personId: 9, validUntil: '2027-01-01' }), {
    changes: { validUntil: '2027-01-01' },
    hasFile: false,
  });
  assertRejects(() => readDocumentChanges({}), 'Informe o que alterar');
  assertRejects(() => readDocumentChanges({ type: 'CARTAO_CNPJ' }), 'Informe o que alterar');
  assertRejects(() => readDocumentChanges({ validUntil: '2027-13-01' }), 'Data de vencimento inválida');
  assertRejects(() => readDocumentChanges(null), 'Pedido inválido');
});

test('regras sobre o que ficaria gravado (edição): exercício só em Contábeis, vencimento conforme o tipo e emissão até ele', () => {
  const certificate = testDocumentType('CERTIDAO_FGTS');
  const accounting = testDocumentType('BALANCO');
  const fields = { issuedOn: '2026-01-01', validUntil: '2026-12-01' };
  assert.doesNotThrow(() => assertDocumentFields(certificate, fields));
  assert.doesNotThrow(() => assertDocumentFields(accounting, { ...fields, accountingYear: 2025 }));
  assertRejects(() => assertDocumentFields(certificate, { ...fields, accountingYear: 2025 }), /exercício só pode/);
  assertRejects(() => assertDocumentFields(certificate, { ...fields, validUntil: null }), 'Informe o vencimento do documento');
  assert.doesNotThrow(() => assertDocumentFields(accounting, { ...fields, validUntil: null }));
  assertRejects(
    () => assertDocumentFields(certificate, { issuedOn: '2027-01-01', validUntil: '2026-12-01' }),
    'A emissão não pode ser depois do vencimento',
  );
});
