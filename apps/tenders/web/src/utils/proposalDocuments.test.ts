import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProposalDocument } from '../services/proposalDraftService';
import type { DocumentTypeInfo, VaultDocument } from '../types';
import { matchProposalDocuments, proposalDocumentIssue, proposalRequirementIssue } from './proposalDocuments';

const type = (id: string, overrides: Partial<DocumentTypeInfo>): DocumentTypeInfo => ({
  id, name: id, page: 'habilitacao', group: 'EMPRESA', system: false, archived: false, ...overrides,
});
const TYPES = [type('CERTIDAO_FALENCIA', { group: 'CERTIDOES' }), type('DECLARACAO', { page: 'declaracoes' })];

const certificate: ProposalDocument = {
  id: 1, type: 'CERTIDAO_FALENCIA', personId: null, fileName: 'certidao.pdf',
  issuedOn: '2026-10-01', validUntil: '2027-06-30',
};

test('conferência para o edital: vencimento, prazo de emissão e emissão depois da data', () => {
  assert.equal(proposalDocumentIssue(certificate, '2027-01-05'), null);
  assert.equal(proposalDocumentIssue(certificate, '2027-01-05', null, TYPES), null, 'sem prazo de emissão, o vencimento basta');
  assert.equal(proposalDocumentIssue(certificate, '2027-07-01', null, TYPES), 'Vencido na data de conferência');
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
  assert.equal(proposalDocumentIssue({ ...certificate, type: 'DECLARACAO' }, '2026-12-01', null, TYPES), 'Assinatura pendente');
});

test('sugere a via válida mais recente e preserva o arquivo selecionado na proposta', () => {
  const newer = { ...certificate, id: 2, validUntil: '2027-03-15', version: 'nova', current: true } as VaultDocument;
  const prior = { ...newer, id: 1, version: 'anterior', supersededAt: '2026-11-15' };
  const requirement = {
    label: 'Certidão negativa de falência', type: certificate.type, maxAgeDays: 90, condition: null,
    evidence: { source: 1, page: 1, clause: '8.1', verified: true, excerpt: 'Certidão emitida em até 90 dias.' },
  };
  const match = (selected: ProposalDocument[], available: VaultDocument[], date = '2026-12-01') =>
    matchProposalDocuments([requirement], available, selected, date, null, TYPES)[0];
  assert.deepEqual(match([], [prior, newer]), { status: 'Localizado', document: newer });
  assert.deepEqual(match([prior], [prior, newer]), { status: 'Selecionado', document: prior });
  const latest = { ...newer, id: 3 };
  assert.deepEqual(match([], [newer, latest]), { status: 'Localizado', document: latest }, 'mesma emissão: o último enviado');
  assert.deepEqual(match([], [{ ...latest, issuedOn: '2026-09-15' }, newer]), { status: 'Localizado', document: newer }, 'a emissão mais nova');
  assert.equal(match([], [newer], '2027-01-01')?.status, 'Pendente');
  assert.equal(matchProposalDocuments([{ ...requirement, condition: 'Apenas lote 2' }], [newer], [], '2026-12-01', null, TYPES)[0]?.status, 'Conferir');
  assert.equal(matchProposalDocuments([{ ...requirement, evidence: { ...requirement.evidence, verified: false } }],
    [newer], [], '2026-12-01', null, TYPES)[0]?.status, 'Conferir');
});
