import { useEffect, useId, useState } from 'react';
import { DateField } from '@ui/components/DateField';
import { inputBase } from '@ui/components/form';
import { brDateToIso, getLocalTodayIso, isoToBrDate } from '@ui/utils/date';

interface FilterDateFieldProps {
  label: string;
  caption: string;
  /** AAAA-MM-DD; sem data, null. */
  value: string | null;
  onCommit: (iso: string | null) => void;
  disabled?: boolean;
}

/**
 * Data de filtro com o campo de data do sistema. Vale ao sair do campo ou ao
 * escolher no calendário, para a busca não rodar a cada tecla; vazio tira o
 * filtro e data incompleta não muda nada.
 */
export function FilterDateField({ label, caption, value, onCommit, disabled = false }: FilterDateFieldProps) {
  const id = useId();
  const [text, setText] = useState(() => isoToBrDate(value ?? ''));
  const [invalid, setInvalid] = useState(false);

  // Filtro trocado de fora (atalho, chip, Limpar tudo): o texto acompanha.
  useEffect(() => {
    setText(isoToBrDate(value ?? ''));
    setInvalid(false);
  }, [value]);

  const commit = (finalText: string) => {
    if (finalText === '') {
      setInvalid(false);
      if (value !== null) onCommit(null);
      return;
    }
    const iso = brDateToIso(finalText);
    setInvalid(!iso);
    if (iso && iso !== value) onCommit(iso);
  };

  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium text-slate-600 dark:text-slate-300">{caption}</label>
      <DateField
        id={id}
        label={label}
        value={text}
        onChange={setText}
        onCommit={commit}
        todayIso={getLocalTodayIso()}
        invalid={invalid}
        disabled={disabled}
        inputClassName={`${inputBase} ui-field-with-action`}
        calendarButtonClassName="tenders-date-action text-slate-600 dark:text-slate-300"
        aria-describedby={invalid ? `${id}-error` : undefined}
      />
      {invalid && <p id={`${id}-error`} role="alert" className="text-xs text-red-700 dark:text-red-300">Informe uma data válida.</p>}
    </div>
  );
}
