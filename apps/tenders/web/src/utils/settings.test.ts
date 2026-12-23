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
    'empresa', 'dependentes', 'tipos-documento', 'modelos-documentos', 'timbrados', 'regras-de-precificacao',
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
    pathname: '/documentos',
    search: 'edital=49&proposta=a&aba=proposta',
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

test('documentos mantém as três abas, o acervo e os parâmetros do edital sem redirecionamento circular', () => {
  for (const tab of ['proposta', 'habilitacao', 'declaracoes']) {
    assert.equal(legacyTarget('/documentos', '?aba=' + tab, member), null);
    assert.deepEqual(legacyTarget('/documentacao', '?aba=' + tab, member), { pathname: '/documentos', search: 'aba=' + tab });
  }
  for (const path of ['/configuracoes/documentos-empresa', '/?config=documentos-empresa', '/documentacao?aba=cofre']) {
    const [route, query = ''] = path.split('?');
    assert.deepEqual(legacyTarget(route, query, member), { pathname: '/documentos', search: 'aba=habilitacao' });
  }
  assert.equal(legacyTarget('/configuracoes/documentos-empresa', '?area=declaracoes', member)?.search,
    'area=declaracoes&aba=declaracoes');
  assert.deepEqual(legacyTarget('/sancoes', '', member), { pathname: '/documentos', search: 'aba=habilitacao' });
  assert.deepEqual(legacyTarget('/documentacao', '?aba=sancoes', member), { pathname: '/documentos', search: 'aba=habilitacao' });
  assert.equal(legacyTarget('/documentos', '?aba=declaracoes&novo=1&edital=2&exigencia=abc', member), null);
});
