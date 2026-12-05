import assert from 'node:assert/strict';
import test from 'node:test';
import { tendersQueryKeys } from '../services/queryKeys';
import { catalogSphereFromUrl, queryWithCatalogSphere } from './catalogSphere';

test('link com uma esfera vale; link antigo com múltiplas volta ao municipal', () => {
  assert.equal(catalogSphereFromUrl(new URLSearchParams('q=pavimentação')), undefined);
  assert.equal(catalogSphereFromUrl(new URLSearchParams('sphere=F')), 'F');
  assert.equal(catalogSphereFromUrl(new URLSearchParams('sphere=E&sphere=F')), 'M');
  assert.equal(catalogSphereFromUrl(new URLSearchParams('sphere=D')), 'M');
});

test('mudar de esfera substitui o recorte e separa os caches das telas', () => {
  const municipal = queryWithCatalogSphere('q=asfalto&sphere=F', 'M');
  assert.equal(municipal, 'q=asfalto&catalogSphere=M');
  assert.equal(queryWithCatalogSphere(municipal, 'E'), 'q=asfalto&catalogSphere=E');
  assert.notDeepEqual(tendersQueryKeys.dashboardView('E'), tendersQueryKeys.dashboardView('M'));
  assert.notDeepEqual(tendersQueryKeys.dashboardContracts('E'), tendersQueryKeys.dashboardContracts('F'));
  assert.notDeepEqual(tendersQueryKeys.competitorSummary('M'), tendersQueryKeys.competitorSummary('F'));
});
