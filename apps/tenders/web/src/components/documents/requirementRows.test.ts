import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocumentTypeInfo } from '../../types';
import {
  changedFields, downloadSummary, fileDetail, filesOf, filesToLink, formFields, likelyGroup, requirementDetails, reviewText, writeDeclarationLink,
} from './requirementRows';
import { analyzed, requirementFile, requirementRow } from './requirementTestSupport';

const documentType = (id: string, page: DocumentTypeInfo['page'], group: DocumentTypeInfo['group'] = 'EMPRESA'): DocumentTypeInfo =>
  ({ id, name: id, page, group, system: true, archived: false });
const DECLARATION = documentType('DECLARACAO_MENOR', 'declaracoes');
const CERTIFICATE = documentType('CERTIDAO_FGTS', 'habilitacao', 'CERTIDOES');
const IDENTITY = documentType('DOCUMENTO_PESSOAL', 'habilitacao', 'PESSOAIS');

test('os arquivos da linha vêm na ordem dela, sem o que saiu da empresa', () => {
  const files = [requirementFile({ id: 1 }), requirementFile({ id: 2 }), requirementFile({ id: 3 })];
  assert.deepEqual(filesOf(requirementRow({ ids: [3, 9, 1] }), files).map(({ id }) => id), [3, 1]);
});

test('o detalhe do arquivo diz o que importa para cada documento', () => {
  const file = requirementFile({ issuedOn: '2026-12-20', validUntil: '2027-01-18' });
  assert.equal(fileDetail(file, CERTIFICATE), 'vale até 18/01/2027');
  assert.equal(fileDetail({ ...file, validUntil: null }, CERTIFICATE), 'emitido em 20/12/2026');
  assert.equal(fileDetail({ ...file, validUntil: null, accountingYear: 2025 }, undefined), 'exercício 2025');
  assert.equal(fileDetail(file, DECLARATION), 'emitida em 20/12/2026');
  assert.equal(fileDetail({ ...file, signatureConfirmedAt: '2026-12-21T10:00:00-03:00' }, DECLARATION), 'assinatura registrada');
});

test('quem conferiu aparece com o primeiro nome e o dia de Brasília', () => {
  assert.equal(reviewText({ name: 'Ana Souza', at: '2026-12-29T01:30:00.000Z' }), 'Ana, 28/12');
  assert.equal(reviewText({ name: '', at: '2026-12-28T15:00:00.000Z' }), '28/12', 'quem saiu da conta não deixa sobra no texto');
});

test('a condição junta a forma, o que mais serve e para quem é, sem repetir o motivo', () => {
  const source = analyzed({ form: 'firma reconhecida', alternative: 'Declaração do contador', onlyFor: 'ME ou EPP' });
  const row = requirementRow({ item: { condition: 'Emitida há no máximo 30 dias.', source } });
  assert.equal(requirementDetails(row),
    'Emitida há no máximo 30 dias · Firma reconhecida · Aceita também: Declaração do contador · Só para: ME ou EPP');
  assert.equal(requirementDetails({ ...row, reasons: ['Só para: ME ou EPP'] }),
    'Emitida há no máximo 30 dias · Firma reconhecida · Aceita também: Declaração do contador');
  assert.equal(requirementDetails(requirementRow({})), '');
});

test('a declaração abre no editor com o edital, o tipo e o modelo; com rascunho, o próprio rascunho', () => {
  const sources = [{ id: 1, name: 'Edital.pdf', downloadId: 'abc', status: 'text' as const }];
  const row = requirementRow({ item: {
    id: 'linha-1', label: 'Declaração de menor', type: 'DECLARACAO_MENOR', officialModel: 'Anexo IV', source: analyzed({}),
  } });
  const link = new URL(writeDeclarationLink(row, 44, sources), 'http://local');
  assert.equal(link.pathname, '/documentos');
  assert.deepEqual(Object.fromEntries(link.searchParams), {
    aba: 'declaracoes', edital: '44', novo: '1', exigencia: 'linha-1', nome: 'Declaração de menor', tipo: 'DECLARACAO_MENOR',
    oficial: 'Anexo IV', arquivo: 'abc',
  });
  assert.equal(writeDeclarationLink({ ...row, draft: { id: 'r1', title: 'Rascunho', type: null, requirementId: null } }, 44, sources),
    '/documentos?aba=declaracoes&edital=44&editar=r1');
});

