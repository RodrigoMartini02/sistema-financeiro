import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { resolveDocumentFields, inspect } from './documentFields';
import { readStudioInput, SETTINGS_ID, validBody } from './documentInput';

const letterhead = { kind: 'letterhead', paper: { pieces: [], watermark: '', numbers: true } };
const draft = { title: 'Timbre', revision: 0, payload: letterhead };

test('documentos recusam conta enviada pelo cliente, tipos indevidos e troca do registro de configuração', () => {
  assert.deepEqual(readStudioInput(randomUUID(), draft), draft);
  assert.throws(() => readStudioInput(randomUUID(), { ...draft, accountId: 2 }));
  assert.throws(() => readStudioInput(SETTINGS_ID, draft));
  assert.throws(() => readStudioInput(randomUUID(), { ...draft, pdf: 'invalid' }));
  assert.throws(() => readStudioInput(randomUUID(), { ...draft, revision: -1 }));
});
test('o documento guarda referências de imagem, sem URLs externas, HTML ou arquivos embutidos', () => {
  const image = (src: string) => ({ type: 'doc', content: [{ type: 'image', attrs: { src } }] });
  assert.ok(validBody(image('0'.repeat(64))));
  assert.equal(validBody(image('https://example.org/logo.png')), false);
  assert.equal(validBody(image('data:image/png;base64,AAAA')), false);
  assert.equal(validBody({ type: 'doc', content: [{ type: 'script' }] }), false);
  assert.equal(validBody({ type: 'doc', content: [{ type: 'paragraph', attrs: { onclick: 'invalid' } }] }), false);
});
test('recusa árvores de conteúdo excessivamente profundas ou com variáveis incompletas', () => {
  let node: unknown = { type: 'paragraph' };
  for (let i = 0; i < 23; i++) node = { type: 'blockquote', content: [node] };
  assert.equal(validBody({ type: 'doc', content: [node] }), false);
  assert.equal(validBody({ type: 'doc', content: [{ type: 'documentToken' }] }), false);
});
test('aceita recuos, estilos e paginação sem alterar dados de modelos antigos', () => {
  const writing = {
    kind: 'template',
    body: { type: 'doc', content: [{ type: 'paragraph' }] },
    letterheadId: 'none',
    values: {},
    layout: { top: 42, bottom: 32, left: 22, right: 22, spacing: 1.3, after: 8 },
    representativeId: null,
    partnerId: null,
    proposalId: null,
    noticeId: null,
  };
  const input = { ...draft, payload: writing };
  assert.deepEqual(readStudioInput(randomUUID(), input), input);
  const format = {
    indent: 'hanging',
    distance: 1.25,
    marker: 'roman',
    keepNext: true,
    widows: true,
    breakBefore: false,
  };
  const modern = {
    ...draft,
    payload: {
      ...writing,
      layout: { ...writing.layout, styles: { item: format }, safety: 4, repeatHeader: true, signatureSpace: 3 },
      body: {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { format, styleName: 'item' } }, { type: 'pageBreak' }],
      },
    },
  };
  assert.deepEqual(readStudioInput(randomUUID(), modern), modern);
  for (const attrs of [
    { distance: -1 },
    { distance: 11 },
    { indent: 'css' },
    { marker: 'html' },
    { style: 'position:absolute' },
    { family: 'URL' },
  ])
    assert.equal(validBody({ type: 'doc', content: [{ type: 'paragraph', attrs: { format: attrs } }] }), false);
});
test('a API exige o representante vinculado e o campo obrigatório do timbrado mesmo com valores simulados', () => {
  const model = {
    kind: 'document' as const,
    body: { type: 'doc', content: [{ type: 'signatureBlock' }] },
    letterheadId: 'none',
    values: { 'signer.name': 'Fulano' },
    layout: { top: 30, bottom: 20, left: 30, right: 20, spacing: 1.5, after: 6 },
    representativeId: null,
    partnerId: null,
    proposalId: null,
    noticeId: null,
  };
  const context = resolveDocumentFields(
    '2026-12-17',
    {
      kind: 'settings',
      defaultId: 'company',
      fields: [{ key: 'custom.field', label: 'Campo obrigatório', required: true, value: '' }],
    },
    {
      size: null,
      tradeName: null,
      mainCnae: null,
      document: null,
      legalName: null,
      legalNature: null,
      openingDate: null,
    },
    [],
    model,
  );
  assert.deepEqual(
    inspect(model.body, { ...letterhead.paper, watermark: '{{custom.field}}' }, context, model.layout).missing,
    ['custom.field', 'signer.name'],
  );
});
