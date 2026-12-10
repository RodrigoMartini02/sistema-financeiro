import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { tendersQueryKeys } from '../services/queryKeys';
import { ContractsScreen } from './ContractsScreen';
import { SearchScreen } from './SearchScreen';

test('Editais e Contratos exibem o campo Buscar com a mesma lista de palavras-chave', (context) => {
  // O runner TSX usa o runtime JSX clássico nos componentes importados de packages/ui.
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const client = new QueryClient();
  context.after(() => {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    client.clear();
  });
  client.setQueryData(tendersQueryKeys.noticeInterests(null), {
    terms: ['software', 'gestão escolar', 'GESTAO ESCOLAR'], updatedAt: '2026-12-10T12:00:00Z',
  });

  const { createElement } = React;
  for (const [path, screen] of [['/buscar', createElement(SearchScreen)], ['/contratos', createElement(ContractsScreen)]] as const) {
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(MemoryRouter, { initialEntries: [path] },
        createElement(Routes, {},
          createElement(Route, { element: createElement(Outlet, { context: 'M' }) }, createElement(Route, { path, element: screen }))))));
    assert.equal([...html.matchAll(/type="search"/g)].length, 1, path);
    assert.match(html, /type="submit"[^>]*>Buscar<\/button>/);
    assert.match(html, /aria-label="Remover software"/);
    assert.match(html, /aria-label="Remover gestão escolar"/);
    assert.doesNotMatch(html, /Remover GESTAO ESCOLAR/);
    assert.doesNotMatch(html, /Palavras-chave do meu ramo|Nova palavra-chave|Todas as palavras|Qualquer palavra/);
  }
});
