import { useEffect, useState, type ReactNode } from 'react';
import { focusRow, rowActionProps } from '../listActions';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { Download } from 'lucide-react';
import { useTenderAccess } from '../../hooks/useTenderAccess';
import { downloadCommercialFile } from '../../services/commercial';
import { customerControl } from '../CustomerPicker';

export const card =
  'min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-5';
export const row = 'flex flex-wrap items-center gap-3';
export const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';
export const muted = 'text-sm text-slate-500 dark:text-slate-300';
export const control = customerControl + ' font-normal';
export const primary =
  'ui-button tenders-primary-link inline-flex items-center justify-center gap-2 text-white';
export const linkText = 'text-sm font-semibold text-brand-700 underline underline-offset-4 dark:text-cyan-300';
export const link = 'tenders-text-action ' + linkText;
export const listRow =
  'flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-3 dark:border-slate-700';

export function actionableRow(label: string, open: () => void) {
  return { className: listRow + ' ' + focusRow, role: 'group', ...rowActionProps<HTMLDivElement>(label, open) };
}

export function Workspace({ children }: { children: (account: number) => ReactNode }) {
  const access = useTenderAccess(true);
  if (!access.data) return <Feedback pending={access.isLoading} error={access.error} />;
  const account = access.data.account.id;
  return (
    <section key={account} className="min-w-0 space-y-5 text-sm text-slate-900 dark:text-slate-100">
      {children(account)}
    </section>
  );
}
export function Heading({ title, children, note }: { title: string; children?: ReactNode; note?: string }) {
  return (
    <header className={row + ' justify-between'}>
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight">{title}</h1>
        {note && <p className={muted + ' mt-1'}>{note}</p>}
      </div>
      <div className={row}>{children}</div>
    </header>
  );
}
export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'block min-w-0 text-sm font-medium ' + (wide ? 'col-span-full' : '')}>
      {label}
      {children}
    </label>
  );
}
export function Feedback({ pending, error, empty }: { pending?: boolean; error?: Error | null; empty?: string }) {
  if (error)
    return (
      <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
        {error.message}
      </p>
    );
  return pending || empty ? (
    <p role="status" className={muted + ' py-2'}>
      {pending ? 'Carregando…' : empty}
    </p>
  ) : null;
}
type Filters = { q: string; page: number; archived: boolean; status: string };
// Só em memória e por conta. Os seletores dentro dos formulários começam sempre em branco.
export function useSearch(scope?: string) {
  const client = useQueryClient();
  const [filters, setFilters] = useState<Filters>(() => {
    const saved = scope ? client.getQueryData<Filters>(['commercial-search', scope]) : undefined;
    return saved ?? { q: '', page: 0, status: '', archived: false };
  });
  useEffect(() => {
    if (scope) client.setQueryData(['commercial-search', scope], filters);
  }, [client, scope, filters]);
  const update = (change: Partial<Filters>) => setFilters((prev) => ({ ...prev, page: 0, ...change }));
  return {
    ...filters,
    setPage: (page: number) => update({ page }),
    search: (q: string) => update({ q }),
    archive: (archived: boolean) => update({ archived }),
    setStatus: (status: string) => update({ status }),
  };
}
export function Search({
  state,
  label,
  placeholder = label,
  archive = false,
}: {
  state: ReturnType<typeof useSearch>;
  label: string;
  placeholder?: string;
  archive?: boolean;
}) {
  return (
    <div className={row}>
      <input
        type="search"
        maxLength={120}
        className={control + ' flex-1 basis-48'}
        placeholder={placeholder}
        aria-label={label}
        value={state.q}
        onChange={(e) => state.search(e.target.value)}
      />
      {archive && (
        <select
          className={control + ' sm:max-w-44'}
          aria-label="Situação"
          value={String(state.archived)}
          onChange={(e) => state.archive(e.target.value === 'true')}
        >
          <option value="false">Ativos</option>
          <option value="true">Arquivados</option>
        </select>
      )}
    </div>
  );
}
export function Pager({
  state,
  more,
}: {
  state: Pick<ReturnType<typeof useSearch>, 'page' | 'setPage'>;
  more: boolean;
}) {
  return state.page || more ? (
    <nav aria-label="Paginação" className="flex flex-wrap items-center gap-2 text-sm">
      <Button
        size="sm"
        variant="secondary"
        type="button"
        disabled={!state.page}
        onClick={() => state.setPage(state.page - 1)}
      >
        Anterior
      </Button>
      <span aria-live="polite">Página {state.page + 1}</span>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!more}
        onClick={() => state.setPage(state.page + 1)}
      >
        Próxima
      </Button>
    </nav>
  ) : null;
}
export function DownloadFile({ id, name }: { id: string; name: string }) {
  const result = useMutation({ mutationFn: () => downloadCommercialFile(id) });
  return (
    <div className="min-w-0">
      <Button
        variant="secondary"
        className="max-w-full text-left"
        type="button"
        disabled={result.isPending}
        onClick={() => result.mutate()}
        icon={<Download size={15} />}
      >
        <span className="min-w-0 text-left [overflow-wrap:anywhere]">{name}</span>
      </Button>
      <Feedback error={result.error} />
    </div>
  );
}
