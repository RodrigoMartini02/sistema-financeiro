import assert from 'node:assert/strict';
import test from 'node:test';
import { applyContractor, initialCustomer, sameCity, cloneCustomer, changeCnpj } from './customerForm';

test('antes de escolher um município não há sugestão de prefeitura nem vínculo fiscal', () => {
  const start = initialCustomer();
  assert.equal(start.cnpj, null);
  assert.equal(start.parentId, null);
  assert.equal(start.profile.entityType, 'Outra');
  assert.deepEqual(start.profile.contacts, []);
});

test('duas secretarias do mesmo contratante mantêm identidade e endereço próprios', () => {
  const company = {
    legalName: 'Município de Chapecó',
    street: 'Rua da Prefeitura',
    city: 'Chapecó',
    state: 'SC',
  };
  const names = ['Obras', 'Cultura'];
  const customers = names.map((name) => {
    const start = initialCustomer();
    Object.assign(start.profile, { displayName: name, street: 'Rua de ' + name, phone: '123' });
    return applyContractor(start, '00000000000191', company);
  });
  for (const [index, item] of customers.entries()) {
    assert.equal(item.profile.displayName, names[index]);
    assert.equal(item.profile.street, 'Rua de ' + names[index]);
    assert.equal(item.profile.phone, '123');
    assert.equal(item.profile.contractorAddress?.street, company.street);
    assert.equal(item.legalName, company.legalName);
    assert.equal(item.cnpj, '00000000000191');
  }
});

test('a ficha anterior mantém população, setores, contatos e vínculo com entidade principal', () => {
  const old = initialCustomer();
  const contact = { name: 'Ana', id: 'id', role: 'Diretora', department: 'Obras', phone: '', email: '' };
  const original = {
    ...old,
    legalName: 'Cliente antigo',
    id: 'ficha',
    city: 'Chapecó',
    state: 'SC',
    parentId: 'prefeitura',
    profile: {
      ...old.profile,
      displayName: undefined,
      population: 0,
      departments: ['Obras'],
      contacts: [contact],
      mainContactId: contact.id,
    },
  };
  const next = initialCustomer(original);
  assert.equal(next.profile.displayName, original.legalName);
  assert.equal(next.parentId, original.parentId);
  assert.deepEqual(next.profile.contacts, [contact]);
  assert.deepEqual(next.profile.departments, ['Obras']);
  assert.equal(next.profile.population, 0);
  assert.equal(next.profile.mainContactId, contact.id);
  assert.ok(!('id' in next) && !('city' in next) && !('state' in next));
});

test('conferência de município no CEP admite grafia sem acentos, mas exige a mesma UF', () => {
  assert.ok(sameCity({ city: 'Chapecó', state: 'SC' }, 'CHAPECO', 'SC'));
  assert.ok(!sameCity({ city: 'Bom Jesus', state: 'SC' }, 'Bom Jesus', 'RS'));
});

test('clonar mantém dados comuns, mas cria outra ficha sem histórico, contato ou vínculo', () => {
  const source = {
    ...initialCustomer(),
    id: 'contratante',
    parentId: 'antiga',
    revision: 8,
    archived: true,
    cnpj: '00000000000191',
    legalName: 'Município de Chapecó',
  };
  Object.assign(source.profile, {
    municipalityCode: '4204202',
    city: 'Chapecó',
    state: 'SC',
    displayName: 'Unidade A',
    street: 'Rua A',
    departments: ['Compras'],
    contacts: [{ id: 'pessoa', name: 'Joana' }],
    mainContactId: 'pessoa',
    phone: '11',
    email: 'a@example.invalid',
    population: 12000, revenueCents: 8790, fleetSize: 0, employees: 500,
  });
  const copy = cloneCustomer(source);
  assert.equal('id' in copy, false);
  assert.equal(copy.parentId, null);
  assert.equal(copy.archived, false);
  assert.equal(copy.revision, 0);
  assert.equal(copy.cnpj, source.cnpj);
  assert.equal(copy.legalName, source.legalName);
  assert.equal(copy.profile.municipalityCode, '4204202');
  assert.equal(copy.profile.population, 12000);
  assert.equal(copy.profile.revenueCents, undefined);
  assert.equal(copy.profile.fleetSize, undefined);
  assert.equal(copy.profile.employees, undefined);
  assert.equal(copy.profile.displayName, '');
  assert.equal(copy.profile.mainContactId, undefined);
  assert.deepEqual(copy.profile.contacts, []);
  assert.deepEqual(copy.profile.departments, []);
  assert.equal(copy.profile.email, '');
  assert.equal(copy.profile.phone, '');
  assert.equal(copy.profile.street, 'Rua A');
  copy.profile.street = 'Rua B';
  assert.equal(source.profile.street, 'Rua A');
});

