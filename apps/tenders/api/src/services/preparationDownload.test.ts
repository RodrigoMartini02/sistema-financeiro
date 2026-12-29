import assert from 'node:assert/strict';
import test from 'node:test';
import type { DownloadSubject } from '../domains';
import { TEST_DOCUMENT_TYPES as catalog } from './documentTypesTestSupport';
import { planDownload } from './preparationDownload';
import { evaluatePreparation, newRequirement, type Candidate, type ChecklistItem, type RequirementFields } from './preparationRules';

const noticeId = 7;

function file(id: number, type: string, change: Partial<Candidate> = {}): Candidate {
  return {
    id, type, personId: null, issuedOn: '2026-12-20', validUntil: null, accountingYear: null, fileName: `original-${id}.pdf`,
    fileType: 'application/pdf', fileSize: 10, status: 'VALID', daysToExpire: null, current: true, createdAt: null, updatedAt: null,
    version: 'v1', ...change,
  };
}
const requirement = (reference: string, label: string, type: string | null, fields: Partial<RequirementFields> = {}, files: number[] = []): ChecklistItem =>
  ({ ...newRequirement({ label, type, reference, ...fields }), files });

/** Os nomes que saem no ZIP. */
function names(items: ChecklistItem[], files: Candidate[], subject: DownloadSubject = 'tudo') {
  const rows = evaluatePreparation(items, {
    files, drafts: [], noticeId, deadline: '2027-01-15', today: '2026-12-28', catalog,
    company: { size: 'EPP', legalType: 'LTDA', legalNature: null, document: null },
  });
  return planDownload(rows, subject, catalog).map(({ name }) => name);
}

test('os arquivos saem numerados na ordem do edital, por pasta, com o nome da exigência', () => {
  const items = [
    requirement('9.1.10', 'Certidão do FGTS', 'CERTIDAO_FGTS'), requirement('9.1.1 b', 'Contrato social', 'CONTRATO_SOCIAL'),
    requirement('9.1.2 g', 'Declaração de menor', 'DECLARACAO_MENOR'), requirement('', 'Licença ambiental', 'ALVARA_FUNCIONAMENTO'),
  ];
  const files = [file(1, 'CERTIDAO_FGTS', { validUntil: '2027-02-01' }), file(2, 'CONTRATO_SOCIAL'),
    file(3, 'DECLARACAO_MENOR', { originNoticeId: noticeId }), file(4, 'ALVARA_FUNCIONAMENTO', { fileType: 'image/jpeg' })];
  assert.deepEqual(names(items, files), [
    '1 - Habilitação/01 - 9.1.1 b - Contrato social.pdf', '2 - Declarações/01 - 9.1.2 g - Declaração de menor.pdf',
    '1 - Habilitação/02 - 9.1.10 - Certidão do FGTS.pdf', '1 - Habilitação/03 - Licença ambiental.jpg',
  ]);
  assert.deepEqual(names(items, files, 'habilitacao'), ['01 - 9.1.1 b - Contrato social.pdf', '02 - 9.1.10 - Certidão do FGTS.pdf', '03 - Licença ambiental.jpg']);
  assert.deepEqual(names(items, files, 'declaracoes'), ['01 - 9.1.2 g - Declaração de menor.pdf']);
});

test('por assunto, a habilitação se divide em Empresa, Certidões e Contábeis', () => {
  const items = [requirement('1', 'Contrato', 'CONTRATO_SOCIAL'), requirement('2', 'Identidade', 'DOCUMENTO_PESSOAL'),
    requirement('3', 'FGTS', 'CERTIDAO_FGTS'), requirement('4', 'Balanço', 'BALANCO', { fiscalYears: 2 }), requirement('5', 'Visita', null, {}, [1])];
  const files = [file(1, 'CONTRATO_SOCIAL'), file(2, 'DOCUMENTO_PESSOAL', { personId: 9 }), file(3, 'CERTIDAO_FGTS'),
    file(4, 'BALANCO', { accountingYear: 2025 }), file(5, 'BALANCO', { accountingYear: 2024 })];
  assert.deepEqual(names(items, files, 'empresa'), ['01 - 1 e 5 - Contrato social ou ato constitutivo.pdf', '02 - 2 - Identidade.pdf']);
  assert.deepEqual(names(items, files, 'certidoes'), ['01 - 3 - FGTS.pdf']);
  assert.deepEqual(names(items, files, 'contabeis'), ['01 - 4 - Balanço 2025.pdf', '02 - 4 - Balanço 2024.pdf']);
});

