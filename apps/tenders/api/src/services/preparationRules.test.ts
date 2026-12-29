import assert from 'node:assert/strict';
import test from 'node:test';
import { TEST_DOCUMENT_TYPES as catalog } from './documentTypesTestSupport';
import {
  adoptTypes, countRows, evaluatePreparation, followReplacements, newRequirement, proposalReminders, selectableFiles,
  type Candidate, type ChecklistItem, type PreparationContext, type RequirementFields,
} from './preparationRules';
import type { AnalyzedRequirement } from './proposalAnalysisTypes';

const noticeId = 7;
let nextId = 1;
/** Um arquivo vigente e em dia no dia da licitação, com o que o caso mudar. */
function file(type: string, change: Partial<Candidate> = {}): Candidate {
  const id = change.id ?? nextId++;
  return {
    id, type, personId: null, issuedOn: '2026-12-20', validUntil: null, accountingYear: null, fileName: `arquivo-${id}.pdf`,
    fileType: 'application/pdf', fileSize: 10, status: 'VALID', daysToExpire: null, current: true, createdAt: '2026-12-20T10:00:00-03:00',
    updatedAt: null, version: 'v1', ...change,
  };
}
const declaration = (type: string, change: Partial<Candidate> = {}) =>
  file(type, { originNoticeId: noticeId, signatureConfirmedAt: '2026-12-21T10:00:00-03:00', ...change });

const context = (files: Candidate[] = [], change: Partial<PreparationContext> = {}): PreparationContext => ({
  files, drafts: [], noticeId, deadline: '2027-01-15', today: '2026-12-28', catalog,
  company: { size: 'EPP', legalType: 'LTDA', legalNature: 'Sociedade Empresária Limitada', document: '12345678000190' }, ...change,
});

/** Uma exigência lida do edital, sem nada a conferir além do que o caso trouxer. */
function read(type: string | null, source: Partial<AnalyzedRequirement> = {}, fields: Partial<RequirementFields> = {}): ChecklistItem {
  const row: AnalyzedRequirement = {
    label: 'Exigência', type, condition: null, maxAgeDays: null, channel: 'file',
    evidence: { source: 1, page: 3, clause: '9.1', excerpt: 'Texto do edital.', verified: true, clauseVerified: true }, ...source,
  };
  return { ...newRequirement({
    label: row.label, type, reference: row.evidence.clause ?? '', condition: row.condition ?? '', officialModel: row.officialModel ?? '',
    maxAgeDays: row.maxAgeDays, fiscalYears: row.fiscalYears ?? null, channel: row.channel, ...fields,
  }), source: row };
}
const rowOf = (item: ChecklistItem, files: Candidate[] = [], change: Partial<PreparationContext> = {}) =>
  evaluatePreparation([item], context(files, change))[0]!;
/** O sinal, os motivos e o próximo passo de uma exigência. */
const signal = (item: ChecklistItem, files: Candidate[] = [], change: Partial<PreparationContext> = {}) => {
  const { signal: value, reasons, action } = rowOf(item, files, change);
  return [value, reasons, action];
};

test('certidão: vale a mais recente válida no dia da licitação', () => {
  const item = read('CERTIDAO_FEDERAL', { condition: 'Negativa ou positiva com efeito de negativa' });
  const [old, valid, expiring] = [file('CERTIDAO_FEDERAL', { issuedOn: '2026-11-01', validUntil: '2027-04-30' }),
    file('CERTIDAO_FEDERAL', { issuedOn: '2026-12-01', validUntil: '2027-01-15' }),
    file('CERTIDAO_FEDERAL', { issuedOn: '2026-12-10', validUntil: '2027-01-14' })];
  assert.deepEqual(signal(item), ['missing', ['Não anexado'], 'attach']);
  assert.deepEqual(rowOf(item, [old, valid, expiring]).files, [valid]);
  assert.deepEqual(signal(item, [old, valid, expiring]), ['ok', [], 'view']);
  assert.deepEqual(signal(item, [expiring]), ['missing', ['Vence antes da licitação (14/01/2027)'], 'replace']);
  assert.deepEqual(signal(item, [file('CERTIDAO_FEDERAL', { validUntil: '2026-12-27' })]), ['missing', ['Venceu em 27/12/2026'], 'replace']);
  assert.deepEqual(signal(item, [{ ...valid, supersededAt: '2026-12-28T10:00:00-03:00', current: false }]), ['missing', ['Não anexado'], 'attach']);
});

