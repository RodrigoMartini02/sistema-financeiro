import assert from 'node:assert/strict';
import test from 'node:test';
import type { OfficialDocument } from './officialDocuments';
import { collectProposalSources, resolveProposalExtraction } from './proposalAnalysisSources';
import type { ProposalExtraction } from './proposalAiRequest';
import { TEST_DOCUMENT_TYPES as catalog } from './documentTypesTestSupport';
import { pdfFixture, zipFixture } from './officialDocumentTestSupport';

type Row = ProposalExtraction['requirements'][number];
const signal = () => AbortSignal.timeout(20_000);
const document = (sequence: number, title: string): OfficialDocument => ({ sequence, title, typeName: null, publishedAt: null,
  url: 'https://pncp.gov.br/api/pncp/v1/orgaos/12345678901234/compras/2026/1/arquivos/' + sequence });
/** Os arquivos do portal pelo número; o que não estiver na lista responde 404. */
const portal = (files: Record<string, Buffer>): typeof fetch => async (url) => {
  const file = files[String(url).split('/').at(-1)!];
  return file ? new Response(new Uint8Array(file)) : new Response(null, { status: 404 });
};
const textOf = (parts: Awaited<ReturnType<typeof collectProposalSources>>['parts']) =>
  parts.map((part) => 'text' in part ? part.text : `[PDF ${part.filename}]`);

function row(change: Partial<Row>): Row {
  return { label: 'Certidão federal', type: 'CERTIDAO_FEDERAL', suggestedType: null, annex: null, condition: null, alternative: null,
    fiscalYears: null, maxAgeDays: null, maxAgeDaysWithoutExpiry: null, officialModel: null, form: null, phase: 'Habilitação', channel: 'file',
    onlyFor: null, evidence: { source: 1, page: 1, clause: '8.2', excerpt: '8.2 Prova de regularidade federal.' }, ...change };
}
const resolve = (requirements: Row[], notices: ProposalExtraction['notices'] = []) => resolveProposalExtraction(
  { requirements, notices, complete: true }, (evidence) => ({ ...evidence, verified: true, clauseVerified: true }), catalog);

test('lê PDF por página, reserva leitura visual e corrige a página pela busca do trecho', async () => {
  const excerpt = 'Apresentar certidao federal emitida nos ultimos 90 dias.';
  const input = await collectProposalSources([document(1, 'Edital 1'), document(2, 'Edital 2'), document(3, 'Edital 3')], signal(),
    portal({ 1: pdfFixture('1. DO OBJETO\nLimpeza de escolas do municipio.', '8.2 ' + excerpt), 2: pdfFixture('') }));
  assert.deepEqual(input.sources.map(({ status }) => status), ['text', 'visual', 'unavailable']);
  assert.match(textOf(input.parts)[0]!, /^Fonte 1\. Edital 1\. Publicação: não informada\.\nPágina 1\n1\. DO OBJETO[\s\S]*Página 2\n8\.2 Apresentar/);
  assert.deepEqual(textOf(input.parts).slice(1), ['Fonte 2. Edital 2. Publicação: não informada.', '[PDF fonte-2.pdf]']);
  const found = input.locate({ source: 1, page: 9, clause: '8.2', excerpt });
  assert.deepEqual([found.page, found.verified, found.clauseVerified], [2, true, true]);
  assert.deepEqual([input.locate({ source: 2, page: 7, clause: '8.3', excerpt })].map(({ source, page }) => [source, page]), [[1, 2]]);
  const scanned = input.locate({ source: 2, page: 7, clause: '8.3', excerpt: 'certidão negativa de falência' });
  assert.deepEqual([scanned.source, scanned.page, scanned.verified], [2, 1, false]);
});

