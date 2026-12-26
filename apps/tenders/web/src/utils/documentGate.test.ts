import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldRecheckAccessOnFocus } from '../hooks/useTenderAccess';
import { requiresCompleteDocuments } from './documentGate';

test('documento obrigatório pendente: só a preparação e o Comercial esperam; a consulta abre', () => {
  for (const path of [
    '/documentos', '/documentos/', '/clientes', '/produtos', '/orcamentos',
    '/configuracoes/modelos-documentos', '/configuracoes/timbrados', '/configuracoes/regras-de-precificacao',
    '/configuracoes/integracoes-ia',
  ]) {
    assert.equal(requiresCompleteDocuments(path), true, path);
  }
  for (const path of [
    '/', '/buscar', '/contratos', '/contratos/abc', '/concorrentes', '/editais/7', '/buscas', '/favoritos', '/acompanhamento',
    '/documentos-pendentes', '/configuracoes/empresa', '/configuracoes/dependentes', '/configuracoes/assinatura',
    '/configuracoes/tipos-documento', '/documentosx', '/configuracoes/timbrados/extra',
  ]) {
    assert.equal(requiresCompleteDocuments(path), false, path);
  }
});

test('acesso: sem liberação (403) ou vencido (402), voltar à aba confere de novo; o resto não', () => {
  assert.equal(shouldRecheckAccessOnFocus({ status: 'error', error: { status: 403 } }), true);
  assert.equal(shouldRecheckAccessOnFocus({ status: 'error', error: { status: 402 } }), true);
  assert.equal(shouldRecheckAccessOnFocus({ status: 'error', error: { status: 500 } }), false);
  assert.equal(shouldRecheckAccessOnFocus({ status: 'error', error: null }), false);
  assert.equal(shouldRecheckAccessOnFocus({ status: 'success', error: null }), false);
});
