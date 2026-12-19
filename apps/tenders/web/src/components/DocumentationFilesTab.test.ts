import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConfirmProvider } from '@ui/context/ConfirmContext';
import { tendersQueryKeys } from '../services/queryKeys';
import type { DocumentPage, DocumentTypeInfo, VaultDocument } from '../types';
import { DocumentationFilesTab } from './DocumentationFilesTab';

/** Um catálogo de conta qualquer: as grades seguem os atributos de cada tipo, não os códigos. */
function documentType(id: string, name: string, page: DocumentPage, extra: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo {
  return { id, name, page, owner: 'EMPRESA', validityRequired: false, defaultValidityDays: null, latestOnly: true,
    accountingYear: false, linksContract: false, issuerUrl: null, archived: false, ...extra };
}

const TYPES: DocumentTypeInfo[] = [
  documentType('CARTAO_CNPJ', 'Cartão CNPJ', 'habilitacao'),
  documentType('CERTIDAO_CGU', 'Certidão Negativa Correcional da CGU', 'habilitacao', { validityRequired: true }),
  documentType('CERTIDAO_MUNICIPAL', 'Certidão Municipal', 'habilitacao', { validityRequired: true, defaultValidityDays: 30 }),
  documentType('CONTRATO_SOCIAL', 'Contrato Social', 'habilitacao'),
  documentType('ATESTADO_CAPACIDADE', 'Atestado de Capacidade Técnica', 'habilitacao', { linksContract: true, latestOnly: false }),
  documentType('BALANCO_PATRIMONIAL', 'Balanço Patrimonial', 'habilitacao', { accountingYear: true }),
  documentType('DRE', 'Demonstração do Resultado do Exercício', 'habilitacao', { accountingYear: true }),
  documentType('PROCURACAO', 'Procuração', 'habilitacao', { owner: 'PESSOA', latestOnly: false }),
  documentType('DOCUMENTO_PESSOAL', 'Documento Pessoal', 'habilitacao', { owner: 'PESSOA' }),
  documentType('DECLARACAO_CONJUNTA', 'Declaração Conjunta', 'declaracoes'),
  documentType('DECLARACAO_MEEPP', 'Declaração de ME/EPP', 'declaracoes'),
  documentType('PROPOSTA_COMERCIAL', 'Proposta comercial', 'proposta', { latestOnly: false }),
  documentType('ORCAMENTO', 'Orçamento', 'orcamento', { latestOnly: false }),
  documentType('CERTIDAO_ANTIGA', 'Certidão antiga', 'habilitacao', { archived: true }),
];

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
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: TYPES });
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

test('habilitação lista os tipos da página agrupados pelos atributos, sem declarações, proposta ou orçamento', () => {
  const html = render(false);
  assert.match(html, /Todos os grupos/);
  assert.match(html, />Com validade</);
  assert.match(html, />Sem validade</);
  assert.match(html, />Contábeis</);
  assert.match(html, /Adicionar documento/);
  assert.match(html, /aria-label="Anexar Certidão Negativa Correcional da CGU"/);
  assert.match(html, /Atestado de Capacidade Técnica · atestado\.pdf/);
  assert.doesNotMatch(html, /Filtrar por situação|Continuar para declarações|Declaração Conjunta|Proposta comercial|Orçamento/);
  assert.doesNotMatch(html, /Certidão antiga|Anexar Procuração|Anexar Documento Pessoal|Ficha Cadastral/);
  const contracts = render(false, [atestado], 'contracts');
  assert.match(contracts, /Atestado de Capacidade Técnica/);
  assert.match(contracts, /Sem validade/);
  assert.doesNotMatch(contracts, /aria-label="Anexar Atestado de Capacidade Técnica"|Cartão CNPJ/);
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

test('conta sem arquivos já pode anexar os tipos ativos de cada grade', () => {
  const documents = render(false, []);
  assert.match(documents, /aria-label="Anexar Cartão CNPJ"/);
  assert.match(documents, /aria-label="Anexar Contrato Social"/);
  assert.match(documents, /Sem arquivo/);
  assert.doesNotMatch(documents, /Declaração Conjunta|Procuração|Documento Pessoal|Orçamento|Certidão antiga/);

  const declarations = render(true, []);
  assert.match(declarations, /aria-label="Anexar Declaração Conjunta"/);
  assert.match(declarations, /aria-label="Anexar Declaração de ME\/EPP"/);
  assert.equal([...declarations.matchAll(/>Sem arquivo<\/span>/g)].length, 2);

  // A proposta só lista anexos: sem arquivo, a grade some.
  assert.equal(render(false, [], 'proposal'), '');
});

test('arquivo de tipo arquivado continua na grade com o nome do tipo, sem linha vazia para o tipo', () => {
  const antigo = { ...atestado, id: 9, type: 'CERTIDAO_ANTIGA', fileName: 'antiga.pdf' };
  const html = render(false, [antigo]);
  assert.match(html, /aria-label="Certidão antiga"/);
  assert.doesNotMatch(html, /Anexar Certidão antiga/);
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
  // Procurações convivem: a ficha oferece o próximo arquivo do mesmo tipo.
  assert.match(html, /aria-label="Anexar Outro arquivo · Procuração"/);
  assert.doesNotMatch(html, /Pré-visualizar outra-pessoa.pdf|Atestado de Capacidade Técnica|Cartão CNPJ|Todos os grupos|Adicionar documento/);
});

test('exercício novo tem os tipos contábeis da conta em uma grade', () => {
  const legacy = { ...atestado, type: 'BALANCO_PATRIMONIAL', fileName: 'balanco-legado.pdf' };
  const html = render(false, [legacy], 'accounting', { year: 2026 });
  assert.equal([...html.matchAll(/<table /g)].length, 1);
  assert.match(html, /aria-label="Anexar Balanço Patrimonial"/);
  assert.match(html, /aria-label="Anexar Demonstração do Resultado do Exercício"/);
  assert.equal([...html.matchAll(/>Sem arquivo<\/span>/g)].length, 2);
  assert.doesNotMatch(html, /balanco-legado.pdf|Buscar documento|Todos os grupos|Adicionar documento|Cartão CNPJ/);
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

test('anexos da proposta ficam disponíveis sem repetir a emissão do editor', () => {
  const proposal = { ...atestado, type: 'PROPOSTA_COMERCIAL' };
  const html = render(false, [proposal, { ...proposal, id: 2 }, declaracao], 'proposal', { workspace }, [2]);
  assert.match(html, /1 de 1 documentos anexados/);
  assert.match(html, /Anexos da proposta/);
  assert.doesNotMatch(html, /Declaração Conjunta|Ficha Cadastral/);
  assert.match(render(false, [proposal], 'proposal'), /Proposta comercial/);
});
