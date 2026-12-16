import { X } from 'lucide-react';

/** Um filtro ativo: o texto do chip e o estado da tela sem ele (Editais ou Contratos a vencer). */
interface Chip<State> {
  key: string;
  label: string;
  without: State;
}

interface FilterChipsProps<State> {
  chips: Array<Chip<State>>;
  onRemove: (next: State) => void;
  onClearAll: () => void;
  canClear?: boolean;
}

/** Filtros ativos acima dos resultados, cada um removível, e "Limpar tudo". */
export function FilterChips<State>({ chips, onRemove, onClearAll, canClear = chips.length > 0 }: FilterChipsProps<State>) {
  if (!canClear) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <ul aria-label="Filtros ativos" className="contents">
        {chips.map((chip) => (
          <li
            key={chip.key}
            className="tenders-control-chip inline-flex max-w-full items-center gap-0.5 rounded-full border border-brand-200 bg-brand-50 pl-2.5 pr-0.5 text-xs font-semibold text-brand-800 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-200"
          >
            <span className="truncate">{chip.label}</span>
            <button
              type="button"
              onClick={() => onRemove(chip.without)}
              aria-label={`Remover filtro ${chip.label}`}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-brand-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:bg-brand-500/20"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onClearAll}
        className="tenders-control-chip ml-1 rounded px-1 text-xs font-semibold text-slate-700 underline-offset-2 hover:text-slate-900 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-slate-200 dark:hover:text-white"
      >
        Limpar tudo
      </button>
    </div>
  );
}

export function QuickFilterChips({ label, choices, onChange }: {
  label: string;
  choices: Array<{ id: number; label: string; active: boolean; count?: number }>;
  onChange: (id: number) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {choices.map((item) => (
        <button key={item.id} type="button" aria-pressed={item.active} onClick={() => onChange(item.id)}
          className="tenders-control-chip rounded-full border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:border-brand-600 aria-pressed:bg-brand-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700 dark:aria-pressed:bg-brand-500/20">
          {item.label}{item.count === undefined ? '' : ` · ${item.count.toLocaleString('pt-BR')}`}
        </button>
      ))}
    </div>
  );
}