test('limite de emissão: sempre é ❌; só sem validade impressa é ⚠️, e nunca com a validade escrita pela pessoa', () => {
  const recent = file('CARTAO_CNPJ', { issuedOn: '2026-12-10', validUntil: '2027-03-01' });
  const old = { ...recent, issuedOn: '2026-11-10' };
  assert.equal(signal(read('CARTAO_CNPJ', { maxAgeDays: 60 }), [recent])[0], 'ok');
  assert.deepEqual(signal(read('CARTAO_CNPJ', { maxAgeDays: 60 }), [old]), ['missing', ['Emissão de 10/11/2026 passa do limite de 60 dias'], 'replace']);
  const unprinted = read('CERTIDAO_FALENCIA', { maxAgeDaysWithoutExpiry: 30 });
  const suggested = file('CERTIDAO_FALENCIA', { issuedOn: '2026-12-01', validUntil: '2027-01-30' });
  assert.deepEqual(signal(unprinted, [suggested]), ['check', ['Sem validade impressa, vale só 30 dias'], 'view']);
  assert.equal(signal(unprinted, [{ ...suggested, validUntil: '2027-02-28' }])[0], 'ok');
  assert.equal(signal(unprinted, [{ ...suggested, issuedOn: '2026-12-20', validUntil: '2027-02-18' }])[0], 'ok');
});

test('documentos da empresa: todos os atuais, com ⚠️ na condição e quando há mais de um', () => {
  const contract = file('CONTRATO_SOCIAL');
  assert.deepEqual(signal(read('CONTRATO_SOCIAL'), [contract]), ['ok', [], 'view']);
  assert.deepEqual(signal(read('CONTRATO_SOCIAL', { condition: 'Registrado na Junta' }), [contract]), ['check', ['Confira a condição do edital'], 'view']);
  assert.deepEqual(signal(read('CONTRATO_SOCIAL', { officialModel: 'Anexo II' }), [contract]), ['check', ['Confira se segue o modelo (Anexo II)'], 'view']);
  assert.deepEqual(signal(read('CONTRATO_SOCIAL', { alternative: 'Registro comercial' }), [contract]),
    ['check', ['O edital aceita outro documento no lugar'], 'view']);
  const two = rowOf(read('ALTERACAO_CONTRATUAL'), [file('ALTERACAO_CONTRATUAL'), file('ALTERACAO_CONTRATUAL')]);
  assert.deepEqual([two.files.length, two.signal, two.reasons], [2, 'check', ['2 arquivos: confirme quais vão']]);
  assert.deepEqual(signal(read('ATESTADO_CAPACIDADE', { condition: 'Mínimo de 10 postos' }), [file('ATESTADO_CAPACIDADE')]),
    ['check', ['Confira se o atestado atende'], 'view']);
});

test('contábeis: os últimos exercícios pedidos, com ❌ quando faltam', () => {
  const years = [2023, 2025, 2024].map((accountingYear) => file('BALANCO', { accountingYear }));
  const row = rowOf(read('BALANCO', { fiscalYears: 2 }), years);
  assert.deepEqual([row.files.map(({ accountingYear }) => accountingYear), row.signal, row.reasons],
    [[2025, 2024], 'check', ['Confira se os exercícios são os pedidos']]);
  assert.deepEqual(signal(read('BALANCO', { fiscalYears: 2 }), [years[0]!]), ['missing', ['Só 1 de 2 exercícios'], 'attach']);
  // Os dois exercícios podem estar num arquivo só: quem o escolheu confere.
  assert.deepEqual(signal({ ...read('BALANCO', { fiscalYears: 2 }), files: [years[0]!.id] }, years), ['check', ['Só 1 de 2 exercícios'], 'view']);
});

