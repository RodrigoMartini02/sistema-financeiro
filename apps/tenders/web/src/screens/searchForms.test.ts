import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { tendersQueryKeys } from '../services/queryKeys';
import { ContractsScreen } from './ContractsScreen';
import { SearchScreen } from './SearchScreen';

test('Editais e Contratos exibem as etiquetas explícitas e abrem sem aplicar palavras salvas', (context) => {
  // O runner TSX usa o runtime JSX clássico nos componentes importados de packages/ui.
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const client = new QueryClient();
  context.after(() => {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    client.clear();
  });
  client.setQueryData(tendersQueryKeys.noticeInterests(null, null), {
    terms: ['software', 'gestão escolar', 'GESTAO ESCOLAR'], updatedAt: '2026-12-10T12:00:00Z',
  });

  const { createElement } = React;
  for (const [path, screen] of [['/buscar', createElement(SearchScreen)], ['/contratos', createElement(ContractsScreen)]] as const) {
    const render = (entry: string) => renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(MemoryRouter, { initialEntries: [entry] },
        createElement(Routes, {},
          createElement(Route, { element: createElement(Outlet, { context: 'M' }) }, createElement(Route, { path, element: screen }))))));
    const initial = render(path);
    assert.equal([...initial.matchAll(/type="search"/g)].length, 1, path);
    assert.match(initial, /type="submit"[^>]*>Buscar<\/button>/);
    const label = path === '/buscar' ? 'editais' : 'contratos';
    const resultsArea = initial.indexOf(`aria-label="Rolagem de ${label}"`);
    const search = initial.indexOf('type="search"');
    const filters = initial.indexOf('>Filtros</button>');
    assert.ok(search >= 0 && resultsArea > search, path);
    assert.ok(filters >= 0 && resultsArea > filters, path);
    assert.ok(initial.indexOf('aria-label="Paginação"') > resultsArea, path);
    assert.match(initial, /Palavras salvas/);
    assert.doesNotMatch(initial, /aria-label="Remover |meu ramo/i);
    const explicit = render(`${path}?termo=gest%C3%A3o+escolar&modo=ou`);
    assert.match(explicit, /aria-label="Remover gestão escolar"/);
    assert.doesNotMatch(explicit, /Remover software|Remover GESTAO ESCOLAR/);
  }
});
