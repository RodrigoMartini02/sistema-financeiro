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
  states?: {
    options: readonly string[];
    selected: string[];
    onChange: (codes: string[]) => void;
  };
}

/** Busca de município pelo nome, com a opção de selecionar uma UF inteira. */
export function MunicipalityPicker({ id, label, municipalities, selected, onChange, nameOf, maxItems, disabled = false, states }: MunicipalityPickerProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [limitReached, setLimitReached] = useState(false);
  const listId = useId();

  const searchable = useMemo(
    () => municipalities.map((item) => ({
      code: item.code, kind: 'municipality' as const, key: normalizeSearchText(item.name), label: `${item.name}/${item.state}`,
    })),
    [municipalities],
  );

  const options = useMemo(() => {
    const term = normalizeSearchText(query);
    if (!term) return [];
    const startsWith: typeof searchable = [];
    const contains: typeof searchable = [];
    for (const item of searchable) {
      if (selected.includes(item.code)) continue;
      const qualified = normalizeSearchText(item.label);
      if (item.key.startsWith(term) || qualified.startsWith(term)) startsWith.push(item);
      else if (item.key.includes(term) || qualified.includes(term)) contains.push(item);
    }
    const stateOptions = (states?.options ?? [])
      .filter((uf) => uf.toLowerCase().startsWith(term) && !states?.selected.includes(uf))
      .map((code) => ({ code, kind: 'state' as const, label: `Estado inteiro · ${code}` }));
    return [...stateOptions, ...startsWith, ...contains].slice(0, MAX_OPTIONS);
  }, [searchable, query, selected, states]);

  const choose = ({ code, kind }: (typeof options)[number]) => {
    if (kind === 'state' && states) {
      states.onChange([...states.selected, code]);
    } else if (selected.length >= maxItems) {
      setLimitReached(true);
      return;
    } else {
      onChange([...selected, code]);
    }
    setQuery('');
    setActiveIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % options.length);
    } else if (event.key === 'ArrowUp' && options.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + options.length) % options.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) choose(option);
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
    }
  };

  const showList = query.trim().length > 0;
  const activeOption = options[activeIndex];
  const tags = [
    ...(states?.selected ?? []).map((code) => ({
      code, kind: 'state' as const, name: `UF ${code}`,
      remove: () => states?.onChange(states.selected.filter((item) => item !== code)),
    })),
    ...selected.map((code) => ({
      code, kind: 'municipality' as const, name: nameOf(code) ?? code,
      remove: () => onChange(selected.filter((item) => item !== code)),
    })),
  ];
  return (
    <div className="grid grid-cols-1 gap-1.5">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && activeOption ? `${listId}-${activeOption.code}` : undefined}
        disabled={disabled}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActiveIndex(0);
          setLimitReached(false);
        }}
        onKeyDown={handleKeyDown}
        placeholder={states ? 'Buscar UF ou município' : 'Digite o nome do município'}
        className={`${inputBase} disabled:cursor-not-allowed disabled:opacity-50`}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="max-h-52 overflow-y-auto rounded-[10px] border border-slate-200 bg-white py-1 shadow-sm dark:border-slate-600 dark:bg-slate-800"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500 dark:text-slate-400">{states ? 'Nenhuma localidade encontrada.' : 'Nenhum município encontrado.'}</li>
          ) : (
            options.map((option, index) => (
              <li
                key={option.code}
                id={`${listId}-${option.code}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                onMouseEnter={() => setActiveIndex(index)}
                className={`cursor-pointer px-3 py-1.5 text-[13px] ${
                  index === activeIndex ? 'bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-brand-100' : 'text-slate-700 dark:text-slate-200'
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
      {tags.length > 0 && (
        <ul aria-label={states ? 'Localidades escolhidas' : 'Municípios escolhidos'} className="flex flex-wrap gap-1">
          {tags.map(({ code, kind, name, remove }) => {
            return (
              <li
                key={kind + code}
                className="inline-flex items-center gap-1 rounded-md bg-brand-50 py-0.5 pl-2 pr-1 text-[12px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200"
              >
                {name}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={remove}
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
