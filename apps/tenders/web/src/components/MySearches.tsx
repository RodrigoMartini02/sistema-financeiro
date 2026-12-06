import { BookmarkPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@ui/components/button';

interface MySearch {
  id: number;
  name: string;
  count: number;
  newCount?: number;
}

export function MySearches({ items, active, onSelect, onSave, managePath, disabled, loading, error }: {
  items: MySearch[];
  active: number | null;
  onSelect: (id: number | null) => void;
  onSave: () => void;
  managePath: string;
  disabled?: boolean;
  loading?: boolean;
  error?: string;
}) {
  return (
    <section aria-label="Minhas buscas" className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Minhas buscas</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Link to={managePath} className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">Gerenciar buscas</Link>
          <Button type="button" variant="secondary" size="sm" onClick={onSave} disabled={disabled}
            icon={<BookmarkPlus size={15} aria-hidden="true" />}>Salvar esta busca</Button>
        </div>
      </div>
      {loading ? <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300">Carregando buscas…</p>
        : error ? <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{error}</p>
          : items.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {items.map((item) => <button key={item.id} type="button" aria-pressed={active === item.id}
                onClick={() => onSelect(active === item.id ? null : item.id)}
                className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 aria-pressed:border-brand-600 aria-pressed:bg-brand-50 dark:border-slate-600 dark:text-slate-100 dark:aria-pressed:bg-brand-500/20">
                {item.name} <span className="tabular-nums">· {item.newCount === undefined ? item.count.toLocaleString('pt-BR') : `${item.newCount.toLocaleString('pt-BR')} novos`}</span>
              </button>)}
            </div>
          )}
    </section>
  );
}
