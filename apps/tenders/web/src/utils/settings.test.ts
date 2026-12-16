import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyTarget, visibleSettingsItems } from './settings';

const member = {
  manageTeam: false,
  manageCompany: true,
  manageVaultPeople: true,
  manageBilling: false,
  viewCollectionRuns: false,
  manageEnabledAccounts: false,
};
test('menu separa administração, titularidade e configurações básicas', () => {
  assert.equal(visibleSettingsItems(member).length, 6);
  assert.equal(
    visibleSettingsItems({
      ...member,
      manageBilling: true,
      manageProposalAi: true,
      manageEnabledAccounts: true,
      viewCollectionRuns: true,
    }).length,
    10,
  );
  assert.deepEqual(visibleSettingsItems({ ...member, manageCompany: false, manageVaultPeople: false }), []);
});
test('rotas antigas preservam edital, identificação de proposta e parâmetros de cobrança', () => {
  assert.deepEqual(legacyTarget('/documentacao', '?edital=49&aba=proposta&proposta=a', member), {
    pathname: '/editais/49/preparacao',
    search: 'proposta=a&area=proposta',
  });
  assert.equal(legacyTarget('/', '?config=pessoas', member)?.pathname, '/configuracoes/dependentes');
  assert.deepEqual(legacyTarget('/configuracoes', '?status=ok', { ...member, manageBilling: true }), {
    pathname: '/configuracoes/assinatura',
    search: 'status=ok',
  });
  assert.equal(legacyTarget('/admin/contas', '', member)?.pathname, '/configuracoes/empresa');
  assert.equal(legacyTarget('/documentos', '?aba=modelos&edital=9', member)?.search, 'edital=9&novo=1');
  assert.equal(legacyTarget('/documentos', '?aba=modelos', member)?.pathname, '/configuracoes/modelos-documentos');
  assert.equal(legacyTarget('/configuracoes/empresa', '', member), null);
});
