import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConfirmProvider } from '@ui/context/ConfirmContext';
import { tendersQueryKeys } from '../services/queryKeys';
import type { DocumentPage, DocumentTypeInfo, VaultDocument } from '../types';
import { addDaysToIsoDate, getBrasiliaTodayIso } from '../utils/dates';
import { qualificationCategories } from '../utils/vault';
import { DocumentationFilesTab } from './DocumentationFilesTab';

/** Um catálogo de conta qualquer: as grades seguem o grupo e a página de cada tipo. */
function documentType(id: string, name: string, page: DocumentPage, extra: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo {
  return { id, name, page, group: 'EMPRESA', system: false, archived: false, ...extra };
}

/** Datas relativas a hoje: a grade calcula a situação pelo vencimento e pelo dia atual. */
const inDays = (days: number) => addDaysToIsoDate(getBrasiliaTodayIso(), days);
const brDate = (iso: string) => iso.split('-').reverse().join('/');

const TYPES: DocumentTypeInfo[] = [
  documentType('CARTAO_CNPJ', 'Cartão CNPJ', 'habilitacao'),
  documentType('CERTIDAO_CGU', 'Certidão Negativa Correcional da CGU', 'habilitacao', { group: 'CERTIDOES' }),
  documentType('CERTIDAO_MUNICIPAL', 'Certidão Municipal', 'habilitacao', { group: 'CERTIDOES' }),
  documentType('CONTRATO_SOCIAL', 'Contrato Social', 'habilitacao'),
  documentType('ATESTADO_CAPACIDADE', 'Atestado de Capacidade Técnica', 'habilitacao'),
  documentType('BALANCO_PATRIMONIAL', 'Balanço Patrimonial', 'habilitacao', { group: 'CONTABEIS' }),
  documentType('DRE', 'Demonstração do Resultado do Exercício', 'habilitacao', { group: 'CONTABEIS' }),
  documentType('PROCURACAO', 'Procuração', 'habilitacao', { group: 'PESSOAIS' }),
  documentType('DOCUMENTO_PESSOAL', 'Documento Pessoal', 'habilitacao', { group: 'PESSOAIS' }),
  documentType('DECLARACAO_CONJUNTA', 'Declaração Conjunta', 'declaracoes'),
  documentType('DECLARACAO_MEEPP', 'Declaração de ME/EPP', 'declaracoes'),
  documentType('PROPOSTA_COMERCIAL', 'Proposta comercial', 'proposta'),
  documentType('ORCAMENTO', 'Orçamento', 'orcamento'),
  documentType('CERTIDAO_ANTIGA', 'Certidão antiga', 'habilitacao', { archived: true }),
  documentType('CERTIFICACAO', 'Certificação', 'habilitacao', { group: 'PESSOAIS', archived: true }),
];

const atestado: VaultDocument = {
  id: 1, type: 'ATESTADO_CAPACIDADE', personId: null, issuedOn: '2026-01-10', validUntil: inDays(190),
  fileName: 'atestado.pdf', fileType: 'application/pdf', fileSize: 15, status: 'VALID', daysToExpire: 190,
  current: true, createdAt: '2026-12-14T10:00:00-03:00', updatedAt: '2026-12-14T10:00:00-03:00',
};
const declaracao: VaultDocument = {
  ...atestado, id: 2, type: 'DECLARACAO_CONJUNTA', fileName: 'declaracao.pdf', validUntil: '2026-12-28',
};

const workspace = { actions: { current: null }, onClose: () => {}, noticeId: 44 };

type TabProps = React.ComponentProps<typeof DocumentationFilesTab>;

function render(declarations: boolean, items = [atestado, declaracao], section?: TabProps['section'],
  options?: Pick<TabProps, 'filters' | 'person' | 'workspace'>, editorDocumentIds: number[] = [], role: 'TITULAR' | 'DEPENDENTE' = 'TITULAR') {
  const client = new QueryClient();
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  Object.defineProperty(globalThis, 'React', { configurable: true, value: React });
  const { createElement } = React;
  client.setQueryData(tendersQueryKeys.domains, { documentTypes: TYPES });
  client.setQueryData(tendersQueryKeys.vaultDocuments, { items, editorDocumentIds, storageAvailable: true });
  client.setQueryData(tendersQueryKeys.access, { role });
  // A ficha 7 é de outra pessoa (sem login); o dependente do teste não tem ficha própria.
  client.setQueryData(tendersQueryKeys.vaultPeople, { items: [{ id: 7, name: 'Ana', userId: null, roles: ['SOCIO'] }], limit: 50 });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(ConfirmProvider, { children: createElement(DocumentationFilesTab, { declarations, section, ...options }) })));
  } finally {
    if (previousReact) Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    client.clear();
  }
}

