import assert from 'node:assert/strict';
import test from 'node:test';
import { TEST_DOCUMENT_TYPES as catalog } from './documentTypesTestSupport';
import { mergeAnalysis, sameText, stillRequired } from './preparationMerge';
import { newRequirement, type ChecklistItem, type Preparation } from './preparationRules';
import type { AnalyzedRequirement, ProposalAnalysisResult, ProposalEvidence } from './proposalAnalysisTypes';

const review = { by: 1, at: '2026-12-28T10:00:00Z', versions: [] };
function row(clause: string, type: string | null, change: Partial<AnalyzedRequirement> = {}, excerpt = `${clause} Apresentar o documento ${type ?? 'pedido'}.`): AnalyzedRequirement {
  return {
    label: type ?? 'Licença ambiental', type, condition: null, maxAgeDays: null, channel: 'file', phase: 'Habilitação',
    evidence: { source: 1, page: 3, clause, excerpt, verified: true, clauseVerified: true },
    ...(type ? {} : { suggestedType: { name: 'Licença ambiental', page: 'habilitacao' as const } }), ...change,
  };
}
const result = (requirements: AnalyzedRequirement[], change: Partial<ProposalAnalysisResult> & { hash?: string } = {}): ProposalAnalysisResult => {
  const { hash = 'edital-1', ...rest } = change;
  return { sources: [{ id: 1, name: 'Edital', downloadId: null, status: 'text', contentHash: hash }], items: [], complete: true, sourcesChanged: false,
    requirements, notices: [], ...rest };
};
/** Uma preparação já montada com a primeira leitura. */
function prepared(requirements: AnalyzedRequirement[]): Preparation {
  const state: Preparation = { items: [], sources: [], complete: false, noticeVersion: 'n' };
  mergeAnalysis(state, result(requirements), catalog);
  state.analysis = 'anthropic:1';
  return state;
}
/** O que falta na leitura nova e continua no edital, cujo texto é `text`. */
const kept = (state: Preparation, next: ProposalAnalysisResult, text: string) => stillRequired(state, next,
  (evidence: ProposalEvidence) => ({ ...evidence, verified: text.includes(evidence.excerpt) }), catalog);
const find = (state: Preparation, type: string | null) => state.items.filter((item) => item.source?.type === type);
const change = (item: ChecklistItem | undefined) => item && [item.change, !!item.review, !!item.removed, !!item.source?.unconfirmed];

test('o mesmo texto com outro começo ou cortado é o mesmo; texto trocado no meio não é', () => {
  const text = '9.1.2 b) prova de regularidade com a Fazenda Nacional, emitida há no máximo 60 dias, conforme o Anexo II.';
  assert.equal(sameText(text, 'Prova de regularidade com a Fazenda Nacional, emitida há no máximo 60 dias, conforme o anexo II'), true);
  assert.equal(sameText(text, text.slice(0, 80) + '…'), true);
  assert.equal(sameText(text, text.slice(0, 80)), false);
  assert.equal(sameText(text, text.slice(0, 80), true), true);
  assert.equal(sameText(text, text.replace('60 dias', '30 dias')), false);
  assert.equal(sameText(text, 'Certidão negativa de falência expedida pelo distribuidor da sede.'), false);
});

test('a primeira leitura monta a lista, com a contratação em depois de vencer', () => {
  const state = prepared([row('8.1', 'SICAF', { condition: 'Em dia', officialModel: 'Anexo I', fiscalYears: 2 }), row('20.1', null, { phase: 'Contratação' })]);
  assert.deepEqual(state.items.map(({ label, type, reference, condition, officialModel, fiscalYears, channel, scope, change: news }) =>
    [label, type, reference, condition, officialModel, fiscalYears, channel, scope, news]), [
    ['SICAF', 'SICAF', '8.1', 'Em dia', 'Anexo I', 2, 'file', 'current', undefined],
    ['Licença ambiental', null, '20.1', '', '', null, 'file', 'future', undefined],
  ]);
});

