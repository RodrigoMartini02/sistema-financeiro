import type { InfiniteData } from '@tanstack/react-query';
import type { ListPart, Paginated } from '../types';

// Listas com rolagem infinita (plano .plans/licitacoes-lista-infinita.md): a API pagina por posição (`page` e
// `perPage`), e a tela junta as páginas que já chegaram numa lista só, pedindo a próxima quando a pessoa chega
// perto do fim.

/** Itens pedidos a cada página das listas com rolagem infinita. */
export const LIST_PAGE_SIZE = 50;

/** Dados de uma lista com rolagem infinita, como o React Query guarda. */
export type InfiniteListData<Page extends Paginated<unknown>> = InfiniteData<Page, number>;

/** Página e tamanho de página de um pedido à API. */
export interface ApiPaging {
  page: number;
  perPage: number;
}

/**
 * Acrescenta a página e o tamanho à consulta da API, que não os traz (a consulta de uma lista com rolagem infinita é
 * a mesma em todas as páginas, e é ela que identifica a lista no cache).
 */
export function withPaging(apiQuery: string, paging: ApiPaging): string {
  const params = new URLSearchParams(apiQuery);
  params.set('page', String(paging.page));
  params.set('perPage', String(paging.perPage));
  return params.toString();
}

export function withListRead(apiQuery: string, read: ListPart | undefined): string {
  if (read === undefined) return apiQuery;
  const params = new URLSearchParams(apiQuery);
  params.set('read', read);
  return params.toString();
}

/** Próxima página a pedir; undefined quando a última já chegou. */
export function nextPageNumber(lastPage: Pick<Paginated<unknown>, 'page' | 'totalPages'>): number | undefined {
  return lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined;
}

/**
 * Junta as páginas numa lista só. Como a API pagina por posição, um item pode aparecer em duas páginas se a base
 * mudar entre os dois pedidos; fica a primeira ocorrência.
 */
export function flattenPages<Item>(
  pages: ReadonlyArray<Pick<Paginated<Item>, 'items'>>,
  getKey: (item: Item) => string | number,
): Item[] {
  const seen = new Set<string | number>();
  const items: Item[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      const key = getKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
  }
  return items;
}
