import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { customerInput } from './customerInput';
import { resolveRecipient } from './commercialRecipient';
import { resolveDocumentFields } from './documentFields';
import type { StudioWriting } from './documentInput';

const contact = {
  id: randomUUID(),
  name: 'Ana',
  role: 'Diretora',
  department: 'Compras',
  email: '',
  phone: '',
};
const profile = {
  tradeName: '',
  entityType: 'Prefeitura',
  street: '',
  number: '',
  complement: '',
  district: '',
  municipalityCode: '4204202',
  city: 'Chapecó',
  state: 'sc',
  zipCode: '',
  email: '',
  phone: '',
  website: '',
  departments: ['Compras'],
  contacts: [contact],
};
const input = {
  cnpj: '22.493.902/0001-40',
  legalName: 'Município de Exemplo',
  parentId: null,
  archived: false,
  revision: 0,
  profile,
};
test('normaliza a ficha e rejeita conta injetada, CNPJ inválido e contatos ambíguos', () => {
  const parsed = customerInput.parse(input);
  assert.equal(parsed.cnpj, '22493902000140');
  assert.equal(parsed.profile.state, 'SC');
  for (const patch of [
    { accountId: 2 },
    { cnpj: '11111111111111' },
    { profile: { ...profile, contacts: [contact, contact] } },
    { profile: { ...profile, departments: [] } },
  ])
    assert.equal(customerInput.safeParse({ ...input, ...patch }).success, false);
});
test('população opcional distingue zero, aceita fichas antigas e recusa frações', () => {
  assert.equal(customerInput.parse(input).profile.population, undefined);
  const withPopulation = (population: number) => ({
    ...input,
    profile: { ...profile, population, populationYear: 2025, populationSource: 'Censo' },
  });
  for (const n of [0, 15000]) assert.equal(customerInput.parse(withPopulation(n)).profile.population, n);
  for (const n of [-1, 1.5]) assert.equal(customerInput.safeParse(withPopulation(n)).success, false);
});
test('o orçamento exige unidade, setor e contato da ficha escolhida', () => {
  const customer = { ...customerInput.parse(input), id: randomUUID() };
  const unit = {
    ...customer,
    id: randomUUID(),
    parentId: customer.id,
    profile: { ...profile, population: 0 },
  };
  const choice = { customerId: customer.id, unitId: unit.id, contactId: contact.id };
  const recipient = resolveRecipient(choice, customer, unit);
  assert.equal(recipient.department, 'Compras');
  assert.equal(recipient.population, 0);
  assert.throws(() => resolveRecipient(choice, customer, { ...unit, parentId: randomUUID() }));
  assert.throws(() => resolveRecipient({ ...choice, contactId: randomUUID() }, customer, unit));
  assert.throws(() => resolveRecipient({ ...choice, department: 'Saúde' }, customer, unit));
  const shared = { ...unit, profile: { ...unit.profile, departments: ['Compras', 'Saúde'], mainContactId: contact.id } };
  assert.throws(() => resolveRecipient({ ...choice, department: 'Saúde' }, customer, shared));
  const other = resolveRecipient({ customerId: customer.id, unitId: unit.id, department: 'Saúde' }, customer, shared);
  assert.equal(other.contact, undefined);
  assert.equal(other.department, 'Saúde');
  assert.throws(() => resolveRecipient(choice, { ...customer, archived: true }, unit));
});
test('separa destinatário, órgão, edital e empresa e ignora dados manuais obsoletos', () => {
  const customer = { ...customerInput.parse(input), id: randomUUID() };
  const model = {
    contactId: contact.id,
    values: { 'notice.agency': 'antigo', 'notice.number': 'antigo', 'customer.name': 'antigo' },
  } as unknown as StudioWriting;
  const resolve = (linked: boolean) =>
    resolveDocumentFields(
      '2026-12-17',
      { kind: 'settings', fields: [], defaultId: 'company' },
      {
        document: '123',
        legalName: 'Empresa',
        tradeName: null,
        openingDate: null,
        size: null,
        mainCnae: null,
        legalNature: null,
      },
      [],
      model,
      { agencyName: 'Órgão', purchaseNumber: '42' },
      undefined,
      undefined,
      linked ? customer : undefined,
    ).values;
  const values = resolve(true);
  assert.equal(values['company.name'], 'Empresa');
  assert.equal(values['customer.recipient'], 'Ao Município de Exemplo');
  assert.equal(values['customer.role'], 'Diretora');
  assert.equal(values['customer.department'], 'Compras');
  assert.equal(values['notice.agency'], customer.legalName);
  assert.equal(values['notice.number'], '42');
  assert.equal(resolve(false)['customer.name'], '');
  assert.equal(resolve(false)['notice.agency'], 'Órgão');
  const office = {
    ...customer.profile,
    displayName: 'Secretaria de Obras',
    street: 'Rua da Unidade',
    contractorAddress: { ...profile, street: 'Rua da Prefeitura' },
  };
  customer.profile = office;
  const fields = resolve(true);
  assert.equal(fields['customer.recipient'], 'À Secretaria de Obras');
  assert.equal(fields['customer.name'], 'Município de Exemplo');
  assert.equal(fields['customer.displayName'], office.displayName);
  assert.match(fields['customer.address']!, /Rua da Unidade/);
  assert.match(fields['customer.contractorAddress']!, /Rua da Prefeitura/);
  assert.equal(fields['customer.municipalityCode'], '4204202');
});

test('aceita prospecção sem CNPJ, exige município e identifica o contato principal', () => {
  const prospect = {
    ...input,
    legalName: '',
    cnpj: null,
    profile: { ...profile, displayName: 'Secretaria de Obras', mainContactId: contact.id },
  };
  const customer = { ...customerInput.parse(prospect), id: randomUUID() };
  const resolved = resolveRecipient({ customerId: customer.id }, customer);
  assert.equal(resolved.customerName, prospect.profile.displayName);
  assert.equal(resolved.contact?.name, contact.name);
  assert.equal(resolved.cnpj, null);
  for (const invalid of [
    { displayName: ' ' },
    { municipalityCode: undefined },
    { mainContactId: randomUUID() },
  ]) {
    assert.equal(
      customerInput.safeParse({ ...prospect, profile: { ...prospect.profile, ...invalid } }).success,
      false,
    );
  }
  assert.equal(
    customerInput.safeParse({ ...input, revision: 1, profile: { ...profile, municipalityCode: undefined } })
      .success,
    true,
  );
});

test('medidas opcionais respeitam zero, centavos inteiros e limpeza explícita', () => {
  for (const key of ['revenueCents', 'fleetSize', 'employees'] as const) {
    const data = (value: unknown) => ({ ...input, profile: { ...profile, [key]: value } });
    for (const value of [undefined, null, 0, 500])
      assert.equal(customerInput.parse(data(value)).profile[key], value);
    for (const value of ['', '1', 1.25, -1, Number.MAX_SAFE_INTEGER])
      assert.equal(customerInput.safeParse(data(value)).success, false);
  }
});
