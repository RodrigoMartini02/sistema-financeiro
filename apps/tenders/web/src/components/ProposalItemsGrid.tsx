import { useId, useState, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Select, Textarea } from '@ui/components/form';
import {
  MAX_PROPOSAL_ITEMS,
  priceProposalLine,
  type ProposalLine,
} from '../../../api/src/services/proposalPricing';

type NumericField = 'quantity' | 'unitPrice' | 'discount' | 'total';
type TextField = 'number' | 'description' | 'unit';
type EditorLine = Omit<ProposalLine, NumericField> & Record<NumericField, string> & { key: string };

const UNITS = [
  'mês',
  'ano',
  'unidade',
  'serviço',
  'hora',
  'hora técnica',
  'diária',
  'licença',
  'usuário',
  'pacote',
  'lote',
  'visita técnica',
  'turma',
  'documento',
  'página',
  'GB',
];
const QUANTITIES = Array.from({ length: 12 }, (_, index) => String(index + 1));

const COLUMNS = [
  ['number', 'Item', 'w-14'],
  ['description', 'Descrição', ''],
  ['unit', 'Unidade', 'w-20'],
  ['quantity', 'Quantidade', 'w-24'],
  ['unitPrice', 'Valor unitário', 'w-28'],
  ['discount', 'Desconto (%)', 'w-24'],
  ['total', 'Valor total', 'w-28'],
] as const;
export const TEXT_LIMITS = { number: 20, description: 1200, unit: 32 };
const DECIMALS = { quantity: [12, 6], unitPrice: [12, 6], discount: [3, 6], total: [12, 2] } as const;
const AMOUNT_FORMAT = new Intl.NumberFormat('pt-BR');

export function emptyLine(number: string): EditorLine {
  return {
    key: crypto.randomUUID(),
    number,
    description: '',
    unit: '',
    quantity: '',
    unitPrice: '',
    discount: '',
    total: '',
    basis: 'price',
  };
}

export function emptyQuoteLine(number: string): EditorLine {
  return { ...emptyLine(number), unit: 'mês', quantity: '12' };
}

export function localized(value: string | null): string {
  return (value ?? '')
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '')
    .replace('.', ',');
}

export function asEditorLine(item: ProposalLine): EditorLine {
  return {
    ...item,
    key: crypto.randomUUID(),
    quantity: localized(item.quantity),
    unitPrice: localized(item.unitPrice),
    discount: localized(item.discount),
    total: localized(item.total),
  };
}

function canonicalInput(raw: string, field: NumericField): string | null | undefined {
  let value = raw.trim();
  if (!value) return null;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d*)?$/.test(value)) value = value.replace(/\./g, '');
  value = value.replace(',', '.');
  if (value.startsWith('.')) value = '0' + value;
  if (value.endsWith('.')) value = value.slice(0, -1);
  const [wholeLimit, fractionLimit] = DECIMALS[field];
  const [whole = '', fraction = ''] = value.split('.');
  if (!/^\d+(?:\.\d+)?$/.test(value) || whole.length > wholeLimit || fraction.length > fractionLimit)
    return undefined;
  return value;
}

function evaluateLine(item: EditorLine) {
  const quantity = canonicalInput(item.quantity, 'quantity');
  const discount = canonicalInput(item.discount, 'discount');
  const unitPrice = canonicalInput(item.unitPrice, 'unitPrice');
  const total = canonicalInput(item.total, 'total');
  if (
    quantity === undefined ||
    discount === undefined ||
    (item.basis === 'price' ? unitPrice === undefined : total === undefined)
  ) {
    return { error: 'Confira os valores e a quantidade.' } as const;
  }
  return priceProposalLine({
    number: item.number,
    description: item.description,
    unit: item.unit,
    basis: item.basis,
    quantity,
    discount,
    unitPrice: unitPrice ?? null,
    total: total ?? null,
  });
}

function formatCents(cents: bigint): string {
  return 'R$ ' + AMOUNT_FORMAT.format(cents / 100n) + ',' + (cents % 100n).toString().padStart(2, '0');
}

