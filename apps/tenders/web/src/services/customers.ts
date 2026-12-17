import type { Customer, CustomerInput } from '../../../api/src/services/customerInput';
import { tendersRequest } from './tendersApi';
export type { Customer, CustomerInput };
export type CustomerOption = Pick<Customer, 'id' | 'cnpj' | 'legalName'> & {
  displayName: string;
  entityType: string;
  city: string;
  state: string;
};
export function customerName(customer: Customer) {
  return customer.profile.displayName || customer.legalName;
}
export function customerLabel(customer: CustomerOption | Customer) {
  const profile = 'profile' in customer ? customer.profile : customer;
  return [profile.displayName || customer.legalName, [profile.city, profile.state].filter(Boolean).join('/')]
    .filter(Boolean)
    .join(' · ');
}
export function findCustomerMunicipalities(signal: AbortSignal) {
  return tendersRequest<string[]>('/customers/municipalities', { signal });
}
export type Bid = {
  id: number;
  agency: string | null;
  cnpj: string | null;
  number: string | null;
  city: string | null;
  state: string | null;
  mode: string | null;
  year: number | null;
};
type Association = { notice: Bid; customer: Customer | null; manual: boolean; ambiguous?: boolean };
type History = { bids: Bid[] };
export const customerKeys = (account: number) => ['customers', account] as const;
export function findCustomers(
  q: string,
  page = 0,
  archived = false,
  signal?: AbortSignal,
  parentId?: string,
  municipality?: string,
) {
  const params = new URLSearchParams({ v: '2', q, page: String(page), archived: String(archived) });
  if (municipality) params.set('municipality', municipality);
  if (parentId) params.set('parentId', parentId);
  return tendersRequest<CustomerOption[]>('/customers?' + params, { signal });
}
export function getCustomer(id: string, signal?: AbortSignal) {
  return tendersRequest<Customer>('/customers/' + encodeURIComponent(id) + '?v=2', { signal });
}
export type CompanyResult = { legalName: string | null } & Partial<
  Record<
    | 'street'
    | 'number'
    | 'complement'
    | 'district'
    | 'city'
    | 'state'
    | 'zipCode'
    | 'tradeName'
    | 'email'
    | 'phone',
    string | null
  >
>;
export function lookupCustomer(cnpj: string) {
  return tendersRequest<CompanyResult>('/customers/lookup/' + encodeURIComponent(cnpj));
}
export function getAssociation(notice: number, signal?: AbortSignal) {
  return tendersRequest<Association>('/customers/notices/' + notice, { signal });
}
export function associate(notice: number, customerId: string | null, confirmMismatch = false) {
  return tendersRequest<Association>('/customers/notices/' + notice, {
    method: 'PUT',
    body: JSON.stringify({ customerId, confirmMismatch }),
  });
}
export function historyFor(id: string, page: number, signal?: AbortSignal) {
  return tendersRequest<History>('/customers/' + encodeURIComponent(id) + '/history?v=2&page=' + page, {
    signal,
  });
}
export function saveCustomer(input: CustomerInput, id?: string) {
  return tendersRequest<Customer>('/customers' + (id ? '/' + encodeURIComponent(id) : ''), {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(input),
  });
}
export function bidLabel(b: Bid) {
  return [b.mode, b.number || b.id, b.year && !b.number?.includes(String(b.year)) ? '· ' + b.year : '']
    .filter(Boolean)
    .join(' ');
}
