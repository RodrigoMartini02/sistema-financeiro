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

function render(declarations: boolean, items = [atestado, declaracao], section?: React.ComponentProps<typeof DocumentationFilesTab>['section']) {
  const client = new QueryClient();
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const { createElement } = React;
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: DOCUMENT_TYPES });
  client.setQueryData(tendersQueryKeys.vaultDocuments, { items, storageAvailable: true });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(ConfirmProvider, { children: createElement(DocumentationFilesTab, { declarations, section }) })));
  } finally {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    client.clear();
  }
}

test('habilitação mantém categoria e prazo e retira os filtros por situação e o avanço para declarações', () => {
  const html = render(false);
  assert.match(html, /Todas as categorias/);
  assert.match(html, /Cadastros, licenças e certidões/);
  assert.match(html, /Adicionar documento/);
  assert.match(html, /aria-label="Anexar Certidão Negativa Correcional da CGU"/);
  assert.doesNotMatch(html, /Filtrar por situação|Continuar para declarações|Declaração Conjunta|Atestado de Capacidade Técnica|Balanço Patrimonial/);
  const contracts = render(false, [atestado], 'contracts');
  assert.match(contracts, /Atestado de Capacidade Técnica/);
  assert.match(contracts, /Sem validade/);
  assert.doesNotMatch(contracts, /aria-label="Anexar Atestado de Capacidade Técnica"/);
});

test('declarações mostram situação e prazo na grade, sem filtros por situação', () => {
  const html = render(true);
  assert.match(html, /Declaração Conjunta/);
  assert.match(html, /28\/12\/2026/);
  assert.match(html, />Pendente<\/span>/);
  assert.match(html, /Registro de assinatura/);
  assert.doesNotMatch(html, /Filtrar por situação|Atestado de Capacidade Técnica/);
});

test('conta sem arquivos já pode anexar os tipos do catálogo pela grade de cada aba', () => {
  const documents = render(false, []);
  assert.match(documents, /aria-label="Anexar Cartão CNPJ"/);
  assert.match(documents, /Sem arquivo/);
  assert.doesNotMatch(documents, /Declaração Conjunta|CPF do Procurador|CPF do Sócio/);
  const corporate = render(false, [], 'corporate');
  assert.match(corporate, /aria-label="Contrato Social e Alterações"/);
  assert.match(corporate, /CPF do Sócio/);
  assert.doesNotMatch(corporate, /Anexar Alteração Contratual|Anexar Contrato Social Consolidado/);
  assert.match(render(false, [], 'supplier'), /aria-label="Anexar Ficha Cadastral do Fornecedor"/);

  const declarations = render(true, []);
  assert.match(declarations, /aria-label="Anexar Declaração Conjunta"/);
  assert.match(declarations, /aria-label="Anexar Declaração de Não Emprego de Menores"/);
  assert.match(declarations, /Declaração de Inclusão dos Custos Trabalhistas na Proposta/);
  assert.equal([...declarations.matchAll(/>Sem arquivo<\/span>/g)].length, 9);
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