test('outra redação da IA mantém a conferência; prazo, modelo ou texto do edital desfazem', () => {
  const state = prepared(['8.1', '8.2', '8.3', '8.4'].map((clause, index) => row(clause, ['SICAF', 'CARTAO_CNPJ', 'CONTRATO_SOCIAL', 'BALANCO'][index]!)));
  for (const item of state.items) item.review = review;
  const ids = state.items.map(({ id }) => id);
  mergeAnalysis(state, result([
    row('8.1)', 'SICAF', { label: 'Cadastro no SICAF', condition: 'Outra redação' }, 'Apresentar o documento SICAF.'), row('8.2', 'CARTAO_CNPJ', { maxAgeDays: 60 }),
    row('8.3', 'CONTRATO_SOCIAL', {}, '8.3 Apresentar o documento CONTRATO_SOCIAL consolidado e registrado.'), row('8.4', 'BALANCO', { officialModel: 'Anexo V' }),
    row('8.5', 'DRE'),
  ], { hash: 'edital-2' }), catalog);
  assert.deepEqual(state.items.slice(0, 4).map(({ id }) => id), ids);
  assert.deepEqual(state.items.map(change), [[undefined, true, false, false], ['Alterada', false, false, false], ['Alterada', false, false, false],
    ['Alterada', false, false, false], ['Nova', false, false, false]]);
  assert.deepEqual([state.items[0]!.label, state.items[0]!.condition, state.items[1]!.maxAgeDays], ['Cadastro no SICAF', 'Outra redação', 60]);
  // Sem ninguém conferir, "Alterada" continua na leitura seguinte.
  mergeAnalysis(state, result(state.items.map(({ source }) => source!), { hash: 'edital-2' }), catalog);
  assert.deepEqual(state.items.map((item) => item.change), [undefined, 'Alterada', 'Alterada', 'Alterada', 'Nova']);
});

test('no mesmo arquivo, trecho achado em outro lugar não é mudança do edital, e linha nova não é novidade', () => {
  const state = prepared([row('8.1', 'SICAF')]);
  state.items[0]!.review = review;
  mergeAnalysis(state, result([row('8.1', 'SICAF', {}, 'O cadastro será conferido pelo pregoeiro.'), row('8.2', 'DRE')]), catalog);
  assert.deepEqual(state.items.map(change), [[undefined, true, false, false], [undefined, false, false, false]]);
});

test('acha a linha renumerada, a que ganhou tipo e os dois anexos do mesmo tipo', () => {
  const excerpt = 'Licença ambiental de operação vigente, emitida pelo órgão estadual.';
  const state = prepared([row('8.1', 'SICAF'), row('8.2', null, {}, excerpt), row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo VI' }),
    row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo VII' })]);
  const ids = state.items.map(({ id }) => id);
  state.items.forEach((item, index) => { item.notes = 'nota ' + index; });
  mergeAnalysis(state, result([row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo VII' }), row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo VI' }),
    row('8.2', 'REGISTRO_CONSELHO', { label: 'Licença de operação' }, excerpt), row('9.4', 'SICAF', {}, '8.1 Apresentar o documento SICAF.')], { hash: 'edital-2' }), catalog);
  assert.deepEqual(state.items.map(({ id }) => ids.indexOf(id)), [3, 2, 1, 0]);
  assert.deepEqual(state.items.map(({ notes, type, reference }) => [notes, type, reference]), [['nota 3', 'DECLARACAO_MENOR', '7.2.5'],
    ['nota 2', 'DECLARACAO_MENOR', '7.2.5'], ['nota 1', 'REGISTRO_CONSELHO', '8.2'], ['nota 0', 'SICAF', '9.4']]);
});

