import { Button } from '@ui/components/button';
import { Select } from '@ui/components/form';
import type { ApiPaging } from '../utils/infiniteList';
import { LIST_PAGE_SIZES } from '../utils/listPaging';

export function ListPagination({ page, perPage, lastPage, pending, onChange }: ApiPaging & {
  lastPage: number | undefined;
  pending: boolean;
  onChange: (paging: ApiPaging) => void;
}) {
  return (
    <nav aria-label="Paginação" className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
      <label className="flex items-center gap-2">
        Por página
        <Select value={perPage} className="w-16"
          onChange={(event) => onChange({ page: 1, perPage: Number(event.target.value) })}>
          {LIST_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
        </Select>
      </label>
      <Button type="button" variant="secondary" size="sm" disabled={pending || page <= 1}
        onClick={() => onChange({ page: page - 1, perPage })}>Anterior</Button>
      <span aria-live="polite">Página {page}{lastPage === undefined ? '' : ` de ${lastPage}`}</span>
      <Button type="button" variant="secondary" size="sm" disabled={pending || lastPage === undefined || page >= lastPage}
        onClick={() => onChange({ page: page + 1, perPage })}>Próxima</Button>
    </nav>
  );
}
