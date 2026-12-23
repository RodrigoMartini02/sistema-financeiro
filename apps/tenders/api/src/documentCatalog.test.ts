import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DOCUMENT_TYPES,
  DOCUMENT_GROUPS,
  DOCUMENT_PAGES,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPE_CODE,
  PERSON_ROLES,
  PERSON_ROLE_IDS,
  SYSTEM_DOCUMENT_TYPES,
  TENDER_NOTIFICATION_TYPES,
  findDocumentType,
  isAccountingDocument,
  isCertificateDocument,
  isContractEvidenceDocument,
  isPersonalDocument,
} from './domains';
import { readDocumentTypeInput, requireActiveType } from './services/documentTypes';
import { TEST_DOCUMENT_TYPES } from './services/documentTypesTestSupport';

// Os tipos são da conta (migrations 0031 e 0035). Aqui ficam os tipos padrão, os exemplos e as regras de entrada do cadastro.

test('tipos padrão do sistema: todos de habilitação, códigos válidos, nomes únicos e marcados como padrão', () => {
  assert.equal(SYSTEM_DOCUMENT_TYPES.length, 9);
  for (const type of SYSTEM_DOCUMENT_TYPES) {
    assert.match(type.id, DOCUMENT_TYPE_CODE);
    assert.equal(type.page, 'habilitacao');
    assert.ok((DOCUMENT_GROUPS as readonly string[]).includes(type.group));
    assert.equal(type.system, true);
    assert.equal(type.archived, false);
  }
  const names = [...SYSTEM_DOCUMENT_TYPES, ...DEFAULT_DOCUMENT_TYPES].map((type) => type.name.toLowerCase());
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(SYSTEM_DOCUMENT_TYPES.filter(isPersonalDocument).map((type) => type.id),
    ['DOCUMENTO_PESSOAL', 'VINCULO_EMPRESA', 'CERTIFICACAO', 'PROCURACAO']);
  assert.deepEqual(SYSTEM_DOCUMENT_TYPES.filter(isAccountingDocument).map((type) => type.id), ['BALANCO']);
});

test('exemplos iniciais: um por página fora da habilitação, editáveis e do grupo Empresa', () => {
  assert.deepEqual(DEFAULT_DOCUMENT_TYPES.map((type) => type.page), DOCUMENT_PAGES.filter((page) => page !== 'habilitacao'));
  for (const type of DEFAULT_DOCUMENT_TYPES) {
    assert.match(type.id, DOCUMENT_TYPE_CODE);
    assert.equal(type.group, 'EMPRESA');
    assert.equal(type.system, false);
  }
});

test('cadastro de tipo: só nome, página e grupo; grupo diferente de Empresa só na habilitação', () => {
  assert.throws(() => readDocumentTypeInput({ name: 'Certidão do CREA' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: ' ', page: 'habilitacao' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: 'X', page: 'outra' }), /Confira/);
  assert.deepEqual(readDocumentTypeInput({ name: ' Certidão do CREA ', page: 'habilitacao', group: 'CERTIDOES' }),
    { name: 'Certidão do CREA', page: 'habilitacao', group: 'CERTIDOES' });
  assert.equal(readDocumentTypeInput({ name: 'Y', page: 'habilitacao' }).group, 'EMPRESA');
  assert.throws(() => readDocumentTypeInput({ name: 'Decl', page: 'declaracoes', group: 'CONTABEIS' }), /grupo só vale/);
  assert.throws(() => readDocumentTypeInput({ name: 'Z', page: 'habilitacao', group: 'OUTRO' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: 'Z', page: 'habilitacao', validityRequired: true }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: 'Z', page: 'habilitacao', owner: 'PESSOA' }), /Confira/);
});

test('tipo pelo código e tipo ativo; o grupo decide pessoa, exercício e atestado', () => {
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, 'CERTIDAO_FGTS')?.name, 'Certificado de Regularidade do FGTS');
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, 'NAO_EXISTE'), undefined);
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, ''), undefined);
  assert.equal(requireActiveType(TEST_DOCUMENT_TYPES, 'PROCURACAO').group, 'PESSOAIS');
  const archived = TEST_DOCUMENT_TYPES.map((type) => type.id === 'PROCURACAO' ? { ...type, archived: true } : type);
  assert.throws(() => requireActiveType(archived, 'PROCURACAO'), /tipo/);
  assert.throws(() => requireActiveType(TEST_DOCUMENT_TYPES, 'NAO_EXISTE'), /tipo/);
  assert.equal(isAccountingDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'BALANCO_PATRIMONIAL')), true);
  assert.equal(isPersonalDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'DOCUMENTO_IDENTIDADE')), true);
  assert.equal(isPersonalDocument(undefined), false);
  assert.equal(isCertificateDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'ATESTADO_CAPACIDADE')), true);
  assert.equal(isContractEvidenceDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'CONTRATO_ATESTADO')), true);
  assert.equal(isContractEvidenceDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'ATESTADO_CAPACIDADE')), false);
  assert.equal(isContractEvidenceDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'PROCURACAO')), false);
});

test('papéis da pessoa, situações do documento e o aviso único de vencimento', () => {
  assert.equal(new Set(PERSON_ROLES.map((role) => role.id)).size, PERSON_ROLES.length);
  assert.deepEqual([...PERSON_ROLE_IDS], PERSON_ROLES.map((role) => role.id));
  assert.deepEqual([...DOCUMENT_STATUSES], ['VALID', 'EXPIRING', 'EXPIRED']);
  const documentNotices = TENDER_NOTIFICATION_TYPES.filter((type) => type.startsWith('DOCUMENTO_'));
  assert.deepEqual(documentNotices, ['DOCUMENTO_VENCE_5D']);
});
