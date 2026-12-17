import type { Customer, CustomerInput } from '../../../api/src/services/customerInput';
import { tendersRequest } from './tendersApi';
export type { Customer, CustomerInput };
export type CustomerOption = Pick<Customer, 'id' | 'cnpj' | 'legalName'> & { city: string; state: string };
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
type Association = { notice: Bid; customer: Customer | null; manual: boolean };
type History = { bids: Bid[]; documents: { id: string; title: string; issued: boolean }[] };
export const customerKeys = (account: number) => ['customers', account] as const;
export function findCustomers(q: string, page = 0, archived = false, signal?: AbortSignal, parentId?: string) {
  const params = new URLSearchParams({ q, page: String(page), archived: String(archived) });
  if (parentId) params.set('parentId', parentId);
  return tendersRequest<CustomerOption[]>('/customers?' + params, { signal });
}
export function getCustomer(id: string, signal?: AbortSignal) {
  return tendersRequest<Customer>('/customers/' + encodeURIComponent(id), { signal });
}
export function lookupCustomer(cnpj: string) {
  return tendersRequest<Record<string, string | null>>('/customers/lookup/' + encodeURIComponent(cnpj));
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
  return tendersRequest<History>('/customers/' + encodeURIComponent(id) + '/history?page=' + page, { signal });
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
