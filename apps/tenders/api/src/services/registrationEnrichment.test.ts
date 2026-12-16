import assert from 'node:assert/strict';
import test from 'node:test';
import { createBrasilApiCompanySource, normalizeCompanyLookup } from './companyLookup';
import { registrationColumns } from './registration';
import { expiryReference } from '../collector/documentNotifications';

const company = { document: '11222333000181', legalName: 'Nome corrigido', displayName: 'Loja', tradeName: 'Loja', openingDate: null };
const payload = { cnpj: company.document, razao_social: 'Empresa exemplo', data_inicio_atividade: '2020-06-02',
  codigo_porte: 3, codigo_natureza_juridica: 2062, cep: '01001-000', uf: 'SP', municipio: 'São Paulo',
  numero: '3', email: 'empresa@exemplo.com', cnae_fiscal: 6204000, capital_social: '1000.00', opcao_pelo_simples: false,
  opcao_pelo_mei: false, qsa: [{ nome_socio: 'Sócia Teste', codigo_qualificacao_socio: 22, cnpj_cpf_do_socio: '***123456**' }] };

test('formulário, cadastro e abertura da empresa usam a mesma resposta sem expor sócios no cadastro', async () => {
  let calls = 0;
  const source = createBrasilApiCompanySource({ fetchImpl: async () => { calls++; return Response.json(payload); } });
  const profile = await source.lookup(company.document);
  assert.ok(!('qsa' in profile));
  const saved = await registrationColumns(company, new Date(0), source);
  assert.equal(saved.legalName, company.legalName);
  assert.equal(saved.openingDate, payload.data_inicio_atividade);
  assert.ok('streetNumber' in saved && saved.streetNumber === '3' && saved.mainCnaeCode === '6204000'
    && saved.contactEmail === payload.email && saved.size === 'EPP' && saved.legalType === 'LTDA');
  assert.deepEqual(await source.lookupRegistry?.(company.document), {
    capital: 1000, simples: false, mei: false, partners: [{ name: 'Sócia Teste', role: 'SOCIO', cpfMiddle: '123456' }],
  });
  assert.equal(calls, 1);
  await assert.rejects(source.lookup('00000000000000'));
});

test('falha de consulta não bloqueia o cadastro e contatos fictícios são ignorados', async () => {
  const saved = await registrationColumns(company, new Date(), { lookup: async () => { throw Error(); } });
  assert.equal(saved.name, 'Loja');
  assert.ok(!('lookedUpAt' in saved));
  const result = normalizeCompanyLookup({ ...payload, email: 'xxx@exemplo.com', ddd_telefone_1: '11999999999' });
  assert.equal(result.phone, null);
  assert.equal(result.email, null);
});

test('chaves de lembrete são estáveis dentro de cada intervalo de aviso', () => {
  const key = (days: number) => expiryReference('2026-12-31', days);
  for (const [a, b] of [[30, 16], [15, 8], [7, 2], [1, 0]] as const) assert.equal(key(a), key(b));
  assert.notEqual(key(16), key(15));
  assert.notEqual(key(2), key(1));
});
