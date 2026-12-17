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
  assert.deepEqual(visibleSettingsItems(member).map(({ id }) => id), [
    'empresa', 'dependentes', 'documentos-empresa', 'modelos-documentos', 'timbrados', 'regras-de-precificacao',
  ]);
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
test('Oportunidades abre Editais pelos dois links antigos e mantém filtros da pesquisa', () => {
  const target = { pathname: '/buscar', search: 'sphere=M&uf=SC' };
  assert.deepEqual(legacyTarget('/configuracoes/oportunidades', '?sphere=M&uf=SC', member), target);
  assert.deepEqual(legacyTarget('/', '?config=oportunidades&sphere=M&uf=SC', member), target);
  assert.equal(legacyTarget('/buscar', '?uf=SC', member), null);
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