test('documento de pessoa: o sistema não escolhe entre duas pessoas', () => {
  const [ana, rui] = [file('DOCUMENTO_PESSOAL', { personId: 1 }), file('DOCUMENTO_PESSOAL', { personId: 2 })];
  const item = read('DOCUMENTO_PESSOAL');
  assert.deepEqual(signal(item, [ana]), ['check', ['Confira se é a pessoa certa'], 'view']);
  const undecided = rowOf(item, [ana, rui]);
  assert.deepEqual([undecided.signal, undecided.reasons, undecided.action, undecided.reviewable], ['check', ['Escolha de quem é'], 'choose', false]);
  assert.deepEqual(signal({ ...item, files: [rui.id] }, [ana, rui]), ['ok', [], 'view']);
});

test('declaração: só a feita para este edital, assinada', () => {
  const item = read('DECLARACAO_MENOR', { officialModel: 'Anexo IV', condition: 'Papel timbrado' });
  assert.deepEqual(signal(item, [file('DECLARACAO_MENOR')]), ['missing', ['Não criada para este edital'], 'create']);
  assert.deepEqual(signal(item, [], { drafts: [{ id: 'r', title: 'Menor', type: 'DECLARACAO_MENOR', requirementId: item.id }] }),
    ['check', ['Rascunho no editor'], 'continue']);
  const own = declaration('DECLARACAO_MENOR', { requirementId: item.id });
  // Criada a partir da exigência, o modelo e a condição estavam à vista.
  assert.deepEqual(signal(item, [own]), ['ok', [], 'view']);
  const unsigned = rowOf(item, [{ ...own, signatureConfirmedAt: null }]);
  assert.deepEqual([unsigned.signal, unsigned.reasons, unsigned.action, unsigned.reviewable], ['check', ['Assinatura pendente'], 'sign', false]);
  assert.deepEqual(signal(item, [declaration('DECLARACAO_MENOR')]), ['check', ['Confira se segue o modelo (Anexo IV)'], 'view']);
  // A validade de uma declaração é só a sugestão do sistema: avisa, sem reprovar.
  assert.deepEqual(signal(item, [{ ...own, validUntil: '2027-01-10' }]), ['check', ['Vence antes da licitação (10/01/2027)'], 'view']);
  assert.deepEqual(signal({ ...item, files: [99] }, [file('DECLARACAO_MENOR', { id: 99, signatureConfirmedAt: 'x' })])[1],
    ['Não foi feita para este edital', 'Confira se segue o modelo (Anexo IV)']);
});

test('uma declaração atende várias exigências pelo mesmo modelo, e a conjunta as que não têm modelo próprio', () => {
  const evidence = (clause: string) => ({ source: 1, page: 18, clause, excerpt: 'Declaração.', verified: true, clauseVerified: true });
  const [first, second, other] = [read('DECLARACAO_HABILITACAO', { officialModel: 'Anexo IV', evidence: evidence('11.6.1 a') }),
    read('DECLARACAO_MENOR', { officialModel: 'ANEXO IV', evidence: evidence('11.6.1 d') }),
    read('DECLARACAO_ME_EPP', { officialModel: 'Anexo III', evidence: evidence('11.6.3') })];
  const shared = evaluatePreparation([first, second, other], context([declaration('DECLARACAO_HABILITACAO', { requirementId: first.id })]));
  assert.deepEqual(shared.map(({ signal: value, reasons }) => [value, reasons]), [['ok', []],
    ['check', ['Feita para o item 11.6.1 a: confira se serve', 'Confira se segue o modelo (ANEXO IV)']],
    ['missing', ['Não criada para este edital']]]);

  const plain = [read('DECLARACAO_MENOR'), read('DECLARACAO_ME_EPP', { officialModel: 'Anexo III' }), read(null, { suggestedType: { name: 'Declaração de vistoria', page: 'declaracoes' } })];
  const joint = declaration('DECLARACAO_CONJUNTA');
  assert.deepEqual(evaluatePreparation(plain, context([joint])).map(({ signal: value, reasons }) => [value, reasons[0]]),
    [['check', 'Declaração conjunta: confira se inclui esta'], ['check', 'Declaração conjunta: confira se inclui esta'], ['missing', 'Não criada para este edital']]);
  // Se o edital pede uma declaração conjunta, ela responde só por essa exigência: não esconde o que falta.
  assert.deepEqual(evaluatePreparation([...plain, read('DECLARACAO_CONJUNTA')], context([joint])).map(({ signal: value }) => value).sort(),
    ['missing', 'missing', 'missing', 'ok']);
});

