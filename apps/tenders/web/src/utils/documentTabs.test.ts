import assert from 'node:assert/strict';
import test from 'node:test';
import { activeDocumentTab, documentTabs, documentTabSearch, documentsOrigin, preparationLink, preparationReturn } from './documentTabs';

test('Documentos abre em propostas e os tipos do editor levam à aba de origem do documento', () => {
  assert.deepEqual(documentTabs.map(t => t.id), ['proposta', 'habilitacao', 'declaracoes']);
  for (const query of ['', 'aba=inexistente', 'proposta=original', 'tipo=FICHA_CADASTRAL_FORNECEDOR']) {
    assert.equal(activeDocumentTab(new URLSearchParams(query)), 'proposta');
  }
  assert.equal(activeDocumentTab(new URLSearchParams('aba=habilitacao&tipo=DECLARACAO_CONJUNTA')), 'declaracoes');
  assert.equal(activeDocumentTab(new URLSearchParams('tipo=ANTIGO')), 'habilitacao');
});

test('mudar de aba conserva o edital sem reabrir formulário, anexo ou editor', () => {
  const from = new URLSearchParams('edital=44&aba=habilitacao&origem=documentos&pessoa=2&anexar=1&editar=id&novo=1&preparacao=1&proposta=r&tipo=X&exigencia=a&oficial=x&anonimo=1&arquivo=b');
  assert.equal(documentTabSearch(from, 'declaracoes').toString(), 'edital=44&aba=declaracoes');
  assert.equal(from.get('pessoa'), '2');
});

test('a preparação retorna à mesma exigência e preserva a origem sem aceitar destinos livres', () => {
  for (const { id } of documentTabs) {
    const link = new URL(preparationLink(44, id, 'v2'), 'https://example.test');
    assert.equal(link.pathname, '/editais/44/preparacao');
    assert.equal(documentsOrigin(link.searchParams), id);
    assert.equal(link.searchParams.get('proposta'), 'v2');
    const context = new URLSearchParams('edital=44&preparacao=1&exigencia=a%26b&origem=documentos&aba=' + id);
    assert.equal(preparationReturn(context), '/editais/44/preparacao?origem=documentos&aba=' + id + '&foco=a%26b');
  }
  assert.equal(preparationReturn(new URLSearchParams('edital=44&preparacao=1&origem=documentos&aba=externo')), '/editais/44/preparacao');
  assert.equal(preparationReturn(new URLSearchParams('edital=44&preparacao=1&exigencia=abc')), '/editais/44/preparacao?foco=abc');
  assert.equal(preparationReturn(new URLSearchParams('edital=44')), '');
  assert.equal(preparationReturn(new URLSearchParams('edital=-44&preparacao=1')), '');
});
