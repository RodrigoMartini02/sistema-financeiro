import assert from 'node:assert/strict';
import test from 'node:test';
import type { TendersPermissions } from './navigation';
import {
  peopleSettingsTarget,
  groupSettingsItems,
  readSettingsRequest,
  resolveSettingsItem,
  settingsRouteTarget,
  visibleSettingsItems,
  withSettingsParam,
} from './settings';

const titular: TendersPermissions = { manageTeam: true, viewCompany: true, manageCompany: true, manageBilling: true, manageVaultPeople: true, viewCollectionRuns: false, manageEnabledAccounts: false };
const platformAdmin: TendersPermissions = { manageTeam: false, manageCompany: false, manageBilling: false, manageVaultPeople: false, viewCollectionRuns: true, manageEnabledAccounts: true };
const colaborador: TendersPermissions = { manageTeam: false, viewCompany: true, manageCompany: true, manageBilling: false, manageVaultPeople: true, viewCollectionRuns: false, manageEnabledAccounts: false };

test('integrações aparecem para quem pode administrar as chaves da empresa', () => {
  const items = visibleSettingsItems({ ...titular, manageProposalAi: true });
  assert.ok(items.some(({ id }) => id === 'integracoes-ia'));
  assert.equal(resolveSettingsItem('integracoes-ia', items), 'integracoes-ia');
  assert.ok(!visibleSettingsItems(colaborador).some(({ id }) => id === 'integracoes-ia'));
});

test('seções: o grupo Admin é exclusivo do superadmin, e todos têm preferências de notificações', () => {
  assert.deepEqual(visibleSettingsItems(titular).map((item) => item.id), ['perfil', 'usuarios', 'assinatura', 'notificacoes']);
  assert.deepEqual(visibleSettingsItems(platformAdmin).map((item) => item.id), ['notificacoes', 'contas', 'coleta']);
  assert.deepEqual(visibleSettingsItems(colaborador).map(({ id }) => id), ['perfil', 'usuarios', 'notificacoes']);
});

test('com API anterior, a seção Dados da empresa segue a permissão de gestão', () => {
  const { viewCompany: _titularView, ...titularAntigo } = titular;
  const colaboradorAntigo = { ...platformAdmin, viewCollectionRuns: false, manageEnabledAccounts: false };
  assert.deepEqual(visibleSettingsItems(titularAntigo).map(({ id }) => id), ['perfil', 'usuarios', 'assinatura', 'notificacoes']);
  assert.deepEqual(visibleSettingsItems(colaboradorAntigo).map(({ id }) => id), ['notificacoes']);
});

test('Coleta e Contas habilitadas usam permissões independentes', () => {
  assert.deepEqual(
    visibleSettingsItems({ ...colaborador, viewCollectionRuns: true }).map(({ id }) => id),
    ['perfil', 'usuarios', 'notificacoes', 'coleta'],
  );
  assert.deepEqual(
    visibleSettingsItems({ ...colaborador, manageEnabledAccounts: true }).map(({ id }) => id),
    ['perfil', 'usuarios', 'notificacoes', 'contas'],
  );
});

test('menu do modal: seções agrupadas na ordem dos grupos; grupo sem seção visível some', () => {
  assert.deepEqual(
    groupSettingsItems(visibleSettingsItems(titular)).map((entry) => [entry.group, entry.items.map((item) => item.label)]),
    [['Empresa', ['Dados da empresa', 'Dependentes']], ['Conta', ['Assinatura', 'Notificações']]],
  );
  assert.deepEqual(groupSettingsItems(visibleSettingsItems(platformAdmin)).map((entry) => entry.group), ['Conta', 'Admin']);
  assert.deepEqual(groupSettingsItems([]), []);
});

test('URL: o modal abre só com um código conhecido em ?config=', () => {
  assert.equal(readSettingsRequest('?config=perfil'), 'perfil');
  assert.equal(readSettingsRequest('?config=pessoas'), 'usuarios');
  assert.equal(readSettingsRequest('?config=dependentes'), 'usuarios');
  assert.equal(readSettingsRequest('?config=usuarios'), 'usuarios');
  assert.equal(readSettingsRequest('?q=obra&config=assinatura&x=1'), 'assinatura');
  assert.equal(readSettingsRequest('?config=coleta'), 'coleta');
  assert.equal(readSettingsRequest(''), null);
  assert.equal(readSettingsRequest('?config='), null);
  assert.equal(readSettingsRequest('?config=outra-coisa'), null);
  assert.equal(readSettingsRequest('?edital=7'), null);
});

test('seção que abre: a pedida se a pessoa a vê; senão a primeira visível; sem nenhuma, não abre', () => {
  const visible = visibleSettingsItems(titular);
  assert.equal(resolveSettingsItem('assinatura', visible), 'assinatura');
  assert.equal(resolveSettingsItem('perfil', visible), 'perfil');
  assert.equal(resolveSettingsItem(null, visible), 'perfil', 'sem pedido, abre no Perfil');
  const adminVisible = visibleSettingsItems(platformAdmin);
  assert.equal(resolveSettingsItem('usuarios', adminVisible), 'notificacoes', 'o admin pediu uma seção fora de sua conta');
  assert.equal(resolveSettingsItem('perfil', adminVisible), 'notificacoes');
  assert.equal(resolveSettingsItem('usuarios', visibleSettingsItems(colaborador)), 'usuarios');
});

test('URL: põe e tira o parâmetro do modal sem perder os outros filtros da página', () => {
  assert.equal(withSettingsParam('', 'usuarios'), '?config=usuarios');
  assert.equal(withSettingsParam('', 'perfil'), '?config=perfil');
  assert.equal(withSettingsParam('?q=obra&uf=SP', 'assinatura'), '?q=obra&uf=SP&config=assinatura');
  assert.equal(withSettingsParam('?q=obra&config=usuarios', 'coleta'), '?q=obra&config=coleta', 'trocar de seção troca o valor');
  assert.equal(withSettingsParam('?q=obra&config=usuarios', null), '?q=obra');
  assert.equal(withSettingsParam('?config=usuarios', null), '');
  assert.equal(withSettingsParam('', null), '');
});

test('retorno da cobrança (/configuracoes): início com o modal na Assinatura; sem ela, na primeira seção; sem acesso, só o início', () => {
  assert.deepEqual(settingsRouteTarget(titular), { pathname: '/', search: '?config=assinatura' });
  assert.deepEqual(settingsRouteTarget(platformAdmin), { pathname: '/', search: '?config=notificacoes' });
  assert.deepEqual(settingsRouteTarget(colaborador), { pathname: '/', search: '?config=perfil' });
});

test('link antigo de Pessoas abre a seção autorizada em Configurações', () => {
  assert.equal(peopleSettingsTarget(titular), '/?config=usuarios');
  assert.equal(peopleSettingsTarget(colaborador), '/?config=usuarios');
  assert.equal(peopleSettingsTarget(platformAdmin), '/documentacao?aba=habilitacao');
});
