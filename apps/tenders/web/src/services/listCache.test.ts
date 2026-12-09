import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import { listDependsOnFavorites, listDependsOnTracking, patchCachedContract, patchCachedNotice } from './listCache';
import { isListPageKey, tendersQueryKeys } from './queryKeys';

test('cache das listas: só a chave de lista paginada tem o marcador, dentro do grupo de editais ou de contratos', () => {
  assert.equal(isListPageKey(tendersQueryKeys.noticeList('sort=closingAsc')), true);
  assert.equal(isListPageKey(tendersQueryKeys.contractList('sort=expiryAsc')), true);
  assert.equal(isListPageKey(tendersQueryKeys.noticeSearch('sort=closingAsc')), false);
  assert.equal(isListPageKey(tendersQueryKeys.contractSearch('sort=expiryAsc')), false);
  assert.equal(isListPageKey(tendersQueryKeys.notice(7)), false);
  assert.equal(isListPageKey(tendersQueryKeys.cnpjWinners('22493902000140')), false);
  assert.equal(isListPageKey(tendersQueryKeys.notificationList('perPage=10')), false, 'a lista curta do sino');

  const [root, group] = tendersQueryKeys.noticeList('x');
  assert.deepEqual([root, group], [tendersQueryKeys.notices[0], tendersQueryKeys.notices[1]], 'dentro do grupo, para a troca de conta invalidar');
  assert.deepEqual(tendersQueryKeys.noticeList('x').slice(0, 3), [...tendersQueryKeys.noticeListPages]);
  assert.deepEqual(tendersQueryKeys.contractList('x').slice(0, 3), [...tendersQueryKeys.contractListPages]);
});

test('cache das listas: o favorito só muda a posição dos itens nas listas só de favoritos', () => {
  assert.equal(listDependsOnFavorites('favoritesOnly=true&sort=closingAsc'), true);
  assert.equal(listDependsOnFavorites('q=obra&favoritesOnly=true'), true);
  assert.equal(listDependsOnFavorites('q=obra&sort=closingAsc'), false);
  assert.equal(listDependsOnFavorites('favoritesOnly=false'), false);
});

test('cache das listas: atualiza apenas os itens correspondentes em páginas já consultadas', () => {
  const client = new QueryClient();
  const notices = tendersQueryKeys.noticeList('page=2&perPage=10');
  const contracts = tendersQueryKeys.contractList('page=1&perPage=30');
  const notice = { id: 99, isFavorite: false };
  const contract = { pncpControlNumber: 'contrato', isFavorite: false };
  const other = { pncpControlNumber: 'outro', isFavorite: false };
  client.setQueryData(notices, { items: [notice] });
  client.setQueryData(contracts, { items: [other, contract] });
  patchCachedNotice(client, notice.id, (item) => ({ ...item, isFavorite: true }));
  patchCachedContract(client, contract.pncpControlNumber, (item) => ({ ...item, isFavorite: true }));
  assert.deepEqual(client.getQueryData(notices), { items: [{ ...notice, isFavorite: true }] });
  assert.deepEqual(client.getQueryData(contracts), { items: [other, { ...contract, isFavorite: true }] });
  client.clear();
});

test('cache das listas: o acompanhamento afeta as listas com filtro de etapa e as que ocultam descartados', () => {
  assert.equal(listDependsOnTracking('trackingStatus=ANALISAR&sort=closingAsc'), true);
  assert.equal(listDependsOnTracking('trackingStatus=SEM'), true);
  assert.equal(listDependsOnTracking('hideDiscarded=true&sort=closingAsc'), true);
  assert.equal(listDependsOnTracking('hideDiscarded=false&sort=closingAsc'), false);
});
