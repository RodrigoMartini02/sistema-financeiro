import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { tendersQueryKeys } from '../services/queryKeys';
import { queryWithCatalogSphere } from '../utils/catalogSphere';
import { parseContractSearchParams } from '../utils/contractFilters';
import { withPaging } from '../utils/infiniteList';
import { parseSearchParams, toApiQuery } from '../utils/searchFilters';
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
  client.setQueryData(tendersQueryKeys.domains, {
    states: ['SC'], municipalities: [{ code: '4206009', name: 'Governador Celso Ramos', state: 'SC' }],
    modalities: [{ id: 6, name: 'Pregão eletrônico' }],
    situations: [{ id: 1, name: 'Divulgado' }],
    contractCategories: [{ id: 1, name: 'Serviços' }],
    contractTypes: [{ id: 1, name: 'Acordo' }], spheres: [],
  });

  const { createElement } = React;
  for (const [path, screen] of [['/buscar', createElement(SearchScreen)], ['/contratos', createElement(ContractsScreen)]] as const) {
    const render = (entry: string) => renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(MemoryRouter, { initialEntries: [entry] },
        createElement(Routes, {},
          createElement(Route, { element: createElement(Outlet, { context: 'M' }) }, createElement(Route, { path, element: screen }))))));
    const initial = render(path);
    const suggestions = /Sugestões para sua empresa/;
    assert.doesNotMatch(initial, suggestions);
    client.setQueryData(tendersQueryKeys.access, { account: { id: 9 }, permissions: { manageCompany: false } });
    assert.doesNotMatch(render(path), suggestions);
    client.setQueryData(tendersQueryKeys.access, { account: { id: 9 }, permissions: { manageCompany: true } });
    if (path === '/buscar') {
      const allowed = render(path);
      assert.match(allowed, /Minhas palavras/);
      assert.match(allowed, /aria-expanded="false" aria-controls="[^"]+"[^>]*>[\s\S]*?Sugestões para sua empresa/);
      assert.doesNotMatch(render('/buscar?busca=7'), suggestions);
      assert.doesNotMatch(render('/buscar?minhasBuscas=1'), suggestions);
      assert.equal(client.getQueryCache().findAll({ queryKey: tendersQueryKeys.companySuggestions }).length, 0);
    } else {
      assert.doesNotMatch(render(path), suggestions);
    }
    client.removeQueries({ queryKey: tendersQueryKeys.access, exact: true });

    assert.equal([...initial.matchAll(/type="search"/g)].length, 1, path);
    assert.match(initial, /type="submit"[^>]*>Buscar<\/button>/);
    const label = path === '/buscar' ? 'editais' : 'contratos';
    const resultsArea = initial.indexOf(`aria-label="Rolagem de ${label}"`);
    const search = initial.indexOf('type="search"');
    const filters = initial.indexOf('>Filtros</button>');
    assert.ok(search >= 0 && resultsArea > search, path);
    assert.ok(filters >= 0 && resultsArea > filters, path);
    const panel = initial.slice(filters, resultsArea);
    const locationFields = ['>Localidade</h3>', 'aria-label="UF"', 'aria-pressed="false"', 'aria-label="Município"'];
    const order = path === '/buscar'
      ? [...locationFields, '>CNPJ do órgão</h3>', 'aria-label="Ano da compra"', 'aria-label="Publicação: de"',
        'aria-label="Encerramento: de"', '>Valor estimado</h3>', '>Modalidade</span>', '>Situação</span>']
      : ['>CNPJ do órgão</h3>', '>CNPJ do fornecedor</h3>', ...locationFields, 'aria-label="Ano do contrato"',
        'aria-label="Publicação: de"', 'aria-label="Vencimento: de"', '>Valor global</h3>', 'aria-label="Vigência"', '>Categoria</span>'];
    let previousFilter = -1;
    for (const field of order) {
      const position = panel.indexOf(field, previousFilter + 1);
      assert.ok(position > previousFilter, `${path} deve exibir ${field} na ordem dos filtros`);
      previousFilter = position;
    }
    assert.equal([...panel.matchAll(/<details\b/g)].length, path === '/buscar' ? 2 : 1, path);
    assert.doesNotMatch(panel, /<details[^>]*\sopen=|Mais filtros|Em Meus editais|Tipo de contrato|Monitorados/);
    assert.ok(initial.indexOf('aria-label="Paginação"') > resultsArea, path);
    assert.match(initial, /Palavras salvas/);
    assert.doesNotMatch(initial, /aria-label="Remover |meu ramo/i);
    const explicit = render(`${path}?termo=gest%C3%A3o+escolar&modo=ou`);
    assert.match(explicit, /aria-label="Remover gestão escolar"/);
    assert.doesNotMatch(explicit, /Remover software|Remover GESTAO ESCOLAR/);
    assert.doesNotMatch(explicit, /Busca por palavras-chave|Consultar fonte oficial/);
    assert.match(render(path + '?numero=1'), /aria-label="Remover 1"/);

    if (path === '/buscar') {
      const params = new URLSearchParams('q=software&termo=gest%C3%A3o+tribut%C3%A1ria&modo=ou&uf=SC&municipio=4206009&modalidade=6&ano=2024');
      const query = queryWithCatalogSphere(toApiQuery(parseSearchParams(params)), 'M');
      const liveQuery = new URLSearchParams(query);
      liveQuery.set('source', 'auto');
      const liveKey = tendersQueryKeys.noticeList(withPaging(liveQuery.toString(), { page: 1, perPage: 30 }));
      client.setQueryData([...liveKey, null, null], {
        source: 'pncp', partial: true, page: 1, perPage: 30, hasNext: false,
        items: [{ id: null, pncpControlNumber: '82892373000189-1-000015/2024', procurementObject: 'Gestão tributária' }],
      });
      const live = render(`${path}?${params}`);
      assert.match(live, /Consulta parcial\. Atualize a busca/);
      assert.match(live, /Atualizar busca/);
      assert.doesNotMatch(live, /Buscar no acervo|Consultar fonte oficial/);
      assert.match(live, /editalPncp=82892373000189-1-000015%2F2024/);

      const broad = new URLSearchParams('numero=90030%2F2024');
      const broadApi = new URLSearchParams(queryWithCatalogSphere(toApiQuery(parseSearchParams(broad)), 'M'));
      broadApi.set('source', 'auto');
      const broadKey = tendersQueryKeys.noticeList(withPaging(broadApi.toString(), { page: 1, perPage: 30 }));
      client.setQueryData([...broadKey, null, null], { items: [], page: 1, perPage: 30, officialRequirements: ['location'] });
      const broadResult = render(`${path}?${broad}`);
      assert.match(broadResult, /Selecione uma UF ou um município, ou informe o CNPJ do órgão para ampliar a busca/);
      assert.match(broadResult, /Nenhum resultado para este recorte/);

      params.set('fonte', 'acervo');
      for (const page of [1, 2]) {
        const key = tendersQueryKeys.noticeList(withPaging(liveQuery.toString(), { page, perPage: 30 }));
        client.setQueryData([...key, null, null], { items: [], page, perPage: 30, total: 0, hasNext: false });
      }
      client.setQueryData(tendersQueryKeys.searchCoverage('dataset=notices&municipality=4206009&year=2024&state=SC&modality=6&catalogSphere=M'), {
        sources: [{ id: 'pncp', label: 'PNCP', url: 'https://pncp.gov.br/app/editais', status: 'partial', confirmedAt: null,
          period: { from: '2024-01-01', to: '2024-12-31' } }],
      });
      const empty = render(`${path}?${params}`);
      assert.match(empty, /Nenhum resultado para este recorte/);
      assert.match(empty, /Portal oficial do PNCP/);
      assert.match(empty, /Cobertura parcial/);
      assert.match(empty, /01\/01\/2024 a 31\/12\/2024/);
      const href = empty.match(/href="\/contratos\?([^"]+)"[^>]*>Procurar em Contratos/)?.[1];
      assert.ok(href);
      const contractParams = new URLSearchParams(href.replace(/&amp;/g, '&'));
      const contract = parseContractSearchParams(contractParams);
      assert.equal(contractParams.get('sphere'), 'M');
      assert.deepEqual(contract.states, ['SC']);
      assert.deepEqual(contract.municipalityCodes, ['4206009']);
      assert.equal(contract.q, 'software');
      assert.deepEqual(contract.terms, ['gestão tributária']);
      assert.equal(contract.termsMode, 'OU');
      assert.equal(contract.contractYear, null);

      params.set('pagina', '2');
      const emptyPage = render(`${path}?${params}`);
      assert.match(emptyPage, /Esta página está vazia/);
      assert.match(emptyPage, /Primeira página/);
      assert.doesNotMatch(emptyPage, /Cobertura e fontes oficiais/);
    }
  }
});
