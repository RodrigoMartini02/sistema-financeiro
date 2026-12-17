import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { inputBase } from '@ui/components/form';
import { normalizeSearchText } from '@ui/utils/text';
import type { Municipality } from '../types';

const MAX_OPTIONS = 50;

interface MunicipalityPickerProps {
  id?: string;
  /** Nome do campo para leitores de tela. */
  label: string;
  /** Municípios disponíveis em GET /domains. */
  municipalities: Municipality[];
  /** Códigos IBGE escolhidos. */
  selected: string[];
  onChange: (codes: string[]) => void;
  /** Nome para os escolhidos; fora da lista, o código. */
  nameOf: (code: string) => string | undefined;
  maxItems: number;
  disabled?: boolean;
  restrictToStates?: readonly string[];
  /** Na ficha, mantenha um único município dentro do próprio campo. */
  inline?: { value: string; onEditing: (editing: boolean) => void };
}

export function MunicipalityPicker({ id, label, municipalities, selected, onChange, nameOf, maxItems, disabled = false,
  restrictToStates, inline }: MunicipalityPickerProps) {
  const [search, setSearch] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const query = search ?? '';
  function resetSearch() {
    setSearch(null);
    inline?.onEditing(false);
    setActiveIndex(0);
  }
  const [activeIndex, setActiveIndex] = useState(0);
  const [limitReached, setLimitReached] = useState(false);
  const listId = useId();

  const searchable = useMemo(
    () => municipalities.map(({ code, name, state }) => ({
      code, state, key: normalizeSearchText(name), label: `${name}/${state}`,
    })),
    [municipalities],
  );

  const options = useMemo(() => {
    const term = normalizeSearchText(query);
    if (!term) return [];
    const startsWith: typeof searchable = [];
    const contains: typeof searchable = [];
    for (const item of searchable) {
      if (restrictToStates?.length && !restrictToStates.includes(item.state)) continue;
      if (selected.includes(item.code)) continue;
      const qualified = normalizeSearchText(item.label);
      if (item.key.startsWith(term) || qualified.startsWith(term)) startsWith.push(item);
      else if (item.key.includes(term) || qualified.includes(term)) contains.push(item);
    }
    return [...startsWith, ...contains].slice(0, MAX_OPTIONS);
  }, [searchable, query, selected, restrictToStates]);
  const focusedIndex = activeIndex < options.length ? activeIndex : 0;
  const activeOption = options[focusedIndex];

  const choose = ({ code }: (typeof options)[number]) => {
    if (selected.length >= maxItems) {
      setLimitReached(true);
      return;
    }
    onChange([...selected, code]);
    resetSearch();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((focusedIndex + 1) % options.length);
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((focusedIndex - 1 + options.length) % options.length);
    } else if (event.key === 'Enter' && (!inline || search !== null)) {
      event.preventDefault();
      if (activeOption) choose(activeOption);
    } else if (event.key === 'Escape' && search !== null) {
      event.preventDefault();
      event.stopPropagation();
      resetSearch();
    }
  };

  const showList = (!inline || focused) && query.trim().length > 0;
  return (
    <div className="relative grid grid-cols-1 gap-1.5">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={showList && activeOption ? `${listId}-${activeOption.code}` : undefined}
        disabled={disabled}
        value={search ?? inline?.value ?? ''}
        autoComplete="off"
        onFocus={(event) => {
          setFocused(true);
          if (inline && search === null) event.currentTarget.select();
        }}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          setSearch(event.target.value);
          inline?.onEditing(true);
          setActiveIndex(0);
          setLimitReached(false);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Digite o nome do município"
        className={`${inputBase} disabled:cursor-not-allowed disabled:opacity-50`}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className={(inline ? 'absolute inset-x-0 top-full z-20 mt-1 ' : '') +
            'max-h-52 overflow-y-auto rounded-[10px] border border-slate-200 bg-white py-1 shadow-sm dark:border-slate-600 dark:bg-slate-800'}
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">Nenhum município encontrado.</li>
          ) : (
            options.map((option, index) => (
              <li
                key={option.code}
                id={`${listId}-${option.code}`}
                role="option"
                aria-selected={index === focusedIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                onMouseMove={() => setActiveIndex(index)}
                className={`cursor-pointer px-3 py-1.5 text-[13px] ${inline ? 'flex min-h-[var(--action-h)] items-center' : ''} ${
                  index === focusedIndex ? 'bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-brand-100' : 'text-slate-700 dark:text-slate-200'
                }`}
              >
                {option.label}
              </li>
            ))
          )}
        </ul>
      )}
      {limitReached && (
        <p role="alert" className="text-[11px] font-medium text-[#dc2626]">
          Até {maxItems} municípios.
        </p>
      )}
      {selected.length > 0 && (
        <ul aria-label="Municípios escolhidos" className="flex flex-wrap gap-1">
          {selected.map((code) => {
            const name = nameOf(code) ?? code;
            return (
              <li
                key={code}
                className="inline-flex items-center gap-1 rounded-md bg-brand-50 py-0.5 pl-2 pr-1 text-[12px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200"
              >
                {name}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(selected.filter((item) => item !== code))}
                  aria-label={`Remover ${name}`}
                  className="flex h-5 w-5 items-center justify-center rounded text-brand-600 hover:bg-brand-100 dark:text-brand-300 dark:hover:bg-brand-500/20"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
