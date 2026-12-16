import { Button } from '@ui/components/button';
import { ChevronDown } from 'lucide-react';

// Escolhas múltiplas dos filtros e do formulário: UFs em grade de botões e
// listas de opções com caixa de seleção (modalidade, acompanhamento). No modo
// compacto da lateral, a grade mostra somente os botões das UFs.

interface BulkActionsProps {
  /** Nome do grupo, para o leitor de tela ("UF", "Modalidade"...). */
  label: string;
  allSelected: boolean;
  noneSelected: boolean;
  disabled: boolean;
  onSelectAll: () => void;
  onClear: () => void;
}

function BulkActions({ label, allSelected, noneSelected, disabled, onSelectAll, onClear }: BulkActionsProps) {
  return (
    <div className="mb-1 flex justify-end gap-2">
      <Button type="button" variant="ghost" size="sm" onClick={onSelectAll} disabled={disabled || allSelected} aria-label={`Selecionar todas as opções de ${label}`}>
        Todos
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={disabled || noneSelected} aria-label={`Limpar a seleção de ${label}`}>
        Limpar
      </Button>
    </div>
  );
}

interface StatePickerProps {
  label: string;
  states: readonly string[];
  selected: string[];
  onChange: (states: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function StatePicker({ label, states, selected, onChange, disabled = false, compact = false }: StatePickerProps) {
  const toggle = (state: string) =>
    onChange(selected.includes(state) ? selected.filter((item) => item !== state) : [...selected, state]);
  return (
    <div>
      {!compact && <BulkActions
        label={label}
        allSelected={states.every((state) => selected.includes(state))}
        noneSelected={selected.length === 0}
        disabled={disabled}
        onSelectAll={() => onChange([...states])}
        onClear={() => onChange([])}
      />}
      <div role="group" aria-label={label} className={`grid gap-1 ${compact ? 'grid-cols-4' : 'grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))]'}`}>
        {states.map((state) => {
          const active = selected.includes(state);
          return (
            <Button
              key={state}
              type="button"
              variant="secondary"
              size="sm"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => toggle(state)}
              className="tenders-toggle !px-0"
            >
              {state}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

interface CheckOption<T extends string | number> {
  value: T;
  label: string;
}

interface CheckListProps<T extends string | number> {
  label: string;
  options: Array<CheckOption<T>>;
  selected: T[];
  onChange: (values: T[]) => void;
  disabled?: boolean;
}

export function CheckList<T extends string | number>({ label, options, selected, onChange, disabled = false }: CheckListProps<T>) {
  const toggle = (value: T) =>
    onChange(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  return (
    <fieldset disabled={disabled} className="grid grid-cols-1 gap-0.5 disabled:opacity-50">
      <legend className="sr-only">{label}</legend>
      <BulkActions
        label={label}
        allSelected={options.every((option) => selected.includes(option.value))}
        noneSelected={selected.length === 0}
        disabled={disabled}
        onSelectAll={() => onChange(options.map((option) => option.value))}
        onClear={() => onChange([])}
      />
      {options.map((option) => (
        <label
          key={option.value}
          className="flex min-h-[var(--control-h,36px)] cursor-pointer items-center gap-2 rounded-lg px-1.5 text-[13px] text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/50"
        >
          <input
            type="checkbox"
            checked={selected.includes(option.value)}
            onChange={() => toggle(option.value)}
            className="h-4 w-4 shrink-0 rounded border-slate-300 accent-[#0891b2] dark:[color-scheme:dark]"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

export function CollapsibleCheckList<T extends string | number>(props: CheckListProps<T>) {
  const { label, selected } = props;
  return (
    <details className="group rounded-lg border border-slate-200 dark:border-slate-700">
      <summary className="flex min-h-[var(--control-h,36px)] cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2.5 text-sm text-slate-700 outline-brand-600 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 dark:text-slate-200 dark:hover:bg-slate-700/50 [&::-webkit-details-marker]:hidden">
        <span>
          {label}
          {selected.length > 0 && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
            {selected.length} {selected.length === 1 ? 'selecionada' : 'selecionadas'}
          </span>}
        </span>
        <ChevronDown aria-hidden="true" size={16} className="shrink-0 group-open:rotate-180" />
      </summary>
      <div className="border-t border-slate-200 p-2 dark:border-slate-700">
        <CheckList {...props} />
      </div>
    </details>
  );
}
