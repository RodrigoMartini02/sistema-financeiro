import test from 'node:test';
import assert from 'node:assert/strict';
import { amountWords, money } from './money';
import { signature } from './format';
import { paginate, pageSizes } from './pagination';
import { definition, proposalPreviewDefinition } from './pdfDefinition';
import { companyPaper, emptySettings, newWriting, noPaper, type EditorNode } from './studio';
import { fill, inspect, previewContext, resolveFields, token } from './variables';
import type { CompanyProfile, VaultPerson } from '../../types';
import type { ProposalDraft } from '../../services/proposalDraftService';

const company = { legalName: 'Exemplo', document: '12345678000100', city: 'Brasília' } as CompanyProfile;
const people = [
  { id: 1, name: 'Pessoa 1', roles: ['SOCIO_ADMINISTRADOR'] },
  { id: 2, name: 'Pessoa 2', roles: ['SOCIO'] },
] as VaultPerson[];

/** Um documento de exemplo (o sistema não traz modelos prontos): título, órgão, empresa, itens, local e data, assinatura. */
function paragraph(parts: Array<string | EditorNode>, styleName?: 'date' | 'recipient'): EditorNode {
  return {
    type: 'paragraph',
    ...(styleName ? { attrs: { styleName } } : {}),
    content: parts.map((part) => (typeof part === 'string' ? { type: 'text', text: part } : part)),
  };
}
const sampleBody: EditorNode = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, styleName: 'title' }, content: [{ type: 'text', text: 'PROPOSTA COMERCIAL' }] },
    paragraph(['Ao órgão ', token('notice.agency')], 'recipient'),
    paragraph([token('company.name'), '  ·  CNPJ ', token('company.cnpj')]),
    paragraph(['Apresentamos nossa proposta para ', token('notice.object'), '.']),
    paragraph([token('proposal.items')]),
    paragraph([token('date.place')], 'date'),
    { type: 'signatureBlock' },
  ],
};

test('os marcadores do documento têm variável cadastrada; sem representante, falta o assinante', () => {
  const ctx = resolveFields(emptySettings, company, people);
  const result = inspect(sampleBody, companyPaper(false), ctx);
  assert.deepEqual(result.invalid, []);
  assert.ok(result.used.every((k) => ctx.fields.some((f) => f.key === k)));
  assert.ok(result.missing.includes('signer.name'));
  for (const removed of ['extra.agent', 'extra.attorney', 'extra.technical']) {
    assert.equal(ctx.fields.some((f) => f.key === removed), false, removed + ' saiu do catálogo');
  }
});
test('sócio, representante e CPF não são adivinhados, mesmo com nome preenchido', () => {
  const doc = newWriting('document', 'company');
  doc.partnerId = 2;
  doc.representativeId = 1;
  const ctx = resolveFields(emptySettings, company, people, doc);
  assert.equal(ctx.values['partner.name'], 'Pessoa 2');
  assert.equal(ctx.values['signer.name'], 'Pessoa 1');
  assert.equal(ctx.grids['partner.list'].length, 3);
  assert.equal(ctx.values['partner.cpf'], '');
  assert.equal(fill('{{company.name}} / {{company.cnpj}}', ctx), 'Exemplo / 12.345.678/0001-00');
  assert.deepEqual(inspect(token('partner.cpf'), noPaper, ctx).missing, ['partner.cpf']);
});
test('a assinatura institucional sem vínculo mostra só a empresa e não exige uma pessoa', () => {
  const block = { type: 'signatureBlock' };
  const doc = newWriting('document', 'company');
  const ctx = resolveFields(emptySettings, company, people, doc);
  const expected = ['Exemplo', 'CNPJ nº 12.345.678/0001-00'];
  assert.deepEqual(signature(doc.layout, ctx), expected);
  assert.deepEqual(inspect(block, noPaper, ctx, doc.layout).missing, []);
  const required = inspect(token('signer.name'), noPaper, ctx, doc.layout).missing;
  assert.deepEqual(required, ['signer.name']);
  assert.deepEqual(signature(doc.layout, previewContext(ctx, required, true)), expected);
  assert.deepEqual(inspect(block, noPaper, ctx, { ...doc.layout, showSigner: true }).missing, [
    'signer.name',
    'signer.role',
  ]);
});
test('a assinatura respeita o representante salvo ou vinculado à proposta e a opção de ocultá-lo', () => {
  const doc = newWriting('document', 'company');
  const proposal: ProposalDraft = {
    id: 'proposta',
    title: 'Proposta',
    revision: 1,
    updatedAt: '2026-12-17T00:00:00Z',
    representativeId: 1,
    items: [],
  };
  const linked = resolveFields(emptySettings, company, people, doc, undefined, proposal);
  const saved = resolveFields(emptySettings, company, people, { ...doc, representativeId: 1 });
  for (const ctx of [linked, saved]) {
    assert.deepEqual(signature(doc.layout, ctx).slice(2), ['Pessoa 1', 'Sócio-administrador']);
    assert.equal(signature({ ...doc.layout, showSigner: false }, ctx).length, 2);
  }
});
test('valores da proposta respeitam os centavos do servidor, descontos e preços incompletos', () => {
  const item = { total: '1234.50', quantity: '3', unitPrice: '411.50', description: 'Item', discount: '0', unit: 'UN' };
  const draft = { representativeId: 1, items: [item, { ...item, total: '0.05' }] } as ProposalDraft;
  const ctx = resolveFields(emptySettings, company, people, undefined, undefined, draft);
  assert.equal(ctx.values['proposal.total'], 'R$ 1.234,55');
  assert.equal(ctx.values['proposal.words'], 'mil duzentos e trinta e quatro reais e cinquenta e cinco centavos');
  assert.equal(ctx.values['signer.name'], 'Pessoa 1');
  assert.equal(ctx.grids['proposal.items'].length, 3);
  draft.items[0].total = null;
  const pending = resolveFields(emptySettings, company, people, undefined, undefined, draft);
  assert.equal(pending.values['proposal.total'], '');
  assert.ok(inspect(sampleBody, noPaper, pending).missing.includes('proposal.items'));
});
test('prévia da proposta usa os preços salvos e não inclui dados de identificação da empresa', () => {
  const proposal = { items: [{ number: '7', description: 'Licença', quantity: '12', unit: 'mês',
    unitPrice: '33', discount: '0', total: '396.00', basis: 'price' }] } as ProposalDraft;
  const fields = resolveFields(emptySettings, company, people, undefined, undefined, proposal);
  const pdf = proposalPreviewDefinition({ kind: 'proposal-preview', notice: '033/2026', adapted: true,
    rows: fields.grids['proposal.items'], total: fields.values['proposal.total'] });
  const content = JSON.stringify(pdf.content);
  assert.match(content, /Proposta de preços readequada/);
  assert.match(content, /033\/2026/);
  assert.match(content, /Licença/);
  assert.match(content, /Total da proposta +R\$ 396,00/);
  assert.doesNotMatch(content, /Exemplo|Pessoa 1|12345678000100/);
  assert.equal(typeof pdf.footer, 'function');
});

