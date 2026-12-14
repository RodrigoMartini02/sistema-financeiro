import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConfirmProvider } from '@ui/context/ConfirmContext';
import { DOCUMENT_TYPES } from '../../../api/src/domains';
import { tendersQueryKeys } from '../services/queryKeys';
import type { VaultDocument } from '../types';
import { DocumentationFilesTab } from './DocumentationFilesTab';

const atestado: VaultDocument = {
  id: 1, type: 'ATESTADO_CAPACIDADE', personId: null, description: null, issuedOn: null, validUntil: null,
  fileName: 'atestado.pdf', fileType: 'application/pdf', fileSize: 15, status: 'VALID', daysToExpire: null,
  current: true, createdAt: '2026-12-14T10:00:00-03:00', updatedAt: '2026-12-14T10:00:00-03:00',
};
const declaracao: VaultDocument = {
  ...atestado, id: 2, type: 'DECLARACAO_CONJUNTA', fileName: 'declaracao.pdf', validUntil: '2026-12-28',
};

function render(declarations: boolean, items = [atestado, declaracao], isTitular = true) {
  const client = new QueryClient();
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const { createElement } = React;
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: DOCUMENT_TYPES });
  client.setQueryData(tendersQueryKeys.vaultDocuments, { items, storageAvailable: true });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(ConfirmProvider, { children: createElement(DocumentationFilesTab, { declarations, isTitular }) })));
  } finally {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    client.clear();
  }
}

test('habilitação mantém categoria e prazo e retira os filtros por situação e o avanço para declarações', () => {
  const html = render(false);
  assert.match(html, /Todas as categorias/);
  assert.match(html, /Documentos societários/);
  assert.match(html, /Adicionar documento/);
  assert.match(html, /Atestado de capacidade técnica/);
  assert.match(html, /aria-label="Anexar Balanço Patrimonial"/);
  assert.match(html, /Sem validade/);
  assert.doesNotMatch(html, /Filtrar por situação|Continuar para declarações|Declaração Conjunta/);
  assert.doesNotMatch(html, /aria-label="Anexar Atestado de capacidade técnica"/);
});

test('declarações mostram situação e prazo na grade, sem filtros por situação', () => {
  const html = render(true);
  assert.match(html, /Declaração Conjunta/);
  assert.match(html, /28\/12\/2026/);
  assert.match(html, />Pendente<\/span>/);
  assert.match(html, /Registro de assinatura/);
  assert.doesNotMatch(html, /Filtrar por situação|Atestado de capacidade técnica/);
});

test('conta sem arquivos já pode anexar os tipos do catálogo pela grade de cada aba', () => {
  const documents = render(false, [], false);
  assert.match(documents, /aria-label="Anexar Cartão do CNPJ"/);
  assert.match(documents, /aria-label="Anexar Atestado de capacidade técnica"/);
  assert.match(documents, /Sem arquivo/);
  assert.doesNotMatch(documents, /CPF do Sócio|Declaração Conjunta|CPF do Procurador/);

  const declarations = render(true, []);
  assert.match(declarations, /aria-label="Anexar Declaração Conjunta"/);
  assert.match(declarations, /aria-label="Anexar Declaração de Não Emprego de Menores"/);
  assert.equal([...declarations.matchAll(/>Sem arquivo<\/span>/g)].length, 7);
});

test('a área de rolagem da grade fica abaixo da busca e mantém o cabeçalho das colunas', () => {
  for (const [declarations, label] of [[false, 'documentos de habilitação'], [true, 'declarações']] as const) {
    const html = render(declarations);
    const region = html.indexOf(`role="region" aria-label="Rolagem de ${label}"`);
    const search = html.indexOf('type="search"');
    assert.ok(search >= 0 && region > search);
    assert.match(html.slice(region), /^role="region"[^>]*tabindex="0"[^>]*overflow-auto/);
    assert.match(html.slice(region), /<thead class="[^"]*sticky top-0/);
  }
});