test('ficam de fora o vencido, o que não se aplica, o que vem depois de vencer, o portal e a proposta', () => {
  const price = file(9, 'PROPOSTA_COMERCIAL');
  const items = [
    requirement('1', 'FGTS', 'CERTIDAO_FGTS', {}, [1, 2]), requirement('2', 'Contrato', 'CONTRATO_SOCIAL', { scope: 'excluded' }),
    requirement('3', 'Alvará', 'ALVARA_FUNCIONAMENTO', { scope: 'future' }), requirement('4', 'Menor', 'DECLARACAO_MENOR', { channel: 'portal' }),
    requirement('5', 'Proposta', 'PROPOSTA_COMERCIAL'), requirement('6', 'SICAF', 'SICAF', { maxAgeDays: 10 }),
    // Uma ligação que sobrou de quando o tipo era de outra aba também não leva o preço junto.
    requirement('7', 'Planilha', null, { page: 'habilitacao' }, [9]),
  ];
  const files = [file(1, 'CERTIDAO_FGTS', { validUntil: '2027-01-14' }), file(2, 'CERTIDAO_FGTS', { validUntil: '2027-01-15' }),
    file(3, 'CONTRATO_SOCIAL'), file(4, 'ALVARA_FUNCIONAMENTO'), file(5, 'DECLARACAO_MENOR', { originNoticeId: noticeId }), price, file(6, 'SICAF')];
  assert.deepEqual(names(items, files), ['1 - Habilitação/01 - 1 - FGTS.pdf']);
  assert.deepEqual(names(items, [price]), []);
  // A data de uma declaração é sugestão do sistema: ela não vence.
  assert.deepEqual(names([requirement('8', 'Menor', 'DECLARACAO_MENOR')],
    [file(1, 'DECLARACAO_MENOR', { originNoticeId: noticeId, validUntil: '2026-12-01' })]), ['2 - Declarações/01 - 8 - Menor.pdf']);
});

test('o mesmo arquivo em vários itens vai uma vez, com os números; repetido no item, ganha um contador', () => {
  const joint = file(1, 'DECLARACAO_CONJUNTA', { originNoticeId: noticeId });
  const asked = ['8.1', '8.2', '8.3', '8.4', '8.5'].map((reference, index) =>
    requirement(reference, 'Declaração ' + index, ['DECLARACAO_MENOR', 'DECLARACAO_ME_EPP', 'DECLARACAO_HABILITACAO', 'DECLARACAO_RESERVA_CARGOS', 'CREDENCIAMENTO'][index]!));
  assert.deepEqual(names(asked.slice(0, 2), [joint]), ['2 - Declarações/01 - 8.1 e 8.2 - Declaração conjunta.pdf']);
  assert.deepEqual(names(asked, [joint]), ['2 - Declarações/01 - 8.1, 8.2, 8.3 e mais 2 - Declaração conjunta.pdf']);
  assert.deepEqual(names([requirement('9', 'Atestado', 'ATESTADO_CAPACIDADE')], [file(1, 'ATESTADO_CAPACIDADE'), file(2, 'ATESTADO_CAPACIDADE')]),
    ['1 - Habilitação/01 - 9 - Atestado.pdf', '1 - Habilitação/02 - 9 - Atestado (2).pdf']);
});

test('o nome é limpo: sem barra que vire pasta, sem caractere que o Windows recusa e sem passar do tamanho', () => {
  const [strange] = names([requirement('../9.1/a', 'Prova de "ME/EPP": <certidão>?\n|simplificada|..', 'CONTRATO_SOCIAL')], [file(1, 'CONTRATO_SOCIAL')]);
  assert.equal(strange, '1 - Habilitação/01 - ..-9.1-a - Prova de ME-EPP certidão simplificada.pdf');
  const [long] = names([requirement('9', 'Certidão '.repeat(30), 'CONTRATO_SOCIAL')], [file(1, 'CONTRATO_SOCIAL')]);
  assert.match(long!, /^1 - Habilitação\/01 - 9 - (?:Certidão )+Certidão\.pdf$/);
  assert.ok(long!.length < 120);
});