test('extenso usa singular, plural, milhão e centavos sem arredondar', () => {
  assert.equal(amountWords(0n), 'zero reais');
  assert.equal(amountWords(1n), 'um centavo');
  assert.equal(amountWords(101n), 'um real e um centavo');
  assert.equal(amountWords(100000000n), 'um milhão de reais');
  assert.equal(amountWords(200010000n), 'dois milhões e cem reais');
  assert.equal(money(9007199254740993n), 'R$ 90.071.992.547.409,93');
});
test('bloqueia campos desconhecidos e marcadores crus, permite variáveis opcionais', () => {
  const ctx = resolveFields(
    { ...emptySettings, fields: [{ key: 'custom.demo', label: 'Extra', required: false, value: '' }] },
    company,
    people,
  );
  assert.equal(inspect({ type: 'text', text: '{{chave}}' }, noPaper, ctx).invalid.length, 1);
  assert.deepEqual(inspect(token('custom.demo'), noPaper, ctx).missing, []);
  assert.deepEqual(inspect(token('custom.removed'), noPaper, ctx).missing, ['custom.removed']);
});

test('a data e o bloco de assinatura ficam juntos no PDF', () => {
  const writing = newWriting('document', 'company', sampleBody);
  writing.representativeId = 1;
  const context = resolveFields(emptySettings, company, people, writing);
  const paper = companyPaper(false);
  const areas = pageSizes(writing.layout, paper);
  const result = paginate(
    [
      { top: 800, bottom: 830, keep: true },
      { top: 830, bottom: 1000 },
    ],
    areas,
  );
  assert.equal(result.cuts[0]?.index, 0);
  const pages = Array.from({ length: result.count }, () => ({ text: [], boxes: [], images: [] }));
  const doc = definition({ writing, paper, context, images: {}, pages, areas, draft: false });
  assert.ok(Array.isArray(doc.content));
  assert.equal(
    doc.content.filter((entry) => typeof entry === 'object' && 'pageBreak' in entry && entry.pageBreak === 'before')
      .length,
    1,
  );
  assert.doesNotMatch(JSON.stringify(doc.content), /documentToken|\{\{[^{}]+\}\}/);
});