test('o CNPJ preenche a ficha e corrigir o número preserva alterações manuais', () => {
  const result = {
    city: 'Chapecó',
    state: 'SC',
    legalName: 'Município de Chapecó',
    tradeName: 'Prefeitura Municipal',
    street: 'Rua Fiscal',
    phone: '123',
    email: 'a@example.invalid',
  };
  const filled = applyContractor(initialCustomer(), '00000000000191', result);
  assert.equal(filled.profile.city, 'Chapecó');
  assert.equal(filled.profile.state, 'SC');
  assert.equal(filled.profile.street, 'Rua Fiscal');
  assert.equal(filled.profile.displayName, 'Prefeitura Municipal');
  const changed = { ...filled, profile: { ...filled.profile, street: 'Av. Independente' } };
  const reset = changeCnpj(changed, '', { before: initialCustomer(), after: filled });
  assert.equal(reset.profile.street, 'Av. Independente');
  assert.equal(reset.profile.city, '');
  assert.equal(reset.profile.displayName, '');
  assert.equal(reset.legalName, '');
  assert.equal(reset.profile.contractorAddress, undefined);
});
test('os dados do CNPJ só completam campos vazios da própria entidade', () => {
  const start = initialCustomer();
  Object.assign(start.profile, { city: 'São Brás', state: 'AL', phone: '123', fleetSize: 0, revenueCents: 200, employees: 30 });
  const company = {
    city: 'Sao Bras',
    state: 'AL',
    legalName: 'MUNICIPIO DE SAO BRAS',
    tradeName: 'Prefeitura',
    phone: '456',
    email: 'registro@example.invalid',
    street: 'Rua Fiscal',
  };
  const hall = applyContractor(start, '00000000000191', company);
  assert.equal(hall.profile.tradeName, company.tradeName);
  assert.equal(hall.profile.phone, '123');
  assert.equal(hall.profile.fleetSize, 0);
  assert.equal(hall.profile.revenueCents, 200);
  assert.equal(hall.profile.employees, 30);
  assert.equal(hall.profile.email, company.email);
  assert.equal(hall.profile.street, company.street);
  assert.equal(hall.profile.contractorAddress?.street, company.street);
  const office = applyContractor(
    { ...start, profile: { ...start.profile, displayName: 'Secretaria de Obras', entityType: 'Secretaria' } },
    '00000000000191',
    company,
  );
  assert.equal(office.profile.email, '');
  assert.equal(office.profile.tradeName, '');
  const other = applyContractor(start, '00000000000191', {
    ...company,
    state: 'SC',
  });
  assert.equal(other.profile.email, '');
});

test('corrigir o CNPJ não apaga dados coincidentes já preenchidos manualmente', () => {
  const before = initialCustomer();
  Object.assign(before.profile, { displayName: 'Cliente', phone: '123', city: 'Chapecó', state: 'SC' });
  const after = applyContractor(before, '00000000000191', {
    legalName: 'Cliente',
    phone: '123',
    city: 'Chapecó',
    state: 'SC',
    street: 'Rua A',
  });
  const next = changeCnpj(after, '123', { before, after });
  assert.equal(next.profile.displayName, 'Cliente');
  assert.equal(next.profile.phone, '123');
  assert.equal(next.profile.city, 'Chapecó');
  assert.equal(next.profile.street, '');
});
