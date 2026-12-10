export type ListRead = 'page' | 'total' | 'full';

export function listReadOf(value: unknown): ListRead {
  return value === 'page' || value === 'total' ? value : 'full';
}

export function paginationTotals(total: number | undefined, perPage: number) {
  return total === undefined ? {} : { total, totalPages: Math.ceil(total / perPage) };
}

/** Com uma linha extra, a última página permite deduzir o total sem outra consulta. */
export function pageLookahead(rowCount: number, page: number, perPage: number) {
  const hasNext = rowCount > perPage;
  const total = !hasNext && (rowCount > 0 || page === 1) ? (page - 1) * perPage + rowCount : undefined;
  return { hasNext, total };
}