test('habilitação lista os tipos da página pelo grupo, sem declarações, proposta ou orçamento', () => {
  const html = render(false);
  assert.match(html, />Empresa</);
  assert.match(html, />Certidões e regularidade</);
  assert.match(html, />Contábeis</);
  assert.doesNotMatch(html, /Com validade|Sem validade/);
  assert.match(html, /aria-label="Anexar Certidão Negativa Correcional da CGU"/);
  assert.match(html, />Atestado de Capacidade Técnica</);
  assert.doesNotMatch(html, /Atestado de Capacidade Técnica · atestado\.pdf/, 'o atestado é um documento comum (task F)');
  assert.doesNotMatch(html, /Filtrar por situação|Continuar para declarações|Declaração Conjunta|Proposta comercial|Orçamento/);
  assert.match(html, /aria-label="Anexar Procuração"/, 'os documentos de pessoa também têm linha');
  assert.match(html, /aria-label="Anexar Documento Pessoal"/);
  assert.doesNotMatch(html, />Pessoais</, 'eles aparecem no grupo Empresa');
  assert.doesNotMatch(html, /Certidão antiga|Certificação|Ficha Cadastral/);
  assert.match(html, />Válido<span class="hidden sm:inline"> · vence em 190 dias<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400 sm:hidden">vence em 190 dias</);
});

test('declarações mostram situação e prazo na grade, sem filtros por situação', () => {
  const html = render(true);
  assert.match(html, /Declaração Conjunta/);
  assert.match(html, /28\/12\/2026/);
  assert.match(html, />Pendente<\/span>/);
  assert.match(html, /Registro de assinatura/);
  assert.doesNotMatch(html, /Filtrar por situação|Atestado de Capacidade Técnica/);
});

test('situação e contador saem do vencimento e do dia de hoje, não do que a lista trouxe ao carregar', () => {
  // A API mandou "Válido, 40 dias" quando a lista carregou; a grade recalcula pelo dia atual.
  const certidao: VaultDocument = { ...atestado, type: 'CERTIDAO_MUNICIPAL', issuedOn: inDays(-20),
    validUntil: inDays(3), status: 'VALID', daysToExpire: 40 };
  const html = render(false, [certidao]);
  assert.ok(html.includes(brDate(inDays(3))), 'o vencimento aparece na grade');
  assert.match(html, />Vencendo<span class="hidden sm:inline"> · vence em 3 dias<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400 sm:hidden">vence em 3 dias</);
  assert.match(render(false, [{ ...certidao, validUntil: inDays(0) }]), />Vencendo<span class="hidden sm:inline"> · vence hoje<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400 sm:hidden">vence hoje</);
  assert.match(render(false, [{ ...certidao, validUntil: inDays(-2) }]), />Vencido<span class="hidden sm:inline"> · vencido há 2 dias<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400 sm:hidden">vencido há 2 dias</);
  assert.match(render(false, [{ ...certidao, validUntil: inDays(40), status: 'EXPIRED', daysToExpire: -1 }]), />Válido<span class="hidden sm:inline"> · vence em 40 dias<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400 sm:hidden">vence em 40 dias</);
  assert.doesNotMatch(html, /Revisar|Sem validade|Aguarda envio/);
});

test('documento sem vencimento fica válido, sem contador, e a linha mostra o nome do arquivo', () => {
  const html = render(false, [{ ...atestado, validUntil: null, daysToExpire: null }]);
  const row = /<tr[^>]*aria-label="Atestado de Capacidade Técnica"[\s\S]*?<\/tr>/.exec(html)?.[0] ?? '';
  assert.match(row, />Válido<\/span>/);
  assert.doesNotMatch(row, /vence|vencido/);
  assert.match(row, />atestado\.pdf<\/p>/);
  const found = render(false, [atestado], undefined, { filters: { search: 'atestado.pdf', category: '' } });
  assert.match(found, /1 de 1 documentos anexados/, 'a busca acha pelo nome do arquivo');
});

test('as linhas seguem a ordem dos grupos: Empresa, Certidões e regularidade e Contábeis', () => {
  const rows = [...render(false, []).matchAll(/aria-label="Anexar ([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(rows, [
    'Atestado de Capacidade Técnica', 'Cartão CNPJ', 'Contrato Social', 'Documento Pessoal', 'Procuração',
    'Certidão Municipal', 'Certidão Negativa Correcional da CGU', 'Balanço Patrimonial', 'Demonstração do Resultado do Exercício',
  ]);
});

test('habilitação mostra o exercício em coluna própria; as outras grades não têm a coluna', () => {
  const balanco: VaultDocument = { ...atestado, id: 5, type: 'BALANCO_PATRIMONIAL', fileName: 'balanco.pdf', accountingYear: 2025 };
  const html = render(false, [balanco, atestado]);
  assert.match(html, /<th[^>]*>Exercício<\/th>/);
  assert.match(html, /<th[^>]*class="[^"]*hidden sm:table-cell[^"]*">Exercício<\/th>/, 'no celular, o grupo e o exercício descem para baixo do nome');
  assert.match(html, /<p class="text-xs text-slate-500 sm:hidden">Contábeis · 2025<\/p>/);
  assert.match(html, /<td[^>]*>2025<\/td>/);
  assert.match(html, /<td[^>]*>—<\/td>/, 'documento sem exercício mostra um traço');
  assert.doesNotMatch(html, /<p class="text-xs text-slate-500">2025<\/p>/, 'o ano saiu da linha de baixo do título');
  assert.doesNotMatch(render(false, [atestado], 'proposal'), />Exercício</);
  assert.doesNotMatch(render(true), />Exercício</);
});

test('conta sem arquivos já pode anexar os tipos ativos de cada grade', () => {
  const documents = render(false, []);
  assert.match(documents, /aria-label="Anexar Cartão CNPJ"/);
  assert.match(documents, /aria-label="Anexar Contrato Social"/);
  assert.match(documents, />Não anexado<\/span>/);
  assert.doesNotMatch(documents, /Declaração Conjunta|Orçamento|Certidão antiga/);

  const declarations = render(true, []);
  assert.match(declarations, /aria-label="Anexar Declaração Conjunta"/);
  assert.match(declarations, /aria-label="Anexar Declaração de ME\/EPP"/);
  assert.equal([...declarations.matchAll(/>Não anexado<\/span>/g)].length, 2);

  // A proposta só lista anexos: sem arquivo, a grade some.
  assert.equal(render(false, [], 'proposal'), '');
});

test('arquivo de tipo arquivado continua na grade com o nome do tipo, sem linha vazia para o tipo', () => {
  const antigo = { ...atestado, id: 9, type: 'CERTIDAO_ANTIGA', fileName: 'antiga.pdf' };
  const html = render(false, [antigo]);
  assert.match(html, /aria-label="Certidão antiga"/);
  assert.doesNotMatch(html, /Anexar Certidão antiga/);
});

test('a área de rolagem da grade mantém o cabeçalho das colunas', () => {
  for (const [declarations, label] of [[false, 'documentos de habilitação'], [true, 'declarações']] as const) {
    const html = render(declarations);
    const region = html.indexOf(`role="region" aria-label="Rolagem de ${label}"`);
    assert.ok(region >= 0);
    assert.match(html.slice(region), /^role="region"[^>]*tabindex="0"[^>]*overflow-auto/);
    assert.match(html.slice(region), /<thead class="[^"]*sticky top-0/);
  }
});

test('habilitação e declarações só aplicam a busca e o grupo da barra da tela, sem desenhar controles', () => {
  const controls = /type="search"|<select|Todos os grupos|Adicionar documento|Anexar declaração/;
  assert.doesNotMatch(render(false), controls);
  assert.doesNotMatch(render(true), controls);

  const searched = render(true, undefined, undefined, { filters: { search: 'declaracao de me', category: '' } });
  assert.match(searched, /Declaração de ME\/EPP/, 'a busca ignora acentos e maiúsculas');
  assert.doesNotMatch(searched, /Declaração Conjunta/);

  const certificates = render(false, undefined, undefined, { filters: { search: '', category: 'Certidões e regularidade' } });
  assert.match(certificates, /Certidão Municipal/);
  assert.doesNotMatch(certificates, /Cartão CNPJ|Atestado de Capacidade Técnica/);
  assert.match(render(false, undefined, undefined, { filters: { search: 'municipal', category: 'Contábeis' } }),
    /Nenhum resultado para os filtros selecionados/, 'busca e grupo valem juntos');
});

test('os grupos do filtro são exatamente os das linhas da grade', () => {
  const items: VaultDocument[] = [atestado, declaracao,
    { ...atestado, id: 7, type: 'PROCURACAO', personId: 7 }, { ...atestado, id: 8, type: 'TIPO_ANTIGO' },
    { ...atestado, id: 9, type: 'CERTIDAO_ANTIGA' }, { ...atestado, id: 10, type: 'SUMIU', current: false }];
  const rowsOf = (category: string) =>
    [...render(false, items, 'qualification', { workspace, filters: { search: '', category } }).matchAll(/<tr[^>]* aria-label=/g)].length;
  const categories = qualificationCategories(items, TYPES);
  assert.deepEqual(categories, ['Empresa', 'Certidões e regularidade', 'Contábeis', 'A classificar']);
  assert.ok(categories.every((category) => rowsOf(category) > 0), 'nenhuma opção leva a uma lista vazia');
  assert.equal(categories.reduce((total, category) => total + rowsOf(category), 0), rowsOf(''), 'nenhuma linha fica sem grupo');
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
  // Um arquivo por tipo na ficha: sem a linha para o próximo do mesmo tipo.
  assert.doesNotMatch(html, /Outro arquivo/);
  assert.doesNotMatch(html, /Pré-visualizar outra-pessoa.pdf|Atestado de Capacidade Técnica|Cartão CNPJ|Todos os grupos|Adicionar documento/);
});

test('ficha: linha vazia só dos obrigatórios da pessoa, e a Procuração só para o Representante que não é sócio-administrador', () => {
  const emptyRows = (roles: string[]) => {
    const html = render(false, [], 'personal', { person: { id: 7, roles } });
    return ['Documento Pessoal', 'Procuração', 'Certificação'].filter((name) => html.includes('aria-label="Anexar ' + name + '"'));
  };
  assert.deepEqual(emptyRows(['SOCIO']), ['Documento Pessoal']);
  assert.deepEqual(emptyRows(['REPRESENTANTE']), ['Documento Pessoal', 'Procuração']);
  assert.deepEqual(emptyRows(['SOCIO_ADMINISTRADOR', 'REPRESENTANTE']), ['Documento Pessoal']);
});

test('ficha: arquivo de tipo arquivado e Procuração de quem deixou de ser Representante continuam listados', () => {
  const certificacao = { ...atestado, id: 21, type: 'CERTIFICACAO', fileName: 'certificado.pdf', personId: 7 };
  const procuracao = { ...atestado, id: 22, type: 'PROCURACAO', fileName: 'procuracao-antiga.pdf', personId: 7 };
  const html = render(false, [certificacao, procuracao], 'personal', { person: { id: 7, roles: ['SOCIO'] } });
  assert.match(html, /Pré-visualizar certificado.pdf/);
  assert.match(html, /Pré-visualizar procuracao-antiga.pdf/);
  assert.doesNotMatch(html, /aria-label="Anexar Certificação"|Outro arquivo/);
});

test('acervo omite só a emissão já no editor e respeita o edital inclusive com nomes iguais', () => {
  const items = [declaracao, { ...declaracao, id: 3, originNoticeId: 44 },
    { ...declaracao, id: 4, originNoticeId: 45 }, { ...declaracao, id: 5, originNoticeId: 44 }];
  const html = render(true, items, 'qualification', { workspace }, [3]);
  assert.match(html, /2 de 3 declarações anexadas/);
  assert.match(render(true, items, 'qualification', { workspace: { ...workspace, noticeId: undefined } }, [3]),
    /3 de 3 declarações anexadas/);
  assert.match(render(true, items, 'qualification', { workspace }, [3, 5]), /1 de 2 declarações anexadas/);
});

test('com o de/para do edital na tela, a grade mostra só o que não está nele, sem linhas vazias', () => {
  const contrato = { ...atestado, id: 6, type: 'CONTRATO_SOCIAL', fileName: 'contrato.pdf' };
  const html = render(false, [atestado, contrato], 'qualification', { workspace: { ...workspace, linkedIds: new Set([atestado.id]) } });
  assert.match(html, /contrato\.pdf/);
  assert.doesNotMatch(html, /atestado\.pdf|Não anexado|aria-label="Anexar /);
  assert.match(html, /1 de 1 documentos anexados/);
  assert.match(render(false, [atestado], 'qualification', { workspace: { ...workspace, linkedIds: new Set([atestado.id]) } }),
    /Nenhum anexo para exibir/);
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

test('os anexos da proposta mantêm a busca própria, acima da grade, com o texto guardado pela tela', () => {
  const proposal = { ...atestado, type: 'PROPOSTA_COMERCIAL' };
  const items = [{ ...proposal, fileName: 'final.pdf' }, { ...proposal, id: 2, fileName: 'rascunho.pdf' }];
  const html = render(false, items, 'proposal', { workspace });
  const search = html.indexOf('type="search"');
  assert.ok(search >= 0 && html.indexOf('role="region"') > search);
  const restored = render(false, items, 'proposal', { workspace: { ...workspace, search: 'final' } });
  assert.match(restored, /value="final"/);
  assert.match(restored, /1 de 2 documentos anexados/);
  assert.doesNotMatch(render(false, [proposal], 'proposal', { workspace }), /type="search"/, 'um anexo só dispensa a busca');
});

test('dependente vê os documentos da empresa e de outra pessoa, mas não anexa nem exclui (task F)', () => {
  const company = render(false, [atestado], 'qualification', undefined, [], 'DEPENDENTE');
  assert.match(company, />Atestado de Capacidade Técnica</);
  assert.doesNotMatch(company, /aria-label="Anexar /, 'linha vazia da empresa não abre o formulário');
  assert.match(company, /aria-label="Atestado de Capacidade Técnica"/, 'o documento abre para consulta');
  const declarations = render(true, [declaracao], undefined, undefined, [], 'DEPENDENTE');
  assert.doesNotMatch(declarations, /aria-label="Anexar /);
  const others = render(false, [{ ...atestado, id: 9, type: 'PROCURACAO', personId: 7 }], 'personal', { person: { id: 7 } }, [], 'DEPENDENTE');
  assert.match(others, />Procuração</);
  assert.doesNotMatch(others, /aria-label="Anexar /, 'ficha de outra pessoa: sem anexar');
  assert.match(render(false, [atestado], 'qualification'), /aria-label="Anexar Cartão CNPJ"/, 'o titular segue anexando');
});