export function useProposalItems(initial: () => EditorLine[] = () => [emptyLine('1')]) {
  const [lines, setLines] = useState(initial);
  const [removed, setRemoved] = useState<{ line: EditorLine; position: number } | null>(null);
  const calculations = lines.map(evaluateLine);
  return { lines, setLines, removed, setRemoved, calculations };
}

function QuoteChoice({
  field,
  onChange,
  ...input
}: {
  field: 'unit' | 'quantity';
  id: string;
  'aria-label': string;
  value: string;
  disabled: boolean;
  onKeyDown: React.KeyboardEventHandler<HTMLElement>;
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const numeric = field === 'quantity';
  const options = numeric ? QUANTITIES : UNITS;
  const alignment = numeric ? 'text-right tabular-nums' : '';

  if (typing) {
    return (
      <input
        {...input}
        autoFocus
        inputMode={numeric ? 'decimal' : undefined}
        maxLength={numeric ? 28 : TEXT_LIMITS.unit}
        className={'ui-field w-full border bg-transparent px-2 text-sm ' + alignment}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setTyping(false)}
      />
    );
  }
  return (
    <Select
      {...input}
      className={'font-normal ' + alignment}
      title={input.value}
      onChange={(event) => {
        const value = event.target.value;
        if (value === '__other__') setTyping(true);
        else onChange(value);
      }}
    >
      {!options.includes(input.value) && <option value={input.value}>{input.value}</option>}
      {options.map((option) => (
        <option key={option} value={option}>
          {option.charAt(0).toUpperCase() + option.slice(1)}
        </option>
      ))}
      <option value="__other__">Outra…</option>
    </Select>
  );
}

