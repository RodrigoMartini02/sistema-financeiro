import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_DOCUMENT_TYPES,
  DOCUMENT_OWNERS,
  DOCUMENT_PAGES,
  DOCUMENT_STATUSES,
  DOCUMENT_TYPE_CODE,
  PERSON_ROLES,
  PERSON_ROLE_IDS,
  TENDER_NOTIFICATION_TYPES,
  findDocumentType,
  isAccountingDocument,
  isPrivateDocument,
} from './domains';
import { readDocumentTypeInput, requireActiveType } from './services/documentTypes';
import { TEST_DOCUMENT_TYPES } from './services/documentTypesTestSupport';

// Os tipos são da conta (migration 0031). Aqui ficam os exemplos iniciais e as regras de entrada do cadastro.

test('exemplos iniciais: um por página, códigos válidos e nomes únicos', () => {
  assert.deepEqual(DEFAULT_DOCUMENT_TYPES.map((type) => type.page), [...DOCUMENT_PAGES]);
  for (const type of DEFAULT_DOCUMENT_TYPES) {
    assert.match(type.id, DOCUMENT_TYPE_CODE);
    assert.ok((DOCUMENT_OWNERS as readonly string[]).includes(type.owner));
    assert.equal(type.archived, false);
    if (type.defaultValidityDays !== null) assert.ok(type.validityRequired);
  }
  assert.equal(new Set(DEFAULT_DOCUMENT_TYPES.map((type) => type.name)).size, DEFAULT_DOCUMENT_TYPES.length);
});

test('cadastro de tipo: página obrigatória, prazo só com validade e regras por página e titular', () => {
  assert.throws(() => readDocumentTypeInput({ name: 'Certidão do CREA' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: ' ', page: 'habilitacao' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: 'X', page: 'outra' }), /Confira/);
  const crea = readDocumentTypeInput({ name: ' Certidão do CREA ', page: 'habilitacao', validityRequired: true, defaultValidityDays: 365 });
  assert.equal(crea.name, 'Certidão do CREA');
  assert.equal(crea.owner, 'EMPRESA');
  assert.equal(crea.defaultValidityDays, 365);
  assert.equal(readDocumentTypeInput({ name: 'Y', page: 'habilitacao', defaultValidityDays: 30 }).defaultValidityDays, null);
  assert.throws(() => readDocumentTypeInput({ name: 'Orçamento', page: 'orcamento', owner: 'PESSOA' }), /empresa/);
  assert.throws(() => readDocumentTypeInput({ name: 'Decl', page: 'declaracoes', accountingYear: true }), /exercício/);
  assert.throws(() => readDocumentTypeInput({ name: 'RG', page: 'habilitacao', owner: 'PESSOA', linksContract: true }), /pessoa/);
  assert.equal(readDocumentTypeInput({ name: 'Z', page: 'habilitacao', issuerUrl: '' }).issuerUrl, null);
  assert.throws(() => readDocumentTypeInput({ name: 'Z', page: 'habilitacao', issuerUrl: 'ftp://x.gov.br' }), /Confira/);
  assert.throws(() => readDocumentTypeInput({ name: 'Z', page: 'habilitacao', extra: true }), /Confira/);
});

test('tipo pelo código e tipo ativo: arquivado e desconhecido não servem para novos documentos', () => {
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, 'CERTIDAO_FGTS')?.name, 'Certificado de Regularidade do FGTS');
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, 'NAO_EXISTE'), undefined);
  assert.equal(findDocumentType(TEST_DOCUMENT_TYPES, ''), undefined);
  assert.equal(requireActiveType(TEST_DOCUMENT_TYPES, 'PROCURACAO').owner, 'PESSOA');
  const archived = TEST_DOCUMENT_TYPES.map((type) => type.id === 'PROCURACAO' ? { ...type, archived: true } : type);
  assert.throws(() => requireActiveType(archived, 'PROCURACAO'), /tipo/);
  assert.throws(() => requireActiveType(TEST_DOCUMENT_TYPES, 'NAO_EXISTE'), /tipo/);
  assert.equal(isAccountingDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'BALANCO_PATRIMONIAL')), true);
  assert.equal(isPrivateDocument(findDocumentType(TEST_DOCUMENT_TYPES, 'DOCUMENTO_IDENTIDADE')), true);
  assert.equal(isPrivateDocument(undefined), false);
});

test('papéis da pessoa, situações do documento e avisos de vencimento', () => {
  assert.equal(new Set(PERSON_ROLES.map((role) => role.id)).size, PERSON_ROLES.length);
  assert.deepEqual([...PERSON_ROLE_IDS], PERSON_ROLES.map((role) => role.id));
  assert.deepEqual([...DOCUMENT_STATUSES], ['VALID', 'EXPIRING', 'EXPIRED']);
  assert.ok((TENDER_NOTIFICATION_TYPES as readonly string[]).includes('DOCUMENTO_VENCE_30D'));
  assert.ok((TENDER_NOTIFICATION_TYPES as readonly string[]).includes('DOCUMENTO_VENCE_7D'));
});
