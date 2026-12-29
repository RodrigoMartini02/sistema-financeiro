import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { tendersQueryKeys } from '../../services/queryKeys';
import type { DocumentTypeInfo } from '../../types';
import type { RequirementRow } from './requirementRows';
import { RequirementsTable } from './RequirementsTable';
import { analyzed, requirementFile, requirementRow } from './requirementTestSupport';

const documentType = (id: string, name: string, extra: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo =>
  ({ id, name, page: 'habilitacao', group: 'EMPRESA', system: true, archived: false, ...extra });

const TYPES = [
  documentType('CERTIDAO_FGTS', 'Certificado de regularidade do FGTS (CRF)', { group: 'CERTIDOES' }),
  documentType('CONTRATO_SOCIAL', 'Contrato social ou ato constitutivo'),
  documentType('DOCUMENTO_PESSOAL', 'Documento de identidade', { group: 'PESSOAIS' }),
  documentType('DECLARACAO_MENOR', 'Declaração de que não emprega menor', { page: 'declaracoes' }),
];
const FILES = [
  requirementFile({ id: 1, validUntil: '2027-01-18' }),
  requirementFile({ id: 2, type: 'CONTRATO_SOCIAL', fileName: 'contrato.pdf' }),
  requirementFile({ id: 3, type: 'DECLARACAO_MENOR', fileName: 'menor.pdf' }),
  requirementFile({ id: 4, type: 'DOCUMENTO_PESSOAL', fileName: 'cnh.pdf', personId: 7 }),
];

type TableProps = React.ComponentProps<typeof RequirementsTable>;

/** O usuário 3 é o dependente com ficha própria (pessoa 7); o 4 não tem ficha. */
function render(rows: RequirementRow[], { dependentUserId, ...props }: Partial<TableProps> & { dependentUserId?: number } = {}) {
  const client = new QueryClient();
  client.setQueryData(tendersQueryKeys.access, { role: dependentUserId ? 'DEPENDENTE' : 'TITULAR' });
  client.setQueryData(tendersQueryKeys.vaultPeople, { items: [{ id: 7, name: 'Ana Souza', userId: 3, roles: ['SOCIO'] }], limit: 50 });
  const globals = {
    React,
    localStorage: { getItem: (key: string) => key === 'tenders.user' && dependentUserId ? JSON.stringify({ id: dependentUserId }) : null },
  };
  const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, value });
  const ignore = () => {};
  const { createElement } = React;
  const table = createElement(RequirementsTable, {
    label: 'Exigências', rows, files: FILES, types: TYPES, people: [{ id: 7, name: 'Ana Souza' }] as unknown as TableProps['people'],
    sources: [{ id: 1, name: 'Edital.pdf', downloadId: 'abc', status: 'text' }], noticeId: 44, pending: [],
    handlers: {
      openEvidence: ignore, previewFile: ignore, chooseFiles: ignore, attach: ignore, sign: ignore, addType: ignore, edit: ignore, change: ignore,
    },
    ...props,
  });
  try {
    return renderToStaticMarkup(createElement(QueryClientProvider, { client },
      createElement(MemoryRouter, { children: table } as React.ComponentProps<typeof MemoryRouter>)));
  } finally {
    for (const [name, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    client.clear();
  }
}

const fgts = requirementRow({ ids: [1], versions: ['1:v1'], item: {
  id: 'fgts', label: 'Certidão do FGTS', type: 'CERTIDAO_FGTS', reference: '9.1.2 e', source: analyzed({}),
} });

test('a linha diz onde está no edital, o que ele pede, o que a empresa tem e o próximo passo', () => {
  const html = render([fgts]);
  assert.match(html, /<th[^>]*>Item<\/th><th[^>]*>O edital exige<\/th><th[^>]*>Situação<\/th><th[^>]*>Você tem<\/th><th[^>]*>Ação<\/th><th[^>]*>Conferido por você<\/th>/);
  assert.match(html, /id="requirement-fgts"/);
  assert.match(html, />9\.1\.2 e<\/span><button[^>]*title="Abrir Edital\.pdf"[^>]*>p\. 5<\/button>/);
  assert.match(html, />Certidão do FGTS</);
  assert.match(html, />Em ordem</);
  assert.match(html, /aria-label="Abrir fgts\.pdf"/);
  assert.match(html, /vale até 18\/01\/2027/);
  assert.match(html, /aria-label="Ver: Certidão do FGTS"/);
  assert.match(html, /<blockquote[^>]*>e\) prova de regularidade relativa ao FGTS<\/blockquote>/, 'o trecho fica a um clique');
});

test('cada próximo passo tem o seu botão', () => {
  const steps: [RequirementRow['action'], Partial<RequirementRow>, string][] = [
    ['replace', { ids: [1] }, 'Substituir'], ['attach', {}, 'Anexar'], ['choose', {}, 'Escolher'],
    ['sign', { ids: [1] }, 'Registrar assinatura'], ['add-type', {}, 'Adicionar à lista'],
  ];
  for (const [action, extra, text] of steps) {
    const html = render([requirementRow({ action, signal: 'missing', reviewable: false, ...extra, item: { label: 'Exigência', type: 'CERTIDAO_FGTS' } })]);
    assert.match(html, new RegExp(`<button[^>]*aria-label="${text}: Exigência"[^>]*>${text}</button>`), text);
  }
  const portal = render([requirementRow({ action: null, signal: 'check', reasons: ['Marque no portal da licitação'], item: { channel: 'portal' } })]);
  assert.match(portal, /Marque no portal da licitação/);
  assert.doesNotMatch(portal, /data-button-size="sm"/, 'a declaração de portal não pede arquivo');
});

