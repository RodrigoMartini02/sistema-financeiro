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