test('portal, tipo fora da lista e exigência só para conferir', () => {
  assert.deepEqual(signal(read('DECLARACAO_MENOR', { channel: 'portal' }), [declaration('DECLARACAO_MENOR')]),
    ['check', ['Marque no portal da licitação'], null]);
  const missing = rowOf(read(null, { suggestedType: { name: 'Licença ambiental', page: 'habilitacao' } }));
  assert.deepEqual([missing.signal, missing.reasons, missing.action, missing.suggestedType?.name], ['missing', ['Não está na sua lista'], 'add-type', 'Licença ambiental']);
  const manual = rowOf(newRequirement({ label: 'Visita feita' }));
  assert.deepEqual([manual.signal, manual.reasons, manual.reviewable], ['check', ['Sem documento ligado'], true]);
  // A pessoa pode usar um arquivo que já tem, sem criar o tipo.
  const contract = file('CONTRATO_SOCIAL');
  assert.deepEqual(signal({ ...read(null), files: [contract.id] }, [contract]), ['ok', [], 'view']);
  assert.deepEqual(signal({ ...read('PROCURACAO'), files: [contract.id] }, [contract]), ['check', ['Arquivo de outro tipo'], 'view']);
});

test('leitura em dúvida pede conferência', () => {
  const valid = [file('SICAF', { validUntil: '2027-02-18' })];
  const evidence = { source: 1, page: 3, clause: '9.1', excerpt: 'Texto.', verified: false, clauseVerified: false };
  assert.deepEqual(signal(read('SICAF', { evidence }), valid)[1], ['Trecho não localizado no edital']);
  assert.deepEqual(signal(read('SICAF', { evidence: { ...evidence, verified: true } }), valid)[1], ['Confira o número do item']);
  assert.deepEqual(signal(read('SICAF', { unconfirmed: true }), valid)[1], ['Não apareceu na última leitura do edital']);
  assert.deepEqual(signal({ ...read('SICAF'), change: 'Alterada' }, valid)[1], ['Mudou na última leitura do edital']);
  assert.deepEqual(signal(read('SICAF', { onlyFor: 'itens de areia e brita' }), valid)[1], ['Só para: itens de areia e brita']);
  assert.deepEqual(signal(read('SICAF'), [{ ...valid[0]!, outdated: true }])[1], ['A proposta mudou depois deste documento']);
});

test('conferido vale para aqueles arquivos, e não esconde o que falta', () => {
  const review = { by: 1, at: '2026-12-28T10:00:00Z', versions: ['501:v1', '500:v1'] };
  const files = [file('ATESTADO_CAPACIDADE', { id: 500 }), file('ATESTADO_CAPACIDADE', { id: 501 })];
  const item = { ...read('ATESTADO_CAPACIDADE'), review };
  const reviewed = rowOf(item, files);
  assert.deepEqual([reviewed.signal, reviewed.reasons, reviewed.reviewed], ['ok', [], true]);
  assert.equal(rowOf(item, [files[0]!, { ...files[1]!, version: 'v2' }]).reviewed, false);
  assert.equal(rowOf(item, files.slice(1)).reviewed, false);
  const expired = file('SICAF', { id: 502, validUntil: '2027-01-01' });
  const row = rowOf({ ...read('SICAF'), review: { ...review, versions: ['502:v1'] } }, [expired]);
  assert.deepEqual([row.signal, row.reviewed, row.reviewable], ['missing', false, false]);
  assert.equal(signal({ ...read('DECLARACAO_MENOR', { channel: 'portal' }), review: { ...review, versions: [] } })[0], 'ok');
});

