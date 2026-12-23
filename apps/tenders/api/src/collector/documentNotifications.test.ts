import assert from 'node:assert/strict';
import test from 'node:test';
import { documentNoticeContent } from './documentNotifications';

// Texto e destino do aviso de vencimento de documento: o título leva o nome do tipo da conta, o dono quando é de pessoa e a
// data; o destino é a aba da página do tipo. A geração e os destinatários, com o banco, estão em documentNotifications.db.test.ts.

const base = { personId: null, description: null, personName: null, page: 'habilitacao' } as const;

test('documento da empresa: o nome do tipo e a data; descrição (se houver) na mensagem; destino na aba do tipo', () => {
  assert.deepEqual(
    documentNoticeContent({ ...base, typeName: 'Certificado de Regularidade do FGTS', validUntil: '2026-12-01' }),
    { title: 'Certificado de Regularidade do FGTS vence em 01/12/2026', message: null, link: '/documentos?aba=habilitacao' },
  );
  assert.deepEqual(
    documentNoticeContent({ ...base, typeName: 'Atestado de Capacidade Técnica', description: 'Prefeitura de Imperatriz', validUntil: '2027-03-09' }),
    { title: 'Atestado de Capacidade Técnica vence em 09/03/2027', message: 'Prefeitura de Imperatriz', link: '/documentos?aba=habilitacao' },
  );
});

test('tipo sem nome conhecido usa "Documento" e vai para Habilitação', () => {
  assert.deepEqual(
    documentNoticeContent({ ...base, typeName: null, page: null, validUntil: '2026-12-31' }),
    { title: 'Documento vence em 31/12/2026', message: null, link: '/documentos?aba=habilitacao' },
  );
});

test('aviso de revisão identifica o prazo como interno', () => {
  const notice = documentNoticeContent({ ...base, typeName: 'Certificado de Regularidade do FGTS', validUntil: '2026-12-01', review: true });
  assert.equal(notice.title, 'Revisar Certificado de Regularidade do FGTS até 01/12/2026');
  assert.equal(notice.link, '/documentos?aba=habilitacao');
});

test('documento de pessoa: o nome da pessoa no título e o destino na habilitação', () => {
  assert.deepEqual(
    documentNoticeContent({ ...base, typeName: 'Procuração', personId: 12, description: 'Pregão 4/2026', validUntil: '2026-11-30', personName: 'Ana Souza' }),
    { title: 'Procuração de Ana Souza vence em 30/11/2026', message: 'Pregão 4/2026', link: '/documentos?aba=habilitacao' },
  );
});

test('avisos apontam para a aba da página do tipo', () => {
  for (const [page, tab] of [['declaracoes', 'declaracoes'], ['proposta', 'proposta'], ['habilitacao', 'habilitacao'],
    ['orcamento', 'habilitacao']] as const) {
    assert.equal(documentNoticeContent({ ...base, typeName: 'X', page, validUntil: '2026-12-01' }).link, '/documentos?aba=' + tab);
  }
});
