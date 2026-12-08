import assert from 'node:assert/strict';
import test from 'node:test';
import { NETWORK_ERROR_MESSAGE, tenderReadRetry, tendersErrorFrom, TendersApiError } from '../services/tendersApiError';
import { expiredInfoFrom, resolveGateState } from './gateState';
import { loggedUserName } from './loggedUser';
import { NOT_FOUND_TITLE, menuRoutes, quickSearchPath, routeForPath } from './navigation';

test('entrada no módulo: cada situação de sessão e de /access', () => {
  assert.equal(resolveGateState({ hasToken: false, accessStatus: 'pending', errorStatus: null }), 'login');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'pending', errorStatus: null }), 'loading');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'success', errorStatus: null }), 'ready');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 401 }), 'login');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 404 }), 'error');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 403 }), 'memberWithoutAccess');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 402 }), 'expired');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 500 }), 'error');
  assert.equal(resolveGateState({ hasToken: true, accessStatus: 'error', errorStatus: 0 }), 'error');
});

test('assinatura vencida (402): papel e conta vêm em data; resposta incompleta vira null', () => {
  const account = { id: 7, name: 'Empresa', type: 'empresa' };
  assert.deepEqual(expiredInfoFrom({ role: 'TITULAR', account }), { role: 'TITULAR', account });
  assert.deepEqual(expiredInfoFrom({ role: 'COLABORADOR', account, extra: 1 }), { role: 'COLABORADOR', account });
  assert.equal(expiredInfoFrom(undefined), null);
  assert.equal(expiredInfoFrom({ role: 'ADMIN', account }), null);
  assert.equal(expiredInfoFrom({ role: 'TITULAR', account: { id: '7', name: 'Pessoal', type: 'pessoal' } }), null);
  assert.equal(expiredInfoFrom({ role: 'TITULAR', account: { id: 7, name: 'Pessoal', type: 'pessoal' } }), null);
  assert.equal(expiredInfoFrom({ role: 'TITULAR', account: { id: 0, name: 'Empresa', type: 'empresa' } }), null);
  assert.equal(expiredInfoFrom({ role: 'TITULAR' }), null);
});

test('menu: as páginas do módulo; Configurações abre em modal e não é item de menu', () => {
  const titular = { manageTeam: true, manageCompany: true, manageBilling: true, manageVaultPeople: true, viewCollectionRuns: true, manageEnabledAccounts: false };
  const colaborador = { manageTeam: false, manageCompany: false, manageBilling: false, manageVaultPeople: false, viewCollectionRuns: false, manageEnabledAccounts: false };
  const pages = ['dashboard', 'buscar', 'contratos', 'concorrentes', 'acompanhamento', 'documentacao'];
  assert.deepEqual(menuRoutes(titular).map((route) => route.key), pages);
  assert.deepEqual(menuRoutes(colaborador).map((route) => route.key), pages, 'os itens têm a mesma ordem para o colaborador');
  assert.equal(routeForPath('/acompanhamento')?.title, 'Meus editais');
  assert.equal(menuRoutes(titular).some((route) => route.key === 'configuracoes'), false);
  assert.equal(routeForPath('/configuracoes')?.title, 'Configurações', 'a rota fica para o retorno da cobrança do Mercado Pago');
  assert.equal(menuRoutes(colaborador).some((route) => route.key === 'edital'), false, 'o edital abre pela lista');
  assert.equal(menuRoutes(colaborador).some((route) => route.key === 'contrato'), false, 'o contrato abre pela lista');
});

test('menu: Contas habilitadas abre em Configurações e não ocupa um item', () => {
  const titularAdmin = { manageTeam: true, manageCompany: true, manageBilling: true, manageVaultPeople: true, viewCollectionRuns: true, manageEnabledAccounts: true };
  const titular = { manageTeam: true, manageCompany: true, manageBilling: true, manageVaultPeople: true, viewCollectionRuns: true, manageEnabledAccounts: false };
  assert.equal(menuRoutes(titularAdmin).some((route) => route.key === 'contas'), false);
  assert.equal(menuRoutes(titular).some((route) => route.key === 'contas'), false);
  assert.equal(routeForPath('/admin/contas')?.title, 'Contas habilitadas');
});

