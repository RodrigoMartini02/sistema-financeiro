import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOwnerProfileUpdate, fullName, initials, ownerFormValuesFrom, validateOwnerForm } from './teamMembers';

test('iniciais: duas letras de dois nomes, ou as duas primeiras de um só; vazio vira U', () => {
  assert.equal(initials('Maria Souza'), 'MS');
  assert.equal(initials('  ana   paula   lima '), 'AP');
  assert.equal(initials('Rodrigo'), 'RO');
  assert.equal(initials('   '), 'U');
});

test('nome completo junta nome e sobrenome sem espaço sobrando', () => {
  assert.equal(fullName({ name: 'Maria', lastName: 'Souza' }), 'Maria Souza');
  assert.equal(fullName({ name: 'Maria', lastName: null }), 'Maria');
  assert.equal(fullName({ name: 'Maria', lastName: '  ' }), 'Maria');
});

test('perfil do titular: formulário, validação e corpo (vazio limpa sobrenome e telefone)', () => {
  const values = ownerFormValuesFrom({ userId: 1, name: 'Rita', lastName: null, email: 'rita@exemplo.test', phone: null, photoUrl: null });
  assert.deepEqual(values, { name: 'Rita', lastName: '', phone: '' });
  assert.deepEqual(validateOwnerForm(values), {});
  assert.deepEqual(validateOwnerForm({ ...values, name: '  ' }), { name: 'Informe o nome' });
  assert.deepEqual(buildOwnerProfileUpdate({ name: ' Rita ', lastName: ' Lima ', phone: '' }), { name: 'Rita', lastName: 'Lima', phone: '' });
});
