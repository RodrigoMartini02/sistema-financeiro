import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SearchCoverage } from '../services/overviewService';
import { tendersQueryKeys } from '../services/queryKeys';
import { SearchCoverageDetails } from './SearchCoverageDetails';

test('busca vazia mostra portais oficiais e evidência de cobertura do recorte ativo', () => {
  const client = new QueryClient();
  const query = 'dataset=notices&municipality=4305702&year=2025&catalogSphere=M';
  const statuses = ['verified', 'partial', 'pending', 'unavailable', 'unknown'] as const;
  client.setQueryData<SearchCoverage>(tendersQueryKeys.searchCoverage(query), {
    sources: statuses.map((status) => ({
      id: status, status, label: 'Portal de teste', url: 'https://dados.tce.rs.gov.br/dataset',
      confirmedAt: status === 'verified' ? '2026-12-04T10:00:00Z' : null,
    })),
  });
  const render = (year: number) => renderToStaticMarkup(createElement(QueryClientProvider, { client },
    createElement(SearchCoverageDetails, { dataset: 'notices', scope: 'M', municipalityCodes: ['4305702'], year })));
  const html = render(2025);
  for (const label of ['Recorte consultado', 'Cobertura parcial', 'Consulta pendente', 'Fonte indisponível', 'Cobertura desconhecida',
    'Última consulta confirmada', 'https://dados.tce.rs.gov.br/dataset']) assert.ok(html.includes(label), label);
  assert.match(render(2026), /Consultando a cobertura/);
  client.clear();
});