test('depois de anexar, só liga quando a escolha automática não basta', () => {
  assert.equal(filesToLink(requirementRow({}), 9, CERTIFICATE), null, 'a certidão nova entra sozinha pelo tipo');
  assert.deepEqual(filesToLink(requirementRow({}), 9, DECLARATION), [9]);
  assert.deepEqual(filesToLink(requirementRow({}), 9, IDENTITY), [9]);
  assert.deepEqual(filesToLink(requirementRow({ ids: [4], item: { files: [4] } }), 9, CERTIFICATE), [4, 9], 'a escolha manual é mantida');
});

test('a correção só envia o que mudou, para a próxima leitura não perder o resto', () => {
  const before = formFields(requirementRow({ item: { label: 'Certidão do FGTS', type: 'CERTIDAO_FGTS', reference: '9.1.2 e' } }), 'habilitacao');
  assert.deepEqual(changedFields(before, { ...before }), {});
  assert.deepEqual(changedFields(before, { ...before, reference: '9.1.2 f', maxAgeDays: 30 }), { reference: '9.1.2 f', maxAgeDays: 30 });
  assert.equal(formFields(undefined, 'declaracoes').page, 'declaracoes', 'a exigência nova entra na aba aberta');
  assert.equal(formFields(undefined, 'declaracoes').label, '');
});

test('a janela de baixar conta cada arquivo uma vez e separa o que falta, o que conferir e o que ninguém marcou', () => {
  const types = [DECLARATION, CERTIFICATE, IDENTITY];
  const files = [requirementFile({ id: 1, fileSize: 100 }), requirementFile({ id: 2, fileSize: 20 }), requirementFile({ id: 3, fileSize: 3 })];
  const reviewed = { name: 'Ana', at: '2026-12-28T15:00:00.000Z' };
  const rows = [
    requirementRow({ item: { id: 'fgts', type: 'CERTIDAO_FGTS' }, deliverable: [1], reviewed }),
    requirementRow({ item: { id: 'de novo', type: 'CERTIDAO_FGTS' }, deliverable: [1] }),
    requirementRow({ item: { id: 'vencida', type: 'CERTIDAO_FGTS' }, ids: [3], signal: 'missing' }),
    requirementRow({ item: { id: 'menor', type: 'DECLARACAO_MENOR' }, page: 'declaracoes', deliverable: [2], signal: 'check' }),
    requirementRow({ item: { id: 'proposta' }, page: 'proposta', signal: 'missing' }),
    requirementRow({ item: { id: 'depois', type: 'CERTIDAO_FGTS' }, group: 'later', deliverable: [3], signal: 'missing' }),
  ];
  const summary = (subject: Parameters<typeof downloadSummary>[0]) => {
    const { missing, check, ...totals } = downloadSummary(subject, rows, files, types);
    return { ...totals, missing: missing.map(({ item }) => item.id), check: check.map(({ item }) => item.id) };
  };
  assert.deepEqual(summary('tudo'), { count: 2, bytes: 120, missing: ['vencida'], check: ['menor'], unreviewed: 1 });
  assert.deepEqual(summary('certidoes'), { count: 1, bytes: 100, missing: ['vencida'], check: [], unreviewed: 1 });
  assert.deepEqual(summary('declaracoes'), { count: 1, bytes: 20, missing: [], check: ['menor'], unreviewed: 0 });
  assert.deepEqual(summary('empresa'), { count: 0, bytes: 0, missing: [], check: [], unreviewed: 0 });
});

test('o grupo sugerido para o tipo novo separa o que se emite de novo do que é da empresa', () => {
  for (const name of ['Certidão de inteiro teor', 'Licença ambiental de transporte', 'Alvará sanitário', 'Registro no CREA', 'Inscrição no CRA']) {
    assert.equal(likelyGroup(name), 'CERTIDOES', name);
  }
  for (const name of ['Ficha técnica', 'Comprovante do FAP']) assert.equal(likelyGroup(name), 'EMPRESA', name);
});