test('título da barra pela rota; rota desconhecida não tem título de menu', () => {
  assert.equal(routeForPath('/')?.title, 'Início');
  assert.equal(routeForPath('/buscar')?.title, 'Editais');
  assert.equal(routeForPath('/buscar/')?.title, 'Editais');
  assert.equal(routeForPath('/editais/123')?.title, 'Edital');
  assert.equal(routeForPath('/contratos')?.title, 'Contratos');
  assert.equal(routeForPath('/contratos/45')?.title, 'Contrato');
  assert.equal(routeForPath('/concorrentes')?.title, 'Concorrentes');
  assert.equal(routeForPath('/favoritos')?.title, 'Favoritos');
  assert.equal(routeForPath('/documentacao')?.title, 'Documentação');
  assert.equal(routeForPath('/nao-existe'), null);
  assert.equal(NOT_FOUND_TITLE, 'Página não encontrada');
});

test('busca rápida leva para Editais com o texto; vazio não navega', () => {
  assert.equal(quickSearchPath('  software de gestão  '), '/buscar?q=software%20de%20gest%C3%A3o');
  assert.equal(quickSearchPath('   '), null);
});

test('a leitura lenta repete falhas transitórias e preserva erros de entrada e permissões', () => {
  assert.equal(tenderReadRetry.retry(0, new TendersApiError('Rede', 0)), true);
  assert.equal(tenderReadRetry.retry(3, new TendersApiError('Atualizando', 503)), true);
  assert.equal(tenderReadRetry.retry(5, new TendersApiError('Atualizando', 503)), false);
  assert.equal(tenderReadRetry.retry(0, new TendersApiError('Acesso restrito', 403)), false);
  assert.deepEqual([0, 1, 2, 3, 4].map(tenderReadRetry.retryDelay), [2000, 4000, 8000, 16000, 30000]);
});

test('busca rápida: um CNPJ válido (com ou sem pontuação) leva à página dele; CNPJ com dígito errado segue como texto', () => {
  assert.equal(quickSearchPath('22.493.902/0001-40'), '/cnpj/22493902000140');
  assert.equal(quickSearchPath('  22493902000140 '), '/cnpj/22493902000140');
  assert.equal(quickSearchPath('10337488000192'), '/buscar?q=10337488000192', 'dígito verificador errado: busca de texto');
  assert.equal(quickSearchPath('22493902000140 limpeza'), '/buscar?q=22493902000140%20limpeza');
});

test('página do CNPJ: título da barra e fora do menu', () => {
  const titular = { manageTeam: true, manageCompany: true, manageBilling: true, manageVaultPeople: true, viewCollectionRuns: true, manageEnabledAccounts: false };
  assert.equal(routeForPath('/cnpj/22493902000140')?.title, 'CNPJ');
  assert.equal(menuRoutes(titular).some((route) => route.key === 'cnpj'), false, 'a página abre pelas buscas e pelos nomes, não pelo menu');
});

test('nome de quem está logado, gravado pelo login; ausente ou ilegível vira "Usuário"', () => {
  assert.equal(loggedUserName({ nome: 'Rodrigo', sobrenome: 'Martini' }), 'Rodrigo Martini');
  assert.equal(loggedUserName({ nome: 'Ana' }), 'Ana');
  assert.equal(loggedUserName(null), 'Usuário');
  assert.equal(loggedUserName('{quebrado'), 'Usuário');
  assert.equal(loggedUserName({ nome: 42, sobrenome: null }), 'Usuário');
});

test('erro da API: mensagem da resposta ou a genérica, com o status', () => {
  const fromApi = tendersErrorFrom(403, { success: false, message: 'Seu acesso ainda não foi liberado.' });
  assert.equal(fromApi.status, 403);
  assert.equal(fromApi.message, 'Seu acesso ainda não foi liberado.');
  const withoutMessage = tendersErrorFrom(502, 'html de erro');
  assert.equal(withoutMessage.status, 502);
  assert.equal(withoutMessage.message, NETWORK_ERROR_MESSAGE);
  assert.deepEqual(withoutMessage.fieldErrors, []);
});

test('erro da API: validação de formato (400) traz os campos e a mensagem do primeiro', () => {
  const error = tendersErrorFrom(400, {
    success: false,
    message: 'Validation error',
    errors: [
      { field: 'name', message: 'Nome obrigatório, com até 120 caracteres' },
      { field: 'states[0]', message: 'UF inválida' },
      { campo: 'ignorado' },
    ],
  });
  assert.equal(error.status, 400);
  assert.equal(error.message, 'Nome obrigatório, com até 120 caracteres');
  assert.deepEqual(error.fieldErrors, [
    { field: 'name', message: 'Nome obrigatório, com até 120 caracteres' },
    { field: 'states[0]', message: 'UF inválida' },
  ]);
  const rule = tendersErrorFrom(400, { success: false, message: 'Informe ao menos um critério além do nome.' });
  assert.equal(rule.message, 'Informe ao menos um critério além do nome.');
});
