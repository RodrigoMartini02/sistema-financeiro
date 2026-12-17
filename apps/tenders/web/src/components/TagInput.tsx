import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';

export type TagParseResult = { value: string } | { error: string };

interface TagInputBaseProps {
  id?: string;
  /** Nome do campo para leitores de tela. */
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  /** Como a etiqueta aparece (ex.: CNPJ com pontuação). */
  format?: (value: string) => string;
  /** Para onde a etiqueta leva (ex.: a página do CNPJ); sem endereço, a etiqueta fica só com o "x". */
  linkFor?: (value: string) => string | null;
  /** Texto do atalho de `linkFor`, para leitores de tela e dica ("Abrir a página do CNPJ"). */
  linkLabel?: string;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  inputMode?: 'numeric';
}

type TagInputProps = TagInputBaseProps & (
  | {
      search?: undefined;
      parse: (text: string) => TagParseResult;
      maxItems: number;
      maxItemsMessage: string;
      commaSeparates?: boolean;
    }
  | {
      search: { text: string; onChange: (text: string) => void; onEnter: () => void; error?: string };
      parse?: never;
      maxItems?: never;
      maxItemsMessage?: never;
      commaSeparates?: never;
    }
);

/**
 * Lista de etiquetas (termos, CNPJs): Enter (ou vírgula) acrescenta, o "x"
 * remove, e o Backspace no campo vazio tira a última. Repetida não entra
 * (sem diferenciar maiúsculas).
 */
export function TagInput({
  id,
  label,
  values,
  onChange,
  search,
  parse,
  format = (value) => value,
  linkFor,
  linkLabel = 'Abrir',
  placeholder,
  maxItems,
  maxItemsMessage,
  commaSeparates = false,
  invalid = false,
  disabled = false,
  inputMode,
}: TagInputProps) {
  const generatedId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const inputText = search?.text ?? text;
  const error = search ? search.error : localError;

  const add = () => {
    if (search || !text.trim()) return;
    const result = parse(text);
    if ('error' in result) {
      setLocalError(result.error);
      return;
    }
    const key = result.value.toLocaleLowerCase('pt-BR');
    if (!values.some((existing) => existing.toLocaleLowerCase('pt-BR') === key)) {
      if (values.length >= maxItems) {
        setLocalError(maxItemsMessage);
        return;
      }
      onChange([...values, result.value]);
    }
    setText('');
    setLocalError(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' || (commaSeparates && event.key === ',')) {
      event.preventDefault();
      if (search) search.onEnter();
      else add();
      return;
    }
    if (event.key === 'Backspace' && inputText === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };

  const errorId = `${id ?? generatedId}-error`;
  return (
    <div>
      <div
        className={[
          'tenders-tag-field flex min-h-8 flex-wrap items-center gap-1 rounded-[10px] border bg-white px-1.5 py-1 transition',
          'focus-within:border-[#0891b2] focus-within:ring-[3px] focus-within:ring-[rgba(8,145,178,0.12)]',
          'dark:bg-slate-700 dark:focus-within:border-brand-400',
          search ? 'tenders-primary-search scrollbar-thin max-h-24 gap-x-2 overflow-y-auto px-3' : '',
          invalid || error ? 'border-red-400' : 'border-[#d8e0e8] dark:border-slate-600',
          disabled ? 'cursor-not-allowed opacity-50' : '',
        ].join(' ')}
      >
        {search && <Search size={18} className="shrink-0 text-slate-400" aria-hidden="true" />}
        {values.map((value) => {
          const linkPath = linkFor?.(value) ?? null;
          return (
            <span
              key={value}
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-brand-50 py-0.5 pl-2 pr-1 text-[12px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200"
            >
              <span className="truncate">{format(value)}</span>
              {linkPath && (
                <Link
                  to={linkPath}
                  aria-label={`${linkLabel} ${format(value)}`}
                  title={linkLabel}
                  className="tenders-chip-action flex shrink-0 items-center justify-center text-brand-600 hover:bg-brand-100 dark:text-brand-300 dark:hover:bg-brand-500/20"
                >
                  <ArrowUpRight size={12} aria-hidden="true" />
                </Link>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  onChange(values.filter((item) => item !== value));
                  if (search) inputRef.current?.focus();
                }}
                aria-label={`Remover ${format(value)}`}
                title="Remover etiqueta"
                className="tenders-chip-action flex shrink-0 items-center justify-center text-brand-600 hover:bg-brand-100 dark:text-brand-300 dark:hover:bg-brand-500/20"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          id={id}
          type={search ? 'search' : 'text'}
          enterKeyHint={search ? 'enter' : undefined}
          inputMode={inputMode}
          value={inputText}
          disabled={disabled}
          onChange={(event) => {
            if (search) search.onChange(event.target.value);
            else {
              setText(event.target.value);
              setLocalError(null);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={search ? undefined : add}
          aria-label={label}
          aria-invalid={invalid || Boolean(error) || undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder={search || values.length === 0 ? placeholder : undefined}
          className={`h-6 min-w-0 flex-1 bg-transparent px-1 text-[13px] font-medium text-[#0f172a] placeholder-[#9db0bb] outline-none dark:text-slate-100 dark:placeholder-slate-500${search ? ' basis-28' : ''}`}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[11px] font-medium text-[#dc2626]">
          {error}
        </p>
      )}
    </div>
  );
}
