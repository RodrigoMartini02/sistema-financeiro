import assert from 'node:assert/strict';
import test from 'node:test';
import type { DocumentTypeInfo } from '../types';
import { activeDocumentTab, documentTabs, documentTabSearch, documentsOrigin, noticeDocumentsLink, typeCreationLink } from './documentTabs';

const type = (id: string, page: DocumentTypeInfo['page']): DocumentTypeInfo => ({
  id, name: id, page, owner: 'EMPRESA', validityRequired: false, defaultValidityDays: null, latestOnly: false,
  accountingYear: false, linksContract: false, issuerUrl: null, archived: false,
});
const TYPES = [type('DECL', 'declaracoes'), type('CND', 'habilitacao'), type('ORC', 'orcamento')];

test('Documentos abre em propostas e os tipos da conta levam à aba da página do tipo', () => {
  assert.deepEqual(documentTabs.map(t => t.id), ['proposta', 'habilitacao', 'declaracoes']);
  for (const query of ['', 'aba=inexistente', 'proposta=original', 'tipo=SUMIU', 'tipo=ORC']) {
    assert.equal(activeDocumentTab(new URLSearchParams(query), TYPES), 'proposta');
  }
  assert.equal(activeDocumentTab(new URLSearchParams('aba=habilitacao&tipo=DECL'), TYPES), 'declaracoes');
  assert.equal(activeDocumentTab(new URLSearchParams('tipo=CND'), TYPES), 'habilitacao');
  assert.equal(activeDocumentTab(new URLSearchParams('aba=declaracoes&tipo=CND')), 'declaracoes', 'catálogo carregando: vale a aba');
  assert.equal(activeDocumentTab(new URLSearchParams('pagina=habilitacao')), 'habilitacao');
});

test('mudar de aba conserva o edital sem reabrir formulário, anexo ou editor', () => {
  const from = new URLSearchParams('edital=44&aba=habilitacao&origem=documentos&pessoa=2&anexar=1&editar=id&novo=1&preparacao=1&proposta=r&tipo=X&pagina=proposta&exigencia=a&oficial=x&anonimo=1&arquivo=b');
  assert.equal(documentTabSearch(from, 'declaracoes').toString(), 'edital=44&aba=declaracoes');
  assert.equal(from.get('pessoa'), '2');
});

test('o edital abre em Documentos com o painel de exigências e a origem só aceita as abas', () => {
  assert.equal(noticeDocumentsLink(44), '/documentos?aba=habilitacao&edital=44');
  assert.equal(noticeDocumentsLink(44, 'declaracoes', 'a&b'), '/documentos?aba=declaracoes&edital=44&foco=a%26b');
  assert.equal(documentsOrigin(new URLSearchParams('origem=documentos&aba=declaracoes')), 'declaracoes');
  assert.equal(documentsOrigin(new URLSearchParams('origem=documentos&aba=externo')), undefined);
  assert.equal(typeCreationLink(44, 'CND & FGTS', 'habilitacao'),
    '/configuracoes/tipos-documento?nome=CND+%26+FGTS&pagina=habilitacao&edital=44');
});
