import { useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { commercialGet, commercialKey } from '../../services/commercial';
import { control, Feedback, muted, Pager, useSearch } from './Kit';
import type { Criterion, ProductOption } from '../../../../api/src/services/pricingRules';

export const measureLabels: Record<Criterion, string> = {
  population: 'População',
  revenueCents: 'Receita anual (R$)',
  fleetSize: 'Frota de veículos',
  employees: 'Número de colaboradores',
};

type Props = {
  account: number;
  selected: ProductOption[];
  toggle: (item: ProductOption) => void;
  settings?: boolean;
};

export function ProductSelector({ account, selected, toggle, settings }: Props) {
  const [open, setOpen] = useState(false);
  const label = settings ? 'Produtos' : 'Produtos (opcional)';
  const list = useId();
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const filters = useSearch();
  const { q, page } = filters;
  const query = useQuery({
    queryKey: [...commercialKey(account), 'pricing', 'catalog', q, page],
    queryFn: ({ signal }) =>
      commercialGet<ProductOption[]>(
        'pricing/catalog?' + new URLSearchParams({ q, page: String(page) }),
        signal,
      ),
    enabled: open,
  });
  const count = selected.length;
  const pageOptions = query.data?.slice(0, 20) ?? [];
  // Mesmo um produto arquivado depois da emissão precisa poder ser desmarcado.
  const options =
    !settings && !q && !page
      ? [...selected.filter((item) => !pageOptions.some((p) => p.id === item.id)), ...pageOptions]
      : pageOptions;
  return (
    <div
      className="relative min-w-0"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <span className="text-sm font-medium">{label}</span>
      <button
        type="button"
        ref={trigger}
        aria-label={label}
        title={selected.map((p) => p.name).join(', ') || undefined}
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        onClick={() => {
          if (!open) filters.search('');
          setOpen(!open);
        }}
        className={control + ' min-h-10 mt-1 flex items-center justify-between gap-2 text-left'}
      >
        <span className="truncate">
          {count === 0
            ? 'Selecionar produtos'
            : count === 1
              ? selected[0]?.name
              : count + ' produtos selecionados'}
        </span>
        <ChevronDown size={16} className="shrink-0" aria-hidden />
      </button>
      {open && (
        <div
          id={list}
          className="absolute right-0 z-30 mt-1 w-full min-w-[min(22rem,80vw)] space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-600 dark:bg-slate-800"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <input
            ref={search}
            type="search"
            autoFocus
            maxLength={120}
            className={control}
            placeholder="Buscar produto"
            aria-label="Buscar produto"
            value={q}
            onChange={(e) => filters.search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
          <Feedback
            pending={query.isLoading}
            error={query.error}
            empty={query.data && !options.length ? 'Nenhum produto ativo encontrado.' : undefined}
          />
          <div className="max-h-56 overflow-y-auto">
            {options.map((product) => {
              const checked = selected.some((p) => p.id === product.id);
              return (
                <label
                  key={product.id}
                  onMouseDown={(e) => e.preventDefault()}
                  className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-inset dark:hover:bg-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && count >= 100}
                    aria-label={product.name}
                    onChange={() => toggle(product)}
                  />
                  <span className="min-w-0 break-words">
                    {product.name}
                    {product.archived && ' (arquivado)'}
                    {settings && product.owner && (
                      <span className={'block ' + muted}>{product.owner.name}</span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          {count >= 100 && <p role="status">Limite de 100 produtos.</p>}
          <Pager
            state={{
              page,
              setPage: (next) => {
                // O botão da paginação pode sumir ou ficar desativado ao trocar de página.
                search.current?.focus();
                filters.setPage(next);
              },
            }}
            more={(query.data?.length ?? 0) > 20}
          />
        </div>
      )}
    </div>
  );
}
