import type { Customer } from './customerInput';
import { getCustomer } from './customers';
import type { TendersDb } from '../collector/database';
import { RequestInputError } from '../utils/requestInput';

export type RecipientChoice = {
  customerId: string;
  unitId?: string;
  contactId?: string;
  department?: string;
};

export function resolveRecipient(choice: RecipientChoice, customer: Customer, unit?: Customer) {
  const recipient = unit ?? customer;
  if (
    customer.archived ||
    recipient.archived ||
    choice.customerId !== customer.id ||
    choice.unitId !== unit?.id ||
    (unit && unit.parentId !== customer.id)
  )
    throw new RequestInputError('Confira o cliente e a unidade solicitante.');
  const contact = recipient.profile.contacts.find(
    (person) =>
      person.id === (choice.contactId || recipient.profile.mainContactId) &&
      (!choice.department || !person.department || choice.department === person.department),
  );
  if (
    (choice.contactId && !contact) ||
    (choice.department && !recipient.profile.departments.includes(choice.department))
  )
    throw new RequestInputError('Confira o setor e o contato da unidade solicitante.');
  return {
    customerId: customer.id,
    customerName: customer.profile.displayName || customer.legalName,
    cnpj: customer.cnpj,
    customerRevision: customer.revision,
    unitId: unit?.id,
    unitName: unit?.profile.displayName || unit?.legalName,
    unitRevision: unit?.revision,
    population: recipient.profile.population ?? customer.profile.population ?? null,
    department:
      choice.department ||
      contact?.department ||
      (recipient.profile.departments.length === 1 ? recipient.profile.departments[0]! : ''),
    contact,
  };
}

export async function readRecipient(db: TendersDb, account: number, choice: RecipientChoice) {
  const [customer, unit] = await Promise.all([
    getCustomer(db, account, choice.customerId),
    choice.unitId ? getCustomer(db, account, choice.unitId) : undefined,
  ]);
  return { customer, recipient: resolveRecipient(choice, customer, unit) };
}
