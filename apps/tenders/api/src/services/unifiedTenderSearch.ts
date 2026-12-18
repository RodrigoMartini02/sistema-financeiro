import type { ContractSearchFilters } from './contractSearch';
import type { NoticeSearchFilters, ListResponse } from './noticeSearch';

type Order = NoticeSearchFilters['sort'] | ContractSearchFilters['sort'];
type CombinedItem = { pncpControlNumber: string | null; id?: number | null; publishedAt: string | null };
type LivePage<T> = ListResponse<T> & { partial?: boolean; source?: 'pncp'; termDates?: 'original' };

interface SearchPageOptions<T extends CombinedItem> {
  page: number;
  perPage: number;
  sort: Order;
  until: (item: T) => string | null;
  value: (item: T) => number | null;
  reconcile?: (stored: T, official: T) => T;
}

function orderValue<T extends CombinedItem>(item: T, options: SearchPageOptions<T>) {
  switch (options.sort) {
    case 'closingAsc':
    case 'expiryAsc': {
      const day = options.until(item);
      return day ? Date.parse(day.length === 10 ? day + 'T00:00:00-03:00' : day) : Infinity;
    }
    case 'valueAsc': return options.value(item) ?? Infinity;
    case 'valueDesc': return options.value(item) == null ? Infinity : -options.value(item)!;
    case 'publishedDesc': return item.publishedAt ? -Date.parse(item.publishedAt) : Infinity;
    case 'relevance': return 0;
  }
}

function identity(item: CombinedItem) {
  return item.pncpControlNumber ?? `municipal-notice:${item.id}`;
}

function stableTie(a: CombinedItem, b: CombinedItem) {
  const ai = a.id ?? Infinity;
  const bi = b.id ?? Infinity;
  if (ai !== bi) return ai < bi ? -1 : 1;
  const left = identity(a);
  const right = identity(b);
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Both inputs are prefixes of their filtered result sets, before page slicing. */
export function mergeTenderSearchPages<T extends CombinedItem>(
  stored: ListResponse<T>, official: LivePage<T>, options: SearchPageOptions<T>,
) {
  const selected = new Map<string, { item: T; rank: number }>();
  for (const [rank, item] of stored.items.entries()) selected.set(identity(item), { item, rank });
  for (const [rank, item] of official.items.entries()) {
    const key = identity(item);
    const previous = selected.get(key);
    // Keep the current official values, with the existing notice ID when it has already been resolved.
    const merged = previous ? options.reconcile?.(previous.item, item)
      ?? { ...previous.item, ...item, ...(previous.item.id != null ? { id: previous.item.id } : {}) } : item;
    selected.set(key, { item: merged, rank: Math.min(rank, previous?.rank ?? Infinity) });
  }
  const ordered = [...selected.values()].sort((a, b) => {
    if (options.sort === 'relevance') return a.rank - b.rank || stableTie(a.item, b.item);
    return orderValue(a.item, options) - orderValue(b.item, options) || stableTie(a.item, b.item);
  }).map(({ item }) => item);
  const offset = (options.page - 1) * options.perPage;
  const beyondStoredPrefix = stored.hasNext ?? (stored.total !== undefined && stored.total > stored.items.length);
  const complete = !beyondStoredPrefix && !official.partial;
  return {
    items: ordered.slice(offset, offset + options.perPage), page: options.page, perPage: options.perPage,
    hasNext: beyondStoredPrefix || offset + options.perPage < ordered.length,
    total: complete ? ordered.length : undefined, totalPages: complete ? Math.ceil(ordered.length / options.perPage) : undefined,
    partial: Boolean(official.partial),
    ...(official.termDates ? { termDates: official.termDates } : {}),
  };
}

export async function unifiedTenderSearch<T extends CombinedItem>(
  options: SearchPageOptions<T>,
  readOfficial: () => Promise<LivePage<T>>,
  readStored: (page: number, perPage: number) => Promise<ListResponse<T>>,
) {
  const top = options.page * options.perPage;
  const initialLimit = top + Math.min(top, 200);
  const readLocal = (limit: number) => readStored(1, limit).then(
    (data) => ({ data, error: undefined }), (error: unknown) => ({ data: undefined, error }));
  const [official, initial] = await Promise.all([
    readOfficial().then((data) => ({ data, error: undefined }), (error: unknown) => ({ data: undefined, error })),
    readLocal(initialLimit),
  ]);
  let stored = initial;
  const required = top + (official.data?.items.length ?? 0);
  // Keep the prefix complete even if every live candidate duplicates a stored record.
  if (initial.data?.hasNext && required > initialLimit) stored = await readLocal(required);
  if (!official.data && !stored.data) throw official.error ?? stored.error;
  if (!stored.data) {
    console.warn('Catálogo de Licitações indisponível durante a consulta unificada.');
    return mergeTenderSearchPages({ items: [], page: 1, perPage: top }, { ...official.data!, partial: true }, options);
  }
  if (!official.data) {
    console.warn('Consulta oficial indisponível durante a consulta unificada.');
    return mergeTenderSearchPages(stored.data, { items: [], page: 1, perPage: top, partial: true }, options);
  }
  return mergeTenderSearchPages(stored.data, official.data, options);
}
