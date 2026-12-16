import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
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
