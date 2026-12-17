import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Copy, Trash2 } from 'lucide-react';
import { DocumentIconButton } from './DocumentIconButton';
import { Pager } from './commercial/Kit';

test('ações compactas têm nome, dica e não submetem o formulário', (context) => {
  // O runner TSX carrega os componentes compartilhados com o runtime JSX clássico.
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'React', previous);
    else Reflect.deleteProperty(globalThis, 'React');
  });

  const render = (disabled: boolean) => renderToStaticMarkup(React.createElement(DocumentIconButton, {
    label: 'Remover linha', ariaLabel: 'Remover linha 2', icon: Trash2, tone: 'delete', disabled, onClick() {},
  }));
  assert.match(render(false), /<button[^>]*type="button"/);
  assert.match(render(false), /aria-label="Remover linha 2"/);
  assert.match(render(false), />Remover linha<\/span>/);
  assert.match(render(true), /<button[^>]*disabled/);
  assert.doesNotMatch(render(true), />Remover linha<\/span>/);

  const copy = renderToStaticMarkup(React.createElement(DocumentIconButton, {
    label: 'Duplicar', tone: 'neutral', icon: Copy, onClick() {},
  }));
  assert.match(copy, /aria-label="Duplicar"/);
  assert.match(copy, /<svg[^>]*aria-hidden="true"/);
});

test('uma página de resultados comerciais não exibe paginação sem destino', () => {
  const render = () => renderToStaticMarkup(React.createElement(Pager, {
    state: { page: 0, setPage() {} }, more: false,
  }));
  assert.equal(render(), '');
});
