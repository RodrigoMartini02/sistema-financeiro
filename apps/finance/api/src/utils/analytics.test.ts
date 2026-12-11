import assert from 'node:assert/strict';
import test from 'node:test';
import { ANALYTICS_ALLOWED_DOCUMENT, analyticsPagePath, canViewAnalytics } from './analytics';

test('a capacidade de métricas exige o documento autorizado em um acesso de admin', () => {
  const formatted = ANALYTICS_ALLOWED_DOCUMENT.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  assert.equal(canViewAnalytics('admin', formatted), true);
  assert.equal(canViewAnalytics('membro', formatted), false);
  assert.equal(canViewAnalytics('titular', formatted), false);
  assert.equal(canViewAnalytics('admin', '00000000000'), false);
  assert.equal(canViewAnalytics(null, formatted), false);
  assert.equal(canViewAnalytics(), false);
});

test('métricas descartam a query e o fragmento enviados por clientes antigos', () => {
  assert.equal(analyticsPagePath('/licitacoes?retorno=pendente#dados'), '/licitacoes');
  assert.equal(analyticsPagePath('/financas#contato?origem=teste'), '/financas');
  assert.equal(analyticsPagePath('sobre'), '/sobre');
  assert.equal(analyticsPagePath('/?origem=teste'), '/');
});