export function ProposalItemsGrid({
  items,
  quote = false,
  busy,
  markChanged,
  onPriceEdit,
  children,
}: {
  items: ReturnType<typeof useProposalItems>;
  quote?: boolean;
  busy: boolean;
  markChanged: () => void;
  onPriceEdit?: (key: string) => void;
  children?: ReactNode;
}) {
  const idPrefix = useId();
  const { lines, setLines, removed, setRemoved, calculations } = items;
  const total = calculations.reduce((sum, row) => sum + ('cents' in row ? row.cents : 0n), 0n);
  const rowFieldClass = 'ui-field w-full border bg-transparent px-2 text-sm outline-none focus:border-brand-600';
  function editLine(key: string, field: NumericField | TextField, value: string) {
    markChanged();
    if (field === 'unitPrice' || field === 'total') onPriceEdit?.(key);
    setLines((rows) =>
      rows.map((row) =>
        row.key === key
          ? {
              ...row,
              [field]: value,
              basis: field === 'unitPrice' ? 'price' : field === 'total' ? 'total' : row.basis,
            }
          : row,
      ),
    );
  }

  function addLine() {
    if (lines.length >= MAX_PROPOSAL_ITEMS) return;
    markChanged();
    let number = lines.length + 1;
    const existing = new Set(lines.map((line) => line.number));
    while (existing.has(String(number))) number++;
    const line = quote ? emptyQuoteLine(String(number)) : emptyLine(String(number));
    setLines((rows) => [...rows, line]);
    requestAnimationFrame(() => document.getElementById(idPrefix + line.key + '-number')?.focus());
  }

  return (
    <section
      aria-labelledby={idPrefix + '-items'}
      className="min-w-0 rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
        <h2 id={idPrefix + '-items'} className="text-sm font-medium">
          Itens da proposta
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || lines.length >= MAX_PROPOSAL_ITEMS}
            onClick={addLine}
            icon={<Plus size={16} aria-hidden="true" />}
          >
            Adicionar item
          </Button>
          {children}
          {removed && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy || lines.length >= MAX_PROPOSAL_ITEMS}
              onClick={() => {
                setLines((rows) => [
                  ...rows.slice(0, removed.position),
                  removed.line,
                  ...rows.slice(removed.position),
                ]);
                setRemoved(null);
                markChanged();
              }}
            >
              Desfazer remoção
            </Button>
          )}
        </div>
      </div>
      <div
        role="region"
        aria-label="Grade de itens editáveis"
        tabIndex={0}
        className="max-h-[min(60vh,34rem)] min-w-0 overflow-auto border-y border-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 dark:border-slate-700"
      >
        <table
          aria-label="Itens da proposta"
          className={'w-full table-fixed border-collapse text-left ' + (quote ? 'min-w-[820px]' : 'min-w-[740px]')}
        >
          <colgroup>
            {COLUMNS.map(([field, , width]) => (
              <col key={field} className={quote && field === 'unit' ? 'w-40' : width} />
            ))}
            <col className="w-14" />
          </colgroup>
          <thead className="sticky top-0 z-[1] bg-slate-50 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
            <tr>
              {COLUMNS.map(([field, label]) => (
                <th
                  key={field}
                  scope="col"
                  className={`whitespace-nowrap px-2.5 py-2.5 font-medium${field in DECIMALS ? ' text-right' : ''}`}
                >
                  {label}
                </th>
              ))}
              <th scope="col">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((item, index) => {
              const result = calculations[index];
              const resolved = result && 'line' in result ? result.line : undefined;
              return (
                <tr key={item.key} className="border-t border-slate-200 dark:border-slate-700">
                  {COLUMNS.map(([field, label], column) => {
                    const value =
                      field === 'unitPrice' &&
                      item.basis === 'total' &&
                      resolved?.unitPrice !== null &&
                      resolved?.unitPrice !== undefined
                        ? localized(resolved.unitPrice)
                        : field === 'total' && item.basis === 'price'
                          ? localized(resolved?.total ?? null)
                          : item[field];
                    const input = {
                      id: idPrefix + item.key + '-' + field,
                      'aria-label': label + ', linha ' + (index + 1),
                      disabled: busy,
                      value,
                      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
                        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        const next = COLUMNS[column + 1];
                        const nextRow = lines[index + 1];
                        if (next) document.getElementById(idPrefix + item.key + '-' + next[0])?.focus();
                        else if (nextRow) document.getElementById(idPrefix + nextRow.key + '-number')?.focus();
                        else addLine();
                      },
                    };
                    return (
                      <td key={field} className="px-1 py-1 align-top">
                        {field === 'description' ? (
                          <Textarea
                            {...input}
                            rows={1}
                            maxLength={1200}
                            className={rowFieldClass + ' min-h-9 resize-y align-middle !py-1.5'}
                            onChange={(event) => editLine(item.key, field, event.target.value)}
                          />
                        ) : quote && (field === 'unit' || field === 'quantity') ? (
                          <QuoteChoice
                            {...input}
                            field={field}
                            onChange={(next) => editLine(item.key, field, next)}
                          />
                        ) : (
                          <input
                            {...input}
                            inputMode={field in DECIMALS ? 'decimal' : undefined}
                            maxLength={field in TEXT_LIMITS ? TEXT_LIMITS[field as TextField] : 28}
                            className={rowFieldClass + (field in DECIMALS ? ' text-right tabular-nums' : '')}
                            onChange={(event) => editLine(item.key, field, event.target.value)}
                          />
                        )}
                      </td>
                    );
                  })}
                  <td className="px-1 py-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Remover item"
                      aria-label={'Remover item ' + (index + 1)}
                      disabled={busy}
                      onClick={() => {
                        markChanged();
                        setRemoved({ line: item, position: index });
                        setLines((rows) => rows.filter((row) => row.key !== item.key));
                      }}
                      icon={<Trash2 size={15} aria-hidden="true" />}
                    />
                  </td>
                </tr>
              );
            })}
            {!lines.length && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-300">
                  Adicione um item para montar a proposta.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3 px-3 py-2.5 sm:px-4">
        <span className="text-xs text-slate-600 dark:text-slate-300">Total da proposta</span>
        <output className="text-sm tabular-nums" aria-label="Total da proposta">
          {formatCents(total)}
        </output>
      </div>
    </section>
  );
}