test('outro nome para o mesmo trecho ou o mesmo anexo é a mesma linha; dois tipos no mesmo item são duas', () => {
  const following = '(c) Licença Ambiental de Operação (LAO) vigente do aterro sanitário receptor;';
  const excerpt = '(b) Licença Ambiental de Operação (LAO) vigente para transporte de resíduos sólidos urbanos; ' + following;
  const list = '7.2.5. Declarações conforme os modelos dos Anexos IV a XIII deste edital.';
  const state = prepared([row('8 b', null, { label: 'LAO para transporte', suggestedType: null }, excerpt),
    row('7.2.5', null, { label: 'Declaração de penalidade', officialModel: 'Anexo VI', suggestedType: null }, list),
    row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo V' }, list), row('7.1', 'DOCUMENTO_PESSOAL', {}, 'O representante deverá apresentar-se ao pregoeiro com os documentos.')]);
  const ids = state.items.map(({ id }) => id);
  mergeAnalysis(state, result([row('8', null, { label: 'Licença de operação', suggestedType: null }, excerpt),
    row('8', null, { label: 'Licença do aterro', suggestedType: null }, following),
    row('7.2.5', 'DECLARACAO_FATO_IMPEDITIVO', { officialModel: 'Anexo VI' }, list), row('7.2.5', 'DECLARACAO_HABILITACAO', { officialModel: 'Anexo IV' }, list),
    row('7.2.5', 'DECLARACAO_MENOR', { officialModel: 'Anexo V' }, list), row('7.1', 'PROCURACAO', {}, 'O representante deverá apresentar-se ao pregoeiro com os documentos.'),
  ], { complete: false }), catalog);
  assert.deepEqual(state.items.map(({ id, type, source }) => [ids.indexOf(id), type, !!source?.unconfirmed]), [[0, null, false], [-1, null, false],
    [1, 'DECLARACAO_FATO_IMPEDITIVO', false], [-1, 'DECLARACAO_HABILITACAO', false], [2, 'DECLARACAO_MENOR', false], [-1, 'PROCURACAO', false],
    [3, 'DOCUMENTO_PESSOAL', true]]);
});

test('mantém só o que a pessoa mudou, e as exigências que ela incluiu', () => {
  const state = prepared([row('8.1', 'SICAF'), row('8.2', null)]);
  Object.assign(state.items[0]!, { label: 'Meu nome', maxAgeDays: 15, edits: ['label'], files: [4], notes: 'Pedir ao contador' });
  Object.assign(state.items[1]!, { type: 'REGISTRO_CONSELHO', edits: ['type'] });
  const manual = { ...newRequirement({ label: 'Visita feita' }), manual: true };
  state.items.push(manual);
  mergeAnalysis(state, result([row('8.1', 'SICAF', { label: 'Outro nome', maxAgeDays: 90 }), row('8.2', 'REGISTRO_CONSELHO')]), catalog);
  assert.equal(state.items[0], manual);
  const [sicaf, council] = [find(state, 'SICAF')[0]!, find(state, 'REGISTRO_CONSELHO')[0]!];
  assert.deepEqual([sicaf.label, sicaf.maxAgeDays, sicaf.files, sicaf.notes, sicaf.change], ['Meu nome', 90, [4], 'Pedir ao contador', 'Alterada']);
  assert.deepEqual([council.type, council.source?.type], ['REGISTRO_CONSELHO', 'REGISTRO_CONSELHO']);
});

test('exigência que não veio: fica na dúvida, sai do edital ou é descartada, conforme o caso', () => {
  const state = prepared([row('8.1', 'SICAF'), row('8.2', 'DRE'), row('8.3', 'BALANCO')]);
  for (const item of state.items) item.review = review;
  // O trecho do DRE continua no edital; o do balanço saiu.
  const text = 'Edital. 8.1 Apresentar o documento SICAF. 8.2 Apresentar o documento DRE.';
  const next = result([row('8.1', 'SICAF')], { hash: 'edital-2' });
  const found = kept(state, next, text);
  assert.deepEqual(found.map(({ type, unconfirmed, evidence }) => [type, unconfirmed, evidence.verified]), [['DRE', true, true]]);
  mergeAnalysis(state, { ...next, requirements: [...next.requirements, ...found] }, catalog);
  assert.deepEqual(state.items.map(change), [[undefined, true, false, false], [undefined, true, false, true], ['Removida', false, true, false]]);
  assert.deepEqual(kept(state, result([], { hash: 'edital-2' }), text + ' 8.3 Apresentar o documento BALANCO.').map(({ type }) => type), ['SICAF', 'DRE']);
  // Edital só de imagem não tem texto para procurar: vale o arquivo ser o mesmo.
  const scanned = (hash: string) => ({ ...result([]), sources: [{ id: 4, name: 'Edital', downloadId: null, status: 'visual' as const, contentHash: hash }] });
  assert.deepEqual(kept(state, scanned('edital-2'), '').map(({ evidence }) => [evidence.source, evidence.verified]), [[4, false], [4, false]]);
  assert.deepEqual(kept(state, scanned('edital-3'), ''), []);

  // Com arquivo sem ler, nada sai da lista; o que já tinha saído não volta.
  mergeAnalysis(state, result([row('8.1', 'SICAF')], { complete: false }), catalog);
  assert.deepEqual(state.items.map(({ type }) => type), ['SICAF', 'DRE']);
  assert.deepEqual(change(state.items[1]), [undefined, true, false, true]);

  // De volta ao edital, a exigência é a mesma de antes, sem a dúvida.
  mergeAnalysis(state, result([row('8.1', 'SICAF'), row('8.2', 'DRE')]), catalog);
  assert.deepEqual(state.items.map(change), [[undefined, true, false, false], [undefined, true, false, false]]);
});

test('leitura antiga: o que não é documento sai, e o que a pessoa anotou fica para conferir', () => {
  const old = (clause: string, label: string): AnalyzedRequirement => {
    const { channel: _channel, ...rest } = row(clause, null, { label });
    return { ...rest, evidence: { source: 1, page: 2, clause, excerpt: 'Trecho de ' + label, verified: true } };
  };
  const state = prepared([old('14.1', 'Multa por atraso'), old('15.2', 'Garantia do contrato')]);
  state.items[1]!.notes = 'Falar com a seguradora';
  assert.deepEqual(kept(state, result([]), 'Trecho de Multa por atraso. Trecho de Garantia do contrato'), []);
  mergeAnalysis(state, result([row('8.1', 'SICAF')]), catalog);
  assert.deepEqual(state.items.map(({ label, source }) => [label, source?.unconfirmed ?? false]), [['SICAF', false], ['Garantia do contrato', true]]);
});
