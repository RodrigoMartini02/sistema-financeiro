import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProposalDocument } from '../services/proposalDraftService';
import { proposalDocumentIssue, proposalRequirementIssue } from './proposalDocuments';

const certificate: ProposalDocument = {
  id: 1, type: 'CERTIDAO_FALENCIA', personId: null, fileName: 'certidao.pdf',
  issuedOn: '2026-10-01', validUntil: null, reviewOn: '2026-12-30',
};

test('prazo interno não determina o resultado da conferência para o edital', () => {
  assert.equal(proposalDocumentIssue(certificate, '2027-01-05'), 'Confira o prazo exigido pelo edital');
  assert.equal(proposalDocumentIssue(certificate, '2026-12-30', 90), null);
  assert.equal(proposalDocumentIssue(certificate, '2026-12-01', 60), 'Fora do prazo de emissão exigido');
  assert.equal(proposalDocumentIssue({ ...certificate, validUntil: '2026-12-15' }, '2026-12-16', 90), 'Vencido na data de conferência');
  assert.equal(proposalDocumentIssue(certificate, '2026-09-30', 90), 'Emitido após a data de conferência');
});

test('aponta arquivos faltantes e aceita a via selecionada que atende o prazo', () => {
  const requirement = { type: certificate.type, maxAgeDays: 60 };
  assert.equal(proposalRequirementIssue(requirement, [], '2026-12-01'), 'Selecione um documento deste tipo');
  assert.equal(proposalRequirementIssue(requirement, [
    certificate, { ...certificate, id: 2, issuedOn: '2026-10-10' },
  ], '2026-12-01'), null);
  assert.equal(proposalDocumentIssue({ ...certificate, type: 'DECLARACAO' }, '2026-12-01'), 'Assinatura pendente');
});
