import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { tendersQueryKeys } from '../../services/queryKeys';
import type { DocumentPage, DocumentTypeInfo } from '../../types';
import { DocumentsToolbar } from './DocumentsToolbar';

// A barra única de Declarações e Habilitação: quais controles cada aba e cada pessoa recebem.

function documentType(id: string, name: string, page: DocumentPage, extra: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo {
  return { id, name, page, group: 'EMPRESA', system: false, archived: false, ...extra };
}

const TYPES: DocumentTypeInfo[] = [
  documentType('CARTAO_CNPJ', 'Cartão CNPJ', 'habilitacao'),
  documentType('CERTIDAO_MUNICIPAL', 'Certidão Municipal', 'habilitacao', { group: 'CERTIDOES' }),
  documentType('DOCUMENTO_PESSOAL', 'Documento Pessoal', 'habilitacao', { group: 'PESSOAIS' }),
  documentType('DECLARACAO_MEEPP', 'Declaração de ME/EPP', 'declaracoes'),
];

/** O usuário 3 é o dependente com ficha própria (pessoa 7); o 4 não tem ficha. */
const PEOPLE = [{ id: 7, name: 'Ana', userId: 3, roles: ['SOCIO'] }];

type ToolbarProps = React.ComponentProps<typeof DocumentsToolbar>;

function render(props: Partial<ToolbarProps> & Pick<ToolbarProps, 'group'>, account: {
  dependentUserId?: number; storageAvailable?: boolean; types?: DocumentTypeInfo[];
} = {}) {
  const client = new QueryClient();
  const { dependentUserId, storageAvailable = true, types = TYPES } = account;
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: types });
  client.setQueryData(tendersQueryKeys.vaultDocuments, { items: [], editorDocumentIds: [], storageAvailable });
  client.setQueryData(tendersQueryKeys.access, { role: dependentUserId ? 'DEPENDENTE' : 'TITULAR' });
  client.setQueryData(tendersQueryKeys.vaultPeople, { items: PEOPLE, limit: 50 });
  const globals = {
    React,
    localStorage: { getItem: (key: string) => key === 'tenders.user' && dependentUserId ? JSON.stringify({ id: dependentUserId }) : null },
  };
  const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, value });
  const ignore = () => {};
  try {
    return renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(DocumentsToolbar, {
      notices: [{ id: 44, number: '012/2026', agency: 'Prefeitura de Campinas', deadline: null }],
      onNotice: ignore, filters: {}, onFilter: ignore, onClearFilters: ignore, category: '', onCategory: ignore,
      hasEditorDocuments: false, onWrite: ignore, onAttach: ignore, ...props,
    })));
  } finally {
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    client.clear();
  }
}

test('cada aba tem uma busca só, com o edital ao lado', () => {
  for (const [group, label] of [['declaracoes', 'Buscar declaração'], ['habilitacao', 'Buscar documento']] as const) {
    const html = render({ group, noticeId: 44, filters: { q: 'certidão' } });
    assert.equal([...html.matchAll(/type="search"/g)].length, 1);
    assert.match(html, new RegExp(`<input[^>]*aria-label="${label}"[^>]*maxLength="150"[^>]*value="certidão"`));
    assert.match(html, /<select[^>]*aria-label="Edital"/);
    assert.match(html, /<option value="44" selected="">012\/2026 · Prefeitura de Campinas<\/option>/);
    assert.match(html, /title="012\/2026 · Prefeitura de Campinas"/, 'o nome cortado aparece inteiro na dica');
  }
});

test('com um edital escolhido, ele fica sozinho no topo e o resto acompanha os documentos', () => {
  for (const group of ['declaracoes', 'habilitacao'] as const) {
    const top = render({ group, noticeId: 44, show: 'notice', hasEditorDocuments: true });
    assert.match(top, /<select[^>]*aria-label="Edital"/);
    assert.doesNotMatch(top, /type="search"|<button|aria-label="Grupo"/);
    const below = render({ group, noticeId: 44, show: 'documents', hasEditorDocuments: true });
    assert.doesNotMatch(below, /aria-label="Edital"/);
    assert.match(below, /type="search"/);
    assert.match(below, />Filtros<\/button>/);
  }
});

test('edital fora da lista continua escolhido e órgão vazio não deixa sobra no nome', () => {
  assert.match(render({ group: 'declaracoes', noticeId: 90 }), /<option value="90" selected="">Edital 90<\/option>/);
  const unnamed = render({ group: 'declaracoes', notices: [{ id: 5, number: null, agency: null, deadline: null }] });
  assert.match(unnamed, /<option value="5">5<\/option>/);
});

test('o grupo é só da habilitação e lista os grupos do acervo', () => {
  assert.doesNotMatch(render({ group: 'declaracoes' }), /Todos os grupos/);
  const html = render({ group: 'habilitacao', category: 'Certidões e regularidade' });
  assert.match(html, /<select[^>]*aria-label="Grupo"/);
  assert.match(html, /<option value="">Todos os grupos<\/option><option value="Empresa">Empresa<\/option><option value="Certidões e regularidade" selected="">/);
});

test('Filtros só aparece com documentos do editor e conta os filtros, não a busca', () => {
  for (const group of ['declaracoes', 'habilitacao'] as const) {
    const filters = { q: 'texto', type: 'X', from: '2026-12-01' };
    assert.doesNotMatch(render({ group, filters }), /Filtros/);
    assert.match(render({ group, filters: { q: 'texto' }, hasEditorDocuments: true }), />Filtros<\/button>/);
    assert.match(render({ group, filters, hasEditorDocuments: true }), />Filtros \(2\)<\/button>/);
  }
});

test('em Declarações, quem anexa recebe o menu Adicionar; o dependente só redige', () => {
  const owner = render({ group: 'declaracoes' });
  assert.match(owner, /<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"/);
  assert.match(owner, />Adicionar</);
  assert.doesNotMatch(owner, /Redigir declaração/);
  for (const dependentUserId of [3, 4]) {
    const dependent = render({ group: 'declaracoes' }, { dependentUserId });
    assert.match(dependent, /Redigir declaração/);
    assert.doesNotMatch(dependent, /aria-haspopup="menu"/, 'a declaração é da empresa: nem a ficha própria libera anexar');
  }
});

test('em Habilitação, anexa o titular e o dependente com ficha própria (task F)', () => {
  assert.match(render({ group: 'habilitacao' }), /Adicionar documento/);
  assert.match(render({ group: 'habilitacao' }, { dependentUserId: 3 }), /Adicionar documento/);
  assert.doesNotMatch(render({ group: 'habilitacao' }, { dependentUserId: 4 }), /Adicionar documento/);
});

test('sem armazenamento, anexar fica indisponível e redigir continua', () => {
  const disabledButton = /<button[^>]*disabled=""[^>]*>/;
  assert.match(render({ group: 'habilitacao' }, { storageAvailable: false }), disabledButton);
  assert.doesNotMatch(render({ group: 'habilitacao' }), disabledButton);
  assert.doesNotMatch(render({ group: 'declaracoes' }, { storageAvailable: false }), disabledButton, 'o menu abre para redigir');
});
