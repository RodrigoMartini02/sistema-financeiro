import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanyLookupUnavailableError, normalizePartners } from './companyLookup';
import { testCpf } from './apiTestSupport';
import { planPartnerImport, readPartnerBatch } from './partnerImport';

const cnpj = '11222333000181';
const member = { name: 'João Silva', role: 'SOCIO_ADMINISTRADOR' as const, cpf: testCpf(2001) };
const existing = { id: 5, name: 'JOAO SILVA', cpf: member.cpf, roles: ['REPRESENTANTE' as const] };

test('QSA da própria empresa aceita só pessoas físicas com qualificação suportada e nunca devolve CPF completo', () => {
  const entry = { nome_socio: ' João  Silva ', identificador_de_socio: 2, cnpj_cpf_do_socio: member.cpf, codigo_qualificacao_socio: 49 };
  assert.deepEqual(normalizePartners({ cnpj, qsa: [
    entry, entry, null, { ...entry, identificador_de_socio: 1 }, { ...entry, codigo_qualificacao_socio: 5 },
    { nome_socio: 'Empresa', cnpj_cpf_do_socio: cnpj, qualificacao_socio: 'Sócio' },
    { nome_socio: 'Ana Lima', cnpj_cpf_do_socio: '***.123.456-**', qualificacao_socio: 'Sócio' },
    { nome_socio: 'Lisa Ramos', qualificacao_socio: 'Sócio-Administrador' },
  ] }, cnpj), [
    { name: 'João Silva', role: member.role, cpfMiddle: member.cpf.slice(3, 9) },
    { name: 'Ana Lima', role: 'SOCIO', cpfMiddle: '123456' },
    { name: 'Lisa Ramos', role: member.role, cpfMiddle: null },
  ]);
  assert.deepEqual(normalizePartners({ cnpj }, cnpj), []);
  assert.throws(() => normalizePartners({ cnpj: '00000000000000', qsa: [entry] }, cnpj), CompanyLookupUnavailableError);
});

test('lote fechado para outros papéis, vínculos, CPFs incompletos, inválidos ou repetidos', () => {
  for (const partners of [[], [member, member], [{ ...member, role: 'REPRESENTANTE' }],
    [{ ...member, cpf: '***123456**' }], [{ ...member, cpf: '11111111111' }], [{ ...member, name: '' }]]) {
    assert.throws(() => readPartnerBatch({ cnpj, partners }, 50));
  }
  assert.deepEqual(readPartnerBatch({ cnpj, accountId: 33, partners: [{ ...member, userId: 1, roles: ['EQUIPE'] }] }, 50),
    { cnpj, items: [member] });
});

test('reutiliza pessoa da conta, preserva sócio e detecta conflito ou falta de vagas antes de escrever', () => {
  const another = { ...member, name: 'Maria Alves', cpf: testCpf(3000) };
  assert.deepEqual(planPartnerImport([member, another], [existing], 2),
    { create: [another], link: [{ id: existing.id, role: member.role }], skipped: 0 });
  assert.deepEqual(planPartnerImport([member], [{ ...existing, roles: ['SOCIO'] }], 1),
    { create: [], link: [], skipped: 1 });
  assert.throws(() => planPartnerImport([member, another], [existing], 1), /limite/);
  assert.throws(() => planPartnerImport([member], [{ ...existing, name: 'Outro nome' }], 2), /outro nome/);
});

test('o contrato só preenche campos pessoais permitidos e não pode criar acesso', () => {
  const details = { rg: '12345', state: 'pr', zipCode: '01001-000', accountId: 91, userId: 5, roles: ['EQUIPE'] };
  const batch = readPartnerBatch({ cnpj, partners: [{ ...member, details }] }, 50);
  assert.deepEqual(batch.items[0]?.details, { rg: '12345', state: 'PR', zipCode: '01001000' });
  assert.throws(() => readPartnerBatch({ cnpj, partners: [{ ...member, details: { rgState: 'XX' } }] }, 50));
});