test('arquivo trocado por uma via nova: a escolha e a origem seguem, a conferência não', () => {
  const at = '2026-12-22T09:00:00-03:00';
  const old = declaration('DECLARACAO_MENOR', { id: 600, requirementId: 'x', supersededAt: at, current: false });
  const signed = declaration('DECLARACAO_MENOR', { id: 601, createdAt: at });
  assert.equal(followReplacements([signed, old]).find(({ id }) => id === 601)?.requirementId, 'x');
  const item = { ...read('DECLARACAO_MENOR'), files: [600], review: { by: 1, at, versions: ['600:v1'] } };
  const row = rowOf(item, [old, signed]);
  assert.deepEqual([row.files.map(({ id }) => id), row.signal, row.reviewed], [[601], 'ok', false]);
  const lost = rowOf(item, [old]);
  assert.deepEqual([lost.signal, lost.files], ['missing', []]);
  assert.deepEqual(selectableFiles([old, signed, file('PROPOSTA_COMERCIAL'), file('SICAF', { id: 602 })], catalog).map(({ id }) => id), [601, 602]);
});

test('grupos recolhidos: não vale para a empresa, depois de vencer e não se aplica', () => {
  const cooperative = read('CONTRATO_SOCIAL', { onlyFor: 'cooperativa' });
  assert.equal(rowOf(cooperative).group, 'company');
  assert.equal(rowOf({ ...cooperative, edits: ['scope'] }).group, 'main');
  assert.equal(rowOf(read('CONTRATO_SOCIAL', {}, { scope: 'future' })).group, 'later');
  assert.equal(rowOf(read('CONTRATO_SOCIAL', {}, { scope: 'excluded' })).group, 'excluded');
  assert.equal(rowOf({ ...read('CONTRATO_SOCIAL'), removed: true }).group, 'excluded');
  assert.equal(rowOf(read('CONTRATO_SOCIAL', {}, { scope: 'evaluate' })).group, 'main');
  const rows = evaluatePreparation([cooperative, read('CONTRATO_SOCIAL'), read('SICAF'), read('DECLARACAO_MENOR'),
    read(null, { suggestedType: { name: 'Planilha de custos', page: 'proposta' }, label: 'Planilha de custos' }),
    read('PROPOSTA_COMERCIAL', { label: 'Proposta comercial' })], context([file('SICAF', { validUntil: '2027-06-01' })]));
  assert.deepEqual(countRows(rows, 'habilitacao'), { ok: 1, check: 0, missing: 1, reviewed: 0, total: 2 });
  assert.deepEqual(countRows(rows, 'declaracoes'), { ok: 0, check: 0, missing: 1, reviewed: 0, total: 1 });
  assert.deepEqual(proposalReminders(rows).map(({ item }) => item.label), ['Planilha de custos']);
});

test('segue a ordem do edital: número, anexos e sem número por último', () => {
  const at = (reference: string, source: Partial<AnalyzedRequirement> = {}, fields: Partial<RequirementFields> = {}) =>
    read('SICAF', { label: [reference, source.officialModel].filter(Boolean).join(' '), ...source }, { reference, ...fields });
  const items = [at(''), at('Anexo X'), at('8 (a)', { annex: 'Termo de Referência' }), at('9.1.2 g'), at('Anexo IX'), at('10.1'), at('9.1.10'),
    at('9.1.2 Obs.'), at('7.2.5', { officialModel: 'Anexo X' }), at('9.1.2'), at('7.2.5', { officialModel: 'Anexo VI' }), at('8.3.2 / 11.6.2'),
    at('9.1.2.1'), at('Anexo B'), at('item 8.10, alínea b'), at('9.1.2 a)')];
  assert.deepEqual(evaluatePreparation(items, context()).map(({ item }) => item.label), ['7.2.5 Anexo VI', '7.2.5 Anexo X', '8.3.2 / 11.6.2',
    'item 8.10, alínea b', '9.1.2', '9.1.2 a)', '9.1.2 g', '9.1.2 Obs.', '9.1.2.1', '9.1.10', '10.1', '8 (a)', 'Anexo B', 'Anexo IX', 'Anexo X', '']);
});

test('o tipo criado com o nome sugerido passa a atender a exigência, menos quando a pessoa tirou o tipo', () => {
  const suggestion = { suggestedType: { name: 'registro no conselho  profissional', page: 'habilitacao' as const } };
  const items = [read(null, suggestion), { ...read(null, suggestion), edits: ['type' as const] }, read(null)];
  adoptTypes(items, catalog);
  assert.deepEqual(items.map(({ type }) => type), ['REGISTRO_CONSELHO', null, null]);
});
