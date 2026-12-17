import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipientBody } from './recipient';
test('adapta o tratamento municipal na cópia, preservando o modelo e outras saudações', () => {
  const paragraph = {
    type: 'paragraph',
    content: [
      { type: 'text', text: 'À PREFEITURA MUNICIPAL DE ' },
      { type: 'documentToken', attrs: { token: 'notice.agency' } },
    ],
  };
  const result = recipientBody(paragraph);
  assert.equal(result.content?.length, 1);
  assert.equal(result.content?.[0]?.attrs?.token, 'customer.recipient');
  assert.equal(paragraph.content.length, 2);
  paragraph.content[0]!.text = 'Ao órgão ';
  assert.deepEqual(recipientBody(paragraph), paragraph);
});
