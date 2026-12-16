import { X } from 'lucide-react';
import { Button } from '@ui/components/button';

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
              className="tenders-chip-action flex shrink-0 items-center justify-center hover:bg-brand-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:bg-brand-500/20"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClearAll}
      >
        Limpar tudo
      </Button>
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
        <Button key={item.id} type="button" variant="secondary" size="sm" aria-pressed={item.active} onClick={() => onChange(item.id)}
          className="tenders-toggle">
          {item.label}{item.count === undefined ? '' : ` · ${item.count.toLocaleString('pt-BR')}`}
        </Button>
      ))}
    </div>
  );
}
