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

type TabProps = React.ComponentProps<typeof DocumentationFilesTab>;

function render(declarations: boolean, items = [atestado, declaracao], section?: TabProps['section'],
  options?: Pick<TabProps, 'year' | 'person' | 'workspace'>, editorDocumentIds: number[] = []) {
  const client = new QueryClient();
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const { createElement } = React;
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: DOCUMENT_TYPES });
  client.setQueryData(tendersQueryKeys.vaultDocuments, { items, editorDocumentIds, storageAvailable: true });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(ConfirmProvider, { children: createElement(DocumentationFilesTab, { declarations, section, ...options }) })));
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

test('grade acompanha revisão interna e vencimento conforme os campos retornados pela API', () => {
  const certidao: VaultDocument = { ...atestado, type: 'CERTIDAO_MUNICIPAL', issuedOn: '2026-12-20',
    reviewOn: '2027-02-18', status: 'EXPIRING' };
  assert.match(render(false, [certidao]), /Revisar em 18\/02\/2027/);
  assert.match(render(false, [certidao]), /Revisar em breve/);
  const updated = render(false, [{ ...certidao, reviewOn: null, validUntil: '2027-01-07' }]);
  assert.match(updated, /07\/01\/2027/);
  assert.match(updated, />Vencendo</);
  assert.doesNotMatch(updated, /18\/02\/2027|Revisar em breve/);
});

test('conta sem arquivos já pode anexar os tipos do catálogo nas grades do acervo', () => {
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
  assert.match(declarations, /aria-label="Anexar Declaração de ME\/EPP"/);
  assert.match(declarations, /aria-label="Anexar Declaração unificada"/);
  assert.equal([...declarations.matchAll(/>Sem arquivo<\/span>/g)].length, 11);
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

test('somente arquivos existentes ganham uma ação na grade e a linha de tipo vazio continua acessível', () => {
  const html = render(false, [atestado], 'qualification');
  assert.match(html, /<tr[^>]*tabindex="0" aria-label="Anexar Cartão CNPJ"/);
  assert.doesNotMatch(html, /<button[^>]*aria-label="Anexar Cartão CNPJ"/);
  assert.match(html, /aria-label="Pré-visualizar atestado.pdf"/);
});

test('perfil usa a mesma grade de documentos e exibe somente anexos da pessoa', () => {
  const personal = { ...atestado, type: 'PROCURACAO', fileName: 'procuracao.pdf', personId: 7 };
  const html = render(false, [atestado, personal, { ...personal, id: 10, personId: 10, fileName: 'outra-pessoa.pdf' }],
    'personal', { person: { id: 7 } });
  assert.match(html, /<table aria-label="Documentos pessoais"/);
  assert.match(html, /Pré-visualizar procuracao.pdf/);
  assert.match(html, /aria-label="Anexar Documento Pessoal"/);
  assert.doesNotMatch(html, /Pré-visualizar outra-pessoa.pdf|Atestado de Capacidade Técnica|Todas as categorias|Adicionar documento/);
});

test('exercício novo tem todos os tipos contábeis em uma grade com a certidão independente do ano', () => {
  const legacy = { ...atestado, type: 'BALANCO_PATRIMONIAL', fileName: 'balanco-legado.pdf' };
  const html = render(false, [legacy], 'accounting', { year: 2026 });
  assert.equal([...html.matchAll(/<table /g)].length, 1);
  assert.match(html, /aria-label="Anexar Balanço Patrimonial"/);
  assert.match(html, /aria-label="Anexar Demonstração do Resultado do Exercício"/);
  assert.match(html, /aria-label="Anexar Certidão Negativa de Falência"/);
  assert.equal([...html.matchAll(/>Sem arquivo<\/span>/g)].length, 8);
  assert.doesNotMatch(html, /balanco-legado.pdf|Buscar documento|Todas as categorias|Adicionar documento/);
  assert.match(render(false, [legacy], 'accounting'), /Pré-visualizar balanco-legado.pdf/);
});
const workspace = { actions: { current: null }, onClose: () => {}, noticeId: 44 };

test('acervo omite só a emissão já no editor e respeita o edital inclusive com nomes iguais', () => {
  const items = [declaracao, { ...declaracao, id: 3, originNoticeId: 44 },
    { ...declaracao, id: 4, originNoticeId: 45 }, { ...declaracao, id: 5, originNoticeId: 44 }];
  const html = render(true, items, 'qualification', { workspace }, [3]);
  assert.match(html, /2 de 3 declarações anexadas/);
  assert.match(html, /Anexar declaração/);
  assert.match(render(true, items, 'qualification', { workspace: { ...workspace, noticeId: undefined } }, [3]),
    /3 de 3 declarações anexadas/);
  assert.match(render(true, items, 'qualification', { workspace }, [3, 5]), /1 de 2 declarações anexadas/);
});

test('habilitação reúne procurações da mesma pessoa e mantém anexo sem tipo conhecido para conferência', () => {
  const power = { ...atestado, type: 'PROCURACAO', personId: 7, fileName: 'p1.pdf' };
  const html = render(false, [power, { ...power, id: 2, fileName: 'p2.pdf' },
    { ...atestado, type: 'TIPO_ANTIGO', id: 3, fileName: 'legado.pdf' }, declaracao], 'qualification', { workspace });
  assert.match(html, /p1\.pdf/);
  assert.match(html, /p2\.pdf/);
  assert.match(html, /legado\.pdf · A classificar/);
  assert.match(html, /3 de 3 documentos anexados/);
  assert.doesNotMatch(html, /Declaração Conjunta/);
});

test('proposta anexa fica disponível sem repetir a emissão ou exibir a ficha do fornecedor', () => {
  const proposal = { ...atestado, type: 'PROPOSTA_COMERCIAL' };
  const html = render(false, [proposal, { ...proposal, id: 2 }, declaracao], 'supplier', { workspace }, [2]);
  assert.match(html, /1 de 1 documentos anexados/);
  assert.match(html, /Propostas anexadas/);
  assert.doesNotMatch(html, /Declaração Conjunta|Ficha Cadastral do Fornecedor/);
  const ficha = { ...atestado, type: 'FICHA_CADASTRAL_FORNECEDOR' };
  assert.equal(render(false, [ficha], 'supplier', { workspace }), '');
  assert.match(render(false, [ficha], 'supplier'), /Ficha Cadastral do Fornecedor/);
});
