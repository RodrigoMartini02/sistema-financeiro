import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { customerInput } from './customerInput';
import { resolveDocumentFields } from './documentFields';
import type { StudioWriting } from './documentInput';

const contact = { id: randomUUID(), name: 'Ana', role: 'Diretora', department: 'Compras', email: '', phone: '' };
const profile = {
  tradeName: '',
  entityType: 'Prefeitura',
  street: '',
  number: '',
  complement: '',
  district: '',
  city: 'Exemplo',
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
});
