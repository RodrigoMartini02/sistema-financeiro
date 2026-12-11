import { positiveInt } from './searchFilters';
import type { ApiPaging } from './infiniteList';

export const LIST_PAGE_SIZES = [10, 30, 50] as const;
export const DEFAULT_LIST_PAGE_SIZE = 30;
export const MAX_LIST_PAGE = 100_000;
export const LIST_PAGE_PARAM = 'pagina';
const LIST_SIZE_PARAM = 'porPagina';

export function readListPaging(params: URLSearchParams): ApiPaging {
  return {
    page: Math.min(positiveInt(params.get(LIST_PAGE_PARAM)) ?? 1, MAX_LIST_PAGE),
    perPage: LIST_PAGE_SIZES.find((size) => String(size) === params.get(LIST_SIZE_PARAM)) ?? DEFAULT_LIST_PAGE_SIZE,
  };
}

export function setListPaging(params: URLSearchParams, { page, perPage }: ApiPaging): void {
  if (page === 1) params.delete(LIST_PAGE_PARAM);
  else params.set(LIST_PAGE_PARAM, String(page));
  if (perPage === DEFAULT_LIST_PAGE_SIZE) params.delete(LIST_SIZE_PARAM);
  else params.set(LIST_SIZE_PARAM, String(perPage));
}

/** Filtros e ordenação que identificam uma lista, independentemente da paginação. */
export function listSearchContext(query: string): string {
  const params = new URLSearchParams(query);
  params.delete('page');
  params.delete('perPage');
  params.sort();
  return params.toString();
}

type ListPage = ApiPaging & { items: unknown[]; total?: number; hasNext?: boolean };

export function reuseCompleteFirstPage<Page extends ListPage>(data: Page, next: ApiPaging): Page | undefined {
  if (data.page !== 1 || next.page !== 1 || next.perPage <= data.perPage) return undefined;
  if (data.hasNext === true || (data.total !== undefined && data.total !== data.items.length)) return undefined;
  if (data.hasNext !== false && data.total === undefined) return undefined;
  return { ...data, perPage: next.perPage };
}