test('abre o ZIP com o edital primeiro e lista pelo nome o que não lê', async () => {
  const bytes = await zipFixture({ 'planilha.xlsx': Buffer.from('PK\x03\x04', 'latin1'), '__MACOSX/lixo.pdf': 'x', 'ETP 28.txt': 'Estudo técnico',
    'docs/Pregão 28-2026.pdf': pdfFixture('8.1 Apresentar contrato social em vigor.'), 'outro.zip': await zipFixture({ 'a.txt': 'a' }),
    'TR 28.txt': '3.1 Apresentar licença ambiental.' });
  const input = await collectProposalSources([document(1, 'Pacote do edital')], signal(), portal({ 1: bytes }));
  assert.deepEqual(input.sources.map(({ name, status, archive, unpaged }) => [name, status, archive, unpaged ?? false]), [
    ['Pregão 28-2026.pdf', 'text', 'Pacote do edital', false], ['TR 28.txt', 'text', 'Pacote do edital', true],
    ['ETP 28.txt', 'text', 'Pacote do edital', true], ['outro.zip', 'unavailable', 'Pacote do edital', false],
    ['planilha.xlsx', 'unavailable', 'Pacote do edital', false],
  ]);
  assert.equal(input.parts.length, 3);
  assert.equal(new Set(input.sources.map(({ downloadId }) => downloadId)).size, 1);
});

test('a retificação vem antes do edital, e um arquivo ruim não derruba os outros', async () => {
  const input = await collectProposalSources([document(1, 'Edital'), document(2, 'Anexo'), document(3, 'Edital retificado'), document(4, 'Termo de Referência')],
    signal(), portal({ 1: pdfFixture('Texto do edital com mais de trinta letras.'), 2: Buffer.from('%PDF-1.4 quebrado'),
      3: pdfFixture('Texto da retificacao com mais de trinta letras.'), 4: Buffer.from('Rar!\x1a\x07\x01\x00', 'latin1') }));
  assert.deepEqual(input.sources.map(({ name, status }) => [name, status]),
    [['Edital retificado', 'text'], ['Edital', 'text'], ['Termo de Referência', 'unavailable'], ['Anexo', 'unavailable']]);
});

test('liga a exigência ao tipo ativo da conta ou sugere o tipo a criar', () => {
  const { requirements } = resolve([
    row({}), row({ type: 'NAO_EXISTE', label: 'Licença ambiental' }), row({ type: 'ORCAMENTO', label: 'Planilha de custos', phase: 'Proposta' }),
    row({ type: null, label: 'Declaração de vistoria' }), row({ type: null, label: 'Registro no CREA', suggestedType: { name: 'Registro no CREA', page: 'habilitacao' } }),
  ]);
  assert.deepEqual(requirements.map(({ type, suggestedType }) => [type, suggestedType?.name ?? null, suggestedType?.page ?? null]), [
    ['CERTIDAO_FEDERAL', null, null], [null, 'Licença ambiental', 'habilitacao'], [null, 'Planilha de custos', 'proposta'],
    [null, 'Declaração de vistoria', 'declaracoes'], [null, 'Registro no CREA', 'habilitacao'],
  ]);
});

test('descarta linha genérica, une a repetida e separa o prazo que só vale sem validade impressa', () => {
  const { requirements } = resolve([
    row({ type: null, label: 'Declarações diversas' }), row({ type: null, label: 'Documentos de habilitação' }),
    row({ maxAgeDays: 30, maxAgeDaysWithoutExpiry: 30 }), row({ maxAgeDays: 30 }), row({ onlyFor: 'MEI' }),
    row({ maxAgeDays: 60, maxAgeDaysWithoutExpiry: 30, evidence: { source: 1, page: 1, clause: '8.3', excerpt: 'x' } }),
  ]);
  assert.deepEqual(requirements.map(({ evidence, onlyFor, maxAgeDays, maxAgeDaysWithoutExpiry }) =>
    [evidence.clause, onlyFor, maxAgeDays, maxAgeDaysWithoutExpiry]), [['8.2', null, null, 30], ['8.2', 'MEI', null, null], ['8.3', null, 60, 30]]);
});

test('aviso que só diz que algo não é exigido fica fora', () => {
  const evidence = { source: 1, page: 1, clause: null, excerpt: 'x' };
  const { notices } = resolve([], [
    { kind: 'contract-bond', text: 'Não será exigida garantia contratual.', mandatory: false, evidence },
    { kind: 'sample', text: 'Não haverá amostra.', mandatory: false, evidence },
    { kind: 'rule', text: 'Não é permitido identificar a empresa na proposta.', mandatory: true, evidence },
    { kind: 'visit', text: 'Visita facultativa. Não sendo feita, apresentar declaração.', mandatory: false, evidence },
  ]);
  assert.deepEqual(notices.map(({ kind }) => kind), ['rule', 'visit']);
});
