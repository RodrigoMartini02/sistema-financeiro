import assert from 'node:assert/strict';
import test from 'node:test';
import { readCertificateDates, readDocumentDates, supportsCertificateReading } from './certificateDates';

const cnpj = '12.345.678/0001-90';
const federal = 'CERTIDÃO NEGATIVA DE DÉBITOS RELATIVOS A CRÉDITOS TRIBUTÁRIOS FEDERAIS E À DÍVIDA ATIVA DA UNIÃO';
const labor = 'CERTIDÃO NEGATIVA DE DÉBITOS TRABALHISTAS';
const fgts = 'Certificado de Regularidade do FGTS - CRF';
const page = (text: string) => ({ page: 2, text });

test('certidão federal evidencia as datas do rótulo e confere CNPJ com máscara', () => {
  const result = readCertificateDates('CERTIDAO_FEDERAL', [page(
    federal + ' CNPJ: ' + cnpj + ' Emitida às 08:21:59 do dia 12/12/2026. Válida até 10/06/2027.',
  )], '12345678000190');
  assert.deepEqual(result.issuedOn, { date: '2026-12-12', page: 2, excerpt: 'Emitida às 08:21:59 do dia 12/12/2026' });
  assert.equal(result.validUntil?.date, '2027-06-10');
  assert.equal(result.warning, undefined);
});

test('CNDT exige modelo e separa expedição, validade e datas ao redor', () => {
  const result = readCertificateDates('CERTIDAO_TRABALHISTA', [page(
    labor + ' CNPJ: ' + cnpj + ' Expedição: 01/07/2026, às 17:00:10. Validade: 28/12/2026. Lei de 07/07/2011.',
  )]);
  assert.equal(result.issuedOn?.date, '2026-07-01');
  assert.equal(result.validUntil?.date, '2026-12-28');
  assert.equal(readCertificateDates('CERTIDAO_FEDERAL', [page(labor + ' Validade: 28/12/2026.')]).validUntil, undefined);
  assert.equal(supportsCertificateReading('toString'), false);
});

test('FGTS extrai o fim da vigência sem usar a consulta ou seu início como emissão', () => {
  const result = readCertificateDates('CERTIDAO_FGTS', [page(
    fgts + ' Inscrição: ' + cnpj + ' Validade: 29/09/2026 a 28/10/2026 Informação obtida em 02/10/2026.',
  )], cnpj);
  assert.equal(result.validUntil?.date, '2026-10-28');
  assert.equal(result.issuedOn, undefined);
});

test('recusa datas inventadas, prazos conflitantes, datas inválidas e CNPJ divergente', () => {
  const prefix = labor + ' CNPJ: ' + cnpj + ' Expedição: 01/07/2026. ';
  for (const suffix of ['Código 28/12/2026', 'Validade: 31/11/2026.', 'Validade: 02/06/2026.', 'Validade: 28/12/2026. Validade: 29/12/2026.']) {
    const result = readCertificateDates('CERTIDAO_TRABALHISTA', [page(prefix + suffix)]);
    assert.equal(result.validUntil, undefined, suffix);
    assert.ok(result.warning, suffix);
  }
  const mismatch = readCertificateDates('CERTIDAO_TRABALHISTA', [page(prefix + 'Validade: 28/12/2026.')], '12345678000270');
  assert.equal(mismatch.issuedOn, undefined);
  assert.match(mismatch.warning ?? '', /CNPJ/);
});

test('reconhece emissão e validade em documentos pessoais e procurações', () => {
  const identity = readDocumentDates('DOCUMENTO_IDENTIDADE', [
    page('Data Nascimento 03/01/1990. DATA EMISSÃO 21/06/2025. DATA VALIDADE 21/06/2035.'),
  ]);
  assert.equal(identity.issuedOn?.date, '2025-06-21');
  assert.equal(identity.validUntil?.date, '2035-06-21');
  const power = readDocumentDates('PROCURACAO', [
    page('Procuração emitida em 4 de maio de 2026. Válida até 31 de março de 2027.'),
  ]);
  assert.equal(power.issuedOn?.date, '2026-05-04');
  assert.equal(power.validUntil?.date, '2027-03-31');
});

test('usa o fim de uma faixa de vigência e deixa a emissão independente', () => {
  const result = readDocumentDates('ALVARA_FUNCIONAMENTO', [
    page('Validade: 02/01/2026 a 31/12/2026. Data de consulta: 14/09/2026.'),
  ]);
  assert.equal(result.validUntil?.date, '2026-12-31');
  assert.equal(result.issuedOn, undefined);
  const issuedOnly = readDocumentDates('CERTIDAO_MUNICIPAL', [page('Expedição: 2026-01-02.')]);
  assert.equal(issuedOnly.issuedOn?.date, '2026-01-02');
  assert.equal(issuedOnly.validUntil, undefined);
});

test('mantém campos ambíguos, inválidos ou sem rótulo para conferência', () => {
  const result = readDocumentDates('PROCURACAO', [
    page('Emitida em 27/04/2026. Válida até 31/12/2027.'), { page: 7, text: 'Válida até 30/12/2027.' },
  ]);
  assert.equal(result.issuedOn?.date, '2026-04-27');
  assert.equal(result.validUntil, undefined);
  assert.ok(result.warning);
  for (const text of ['Data de assinatura 05/04/2026', 'Válida até 31/02/2026', 'Emissão 25/12/2026. Válida até 02/03/2026']) {
    const dates = readDocumentDates('OUTRO_EMPRESA', [page(text)]);
    assert.equal(dates.issuedOn, undefined, text);
    assert.equal(dates.validUntil, undefined, text);
    assert.ok(dates.warning, text);
  }
});