test('a declaração que falta leva ao editor já preenchido, e a começada, ao rascunho', () => {
  const item = { id: 'menor', label: 'Declaração de menor', type: 'DECLARACAO_MENOR', officialModel: 'Anexo IV', source: analyzed({}) };
  const missing = render([requirementRow({ page: 'declaracoes', action: 'create', signal: 'missing', reasons: ['Não criada para este edital'], item })]);
  assert.match(missing, /<a[^>]*aria-label="Criar documento: Declaração de menor"[^>]*href="\/documentos\?[^"]*exigencia=menor[^"]*oficial=Anexo\+IV&amp;arquivo=abc"/);
  assert.match(missing, /Modelo: Anexo IV/);
  const started = render([requirementRow({ page: 'declaracoes', action: 'continue', signal: 'check', reasons: ['Rascunho no editor'],
    draft: { id: 'r1', title: 'Menor · rascunho', type: null, requirementId: 'menor' }, item })]);
  assert.match(started, /<a[^>]*href="\/documentos\?[^"]*editar=r1"[^>]*>Continuar<\/a>/);
  assert.match(started, /Menor · rascunho/);
});

test('o texto do arquivo é o do tipo dele: a declaração conjunta não vira certidão na linha sem tipo', () => {
  const html = render([requirementRow({ page: 'declaracoes', ids: [5], item: { label: 'Opção pelo Simples' } })], {
    files: [requirementFile({ id: 5, type: 'DECLARACAO_MENOR', fileName: 'conjunta.pdf', validUntil: '2027-02-27' })],
  });
  assert.match(html, /emitida em 20\/12\/2026/);
  assert.doesNotMatch(html, /vale até/);
});

test('só se marca como conferido o que não falta nada, e o clique já aparece enquanto o servidor responde', () => {
  const checkbox = /<input type="checkbox"[^>]*aria-label="Conferido por você: Certidão do FGTS"[^>]*>/;
  assert.doesNotMatch(render([{ ...fgts, signal: 'missing', reviewable: false }]), checkbox);
  assert.doesNotMatch(checkbox.exec(render([fgts]))?.[0] ?? '', /checked/);
  const sent = checkbox.exec(render([fgts], { pending: [{ action: 'review', id: 'fgts', versions: ['1:v1'] }] }))?.[0] ?? '';
  assert.match(sent, /aria-busy="true"/);
  assert.match(sent, /checked=""/);
  assert.doesNotMatch(sent, /disabled/, 'desativada, a caixa perderia o foco do teclado');
  const reviewed = { ...fgts, reviewed: { name: 'Ana Souza', at: '2026-12-28T15:00:00.000Z' } };
  assert.match(render([reviewed]), /Ana, 28\/12/);
  assert.doesNotMatch(render([reviewed], { pending: [{ action: 'reopen', id: 'fgts' }] }), /Ana, 28\/12/);
});

test('muitos arquivos: a linha mostra três e leva à escolha dos outros', () => {
  const files = [1, 2, 3, 4, 5].map((id) => requirementFile({ id, type: 'CONTRATO_SOCIAL', fileName: `atestado-${id}.pdf` }));
  const html = render([requirementRow({ ids: [1, 2, 3, 4, 5], item: { type: 'CONTRATO_SOCIAL' } })], { files });
  assert.equal([...html.matchAll(/aria-label="Abrir atestado-/g)].length, 3);
  assert.match(html, />e mais 2</);
});

test('o documento de uma pessoa diz de quem é', () => {
  assert.match(render([requirementRow({ ids: [4], item: { type: 'DOCUMENTO_PESSOAL' } })]), /Ana Souza · emitido em 20\/12\/2026/);
});

test('o dependente vê a lista inteira, mas só anexa e troca os documentos da própria ficha', () => {
  const missing = (type: string) => requirementRow({ action: 'attach', signal: 'missing', reviewable: false, item: { label: type, type } });
  for (const dependentUserId of [3, 4]) {
    assert.doesNotMatch(render([missing('CERTIDAO_FGTS')], { dependentUserId }), /aria-label="Anexar:/);
    assert.doesNotMatch(render([{ ...fgts, action: 'replace' }], { dependentUserId }), /aria-label="Substituir:/);
  }
  assert.match(render([missing('DOCUMENTO_PESSOAL')], { dependentUserId: 3 }), /aria-label="Anexar: DOCUMENTO_PESSOAL"/);
  assert.doesNotMatch(render([missing('DOCUMENTO_PESSOAL')], { dependentUserId: 4 }), /aria-label="Anexar:/);
  assert.match(render([fgts], { dependentUserId: 4 }), /aria-label="Ver: Certidão do FGTS"/, 'ver é de todos');
});

test('a exigência incluída à mão não aponta página, e a do endereço fica destacada', () => {
  const manual = render([requirementRow({ item: { id: 'manual', label: 'Visita feita', manual: true } })], { highlighted: 'manual' });
  assert.match(manual, /Incluída por você/);
  assert.doesNotMatch(manual, />p\. /);
  assert.match(manual, /<tr id="requirement-manual"[^>]*bg-brand-50/);
  assert.doesNotMatch(render([fgts]), /bg-brand-50/);
});
