import assert from 'node:assert/strict';
import test from 'node:test';
import { createExcerptFinder } from './noticeExcerpts';

const notice = [
  '1. DO OBJETO\n1.1 Contratação de empresa de limpeza.',
  '9. DA HABILITAÇÃO\n9.1.1 Habilitação jurídica:\na) contrato social em vigor, devidamente\nregistrado na Junta;\nb) documento de identidade do sócio;',
  '9.1.2 Regularidade fiscal:\na) prova de inscrição no CNPJ;\nb) prova de regularidade com o FGTS, em vigor na data da sessão.\n10. DO RECURSO',
  'ANEXO IV\nMODELO DE DECLARAÇÃO DE QUE NÃO EMPREGA MENOR\nA empresa declara, sob as penas da lei, que não emprega menor.',
];
const reference = ['5.1 A contratada deve apresentar prova de regularidade com o FGTS, em vigor na data da sessão.'];
const find = createExcerptFinder([{ id: 1, pages: notice }, { id: 2, pages: reference }]);
const evidence = (excerpt: string, clause: string | null, page = 1, source = 1) => find({ source, page, clause, excerpt });

test('acha o trecho sem ligar para acento, quebra de linha e pontuação, e corrige a página da IA', () => {
  assert.deepEqual(evidence('Contrato Social em vigor devidamente registrado', '9.1.1 a', 14), {
    source: 1, page: 2, clause: '9.1.1 a', verified: true, clauseVerified: true,
    excerpt: 'contrato social em vigor, devidamente registrado na Junta;',
  });
});

test('no trecho repetido, vale o que está junto do número do item; sem número, a fonte indicada', () => {
  const excerpt = 'prova de regularidade com o FGTS, em vigor na data da sessão';
  assert.deepEqual([evidence(excerpt, '9.1.2 b', 1, 2)].map(({ source, page, clauseVerified }) => ({ source, page, clauseVerified })),
    [{ source: 1, page: 3, clauseVerified: true }]);
  assert.equal(evidence(excerpt, null, 1, 2).source, 2);
  const wrong = evidence(excerpt, '9.1.1 b');
  assert.deepEqual([wrong.verified, wrong.clauseVerified], [true, false]);
});

test('número de anexo, trecho que passou do rodapé e trecho que não existe', () => {
  assert.equal(evidence('que não emprega menor.', 'Anexo IV', 4).clauseVerified, true);
  assert.equal(evidence('que não emprega menor.', 'Anexo V', 4).clauseVerified, false);
  const footer = evidence('documento de identidade do sócio; 9.1.2 Regularidade fiscal: RODAPÉ DA PREFEITURA', '9.1.1 b', 2);
  assert.deepEqual([footer.verified, footer.page], [true, 2]);
  const invented = evidence('apresentar licença ambiental de operação vigente', '9.9', 3);
  assert.deepEqual(invented, { source: 1, page: 3, clause: '9.9', verified: false, clauseVerified: false,
    excerpt: 'apresentar licença ambiental de operação vigente' });
  assert.equal(evidence('a) CNPJ', '9.1.2 a').verified, false);
});
