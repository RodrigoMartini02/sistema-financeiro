import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Field, Input, Select, Textarea } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { MAX_PROPOSAL_ITEMS, priceProposalLine, type ProposalLine } from '../../../api/src/services/proposalPricing';
import { fetchProposalDraft, fetchProposalDrafts, saveProposalDraft, type ProposalDraft } from '../services/proposalDraftService';
import { TendersApiError } from '../services/tendersApiError';
import { LoadError, LoadingBlock } from './LoadStates';

type NumericField = 'quantity' | 'unitPrice' | 'discount' | 'total';
type TextField = 'number' | 'description' | 'unit';
type EditorLine = Omit<ProposalLine, NumericField> & Record<NumericField, string> & { key: string };

const COLUMNS = [
  ['number', 'Item'], ['description', 'Descrição'], ['unit', 'Unidade'], ['quantity', 'Quantidade'],
  ['unitPrice', 'Valor unitário'], ['discount', 'Desconto (%)'], ['total', 'Valor total'],
] as const;
const TEXT_LIMITS = { number: 20, description: 1200, unit: 32 };
const DECIMALS = { quantity: [12, 6], unitPrice: [12, 6], discount: [3, 6], total: [12, 2] } as const;
const AMOUNT_FORMAT = new Intl.NumberFormat('pt-BR');

function emptyLine(number: string): EditorLine {
  return {
    key: crypto.randomUUID(), number, description: '', unit: '',
    quantity: '', unitPrice: '', discount: '', total: '', basis: 'price',
  };
}

function localized(value: string | null): string {
  return (value ?? '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
}

function asEditorLine(item: ProposalLine): EditorLine {
  return {
    ...item, key: crypto.randomUUID(), quantity: localized(item.quantity), unitPrice: localized(item.unitPrice),
    discount: localized(item.discount), total: localized(item.total),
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
  if (!/^\d+(?:\.\d+)?$/.test(value) || whole.length > wholeLimit || fraction.length > fractionLimit) return undefined;
  return value;
}

function evaluateLine(item: EditorLine) {
  const quantity = canonicalInput(item.quantity, 'quantity');
  const discount = canonicalInput(item.discount, 'discount');
  const unitPrice = canonicalInput(item.unitPrice, 'unitPrice');
  const total = canonicalInput(item.total, 'total');
  if (quantity === undefined || discount === undefined || (item.basis === 'price' ? unitPrice === undefined : total === undefined)) {
    return { error: 'Confira os valores e a quantidade.' } as const;
  }
  return priceProposalLine({
    number: item.number, description: item.description, unit: item.unit, basis: item.basis,
    quantity, discount, unitPrice: unitPrice ?? null, total: total ?? null,
  });
}

function formatCents(cents: bigint): string {
  return 'R$ ' + AMOUNT_FORMAT.format(cents / 100n) + ',' + (cents % 100n).toString().padStart(2, '0');
}

export function ProposalDraftsTab({ accountId, active, onContinue }: { accountId: number; active: boolean; onContinue: () => void }) {
  const idPrefix = useId();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const key = ['tenders', 'proposal-drafts', accountId] as const;
  const draftList = useQuery({ queryKey: key, queryFn: ({ signal }) => fetchProposalDrafts(signal), enabled: active });
  const [draftId, setDraftId] = useState<string>(() => crypto.randomUUID());
  const [revision, setRevision] = useState(0);
  const [title, setTitle] = useState('Nova proposta');
  const [lines, setLines] = useState(() => [emptyLine('1')]);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [removed, setRemoved] = useState<{ line: EditorLine; position: number } | null>(null);
  const load = useMutation({ mutationFn: (id: string) => fetchProposalDraft(id) });
  const save = useMutation({ mutationFn: saveProposalDraft });
  const busy = load.isPending || save.isPending;
  const calculations = lines.map(evaluateLine);
  const total = calculations.reduce((sum, row) => sum + ('cents' in row ? row.cents : 0n), 0n);

  function applyDraft(draft: ProposalDraft) {
    setDraftId(draft.id);
    setRevision(draft.revision);
    setTitle(draft.title);
    setLines(draft.items.length ? draft.items.map(asEditorLine) : [emptyLine('1')]);
    setRemoved(null);
    setDirty(false);
    setMessage('');
    setFormError('');
  }

  async function canLeave(): Promise<boolean> {
    return !dirty || await confirm({
      title: 'Descartar alterações?', message: 'O rascunho tem alterações ainda abertas nesta tela.',
      confirmLabel: 'Descartar alterações', variant: 'danger',
    });
  }

  async function openDraft(id: string) {
    if ((!id || id === draftId) && !save.isError) return;
    if (!await canLeave()) return;
    save.reset();
    setMessage('');
    setFormError('');
    load.mutate(id, { onSuccess: applyDraft });
  }

  async function newDraft() {
    if (!await canLeave()) return;
    load.reset();
    save.reset();
    applyDraft({ id: crypto.randomUUID(), revision: 0, title: 'Nova proposta', updatedAt: '', items: [] });
  }

  function markChanged() {
    setDirty(true);
    setMessage('');
    setFormError('');
  }

  function editLine(key: string, field: NumericField | TextField, value: string) {
    markChanged();
    setLines((rows) => rows.map((row) => row.key === key
      ? { ...row, [field]: value, basis: field === 'unitPrice' ? 'price' : field === 'total' ? 'total' : row.basis }
      : row));
  }

  function addLine() {
    if (lines.length >= MAX_PROPOSAL_ITEMS) return;
    markChanged();
    const line = emptyLine(String(lines.length + 1));
    setLines((rows) => [...rows, line]);
    requestAnimationFrame(() => document.getElementById(idPrefix + line.key + '-number')?.focus());
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalid = calculations.findIndex((row) => 'error' in row);
    if (invalid !== -1) {
      const result = calculations[invalid];
      setFormError('Item ' + (invalid + 1) + '. ' + (result && 'error' in result ? result.error : 'Confira a linha.'));
      return;
    }
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const advance = button?.getAttribute('value') === 'continue';
    const items = calculations.flatMap((result) => 'line' in result ? [result.line] : []);
    save.mutate({ id: draftId, title, revision, items }, {
      onSuccess(draft) {
        applyDraft(draft);
        void queryClient.invalidateQueries({ queryKey: key });
        setMessage('Proposta salva.');
        if (advance) onContinue();
      },
    });
  }

  const rowFieldClass = 'h-10 w-full rounded-md border border-transparent bg-transparent px-2 text-sm outline-none hover:border-slate-200 focus:border-brand-600 dark:hover:border-slate-600';
  return (
    <form onSubmit={saveDraft} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-48 flex-1">
          <Field label="Nome da proposta" htmlFor={idPrefix + '-title'}>
            <Input id={idPrefix + '-title'} value={title} maxLength={120} required disabled={busy}
            onChange={(event) => { setTitle(event.target.value); markChanged(); }} />
          </Field>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Minhas propostas" htmlFor={idPrefix + '-saved'}>
            <Select id={idPrefix + '-saved'} value={revision ? draftId : ''} disabled={busy || !draftList.data?.length}
              onChange={(event) => void openDraft(event.target.value)}>
              <option value="">Escolher um rascunho</option>
              {draftList.data?.map((proposal) => <option key={proposal.id} value={proposal.id}>{proposal.title}</option>)}
            </Select>
          </Field>
          <Button type="button" variant="secondary" disabled={busy} icon={<Plus size={16} aria-hidden="true" />} onClick={() => void newDraft()}>
            Nova proposta
          </Button>
        </div>
      </div>
      {draftList.isError && <LoadError message={draftList.error.message} onRetry={() => void draftList.refetch()} retrying={draftList.isFetching} />}
      {load.isPending && <LoadingBlock label="Abrindo proposta…" />}
      {load.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{load.error.message}</p>}
      <div className="min-w-0 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <table aria-label="Itens da proposta" className="w-full min-w-[880px] border-collapse text-left">
          <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
            <tr>{COLUMNS.map(([field, label]) => <th key={field} scope="col" className={field === 'description' ? 'w-[35%] px-3 py-3 font-medium' : 'whitespace-nowrap px-3 py-3 font-medium'}>{label}</th>)}
              <th scope="col" className="w-12"><span className="sr-only">Ações</span></th></tr>
          </thead>
          <tbody>
            {lines.map((item, index) => {
              const result = calculations[index];
              const resolved = result && 'line' in result ? result.line : undefined;
              return (
                <tr key={item.key} className="border-t border-slate-200 dark:border-slate-700">
                  {COLUMNS.map(([field, label], column) => {
                    const value = field === 'unitPrice' && item.basis === 'total' && resolved?.unitPrice !== null && resolved?.unitPrice !== undefined
                      ? localized(resolved.unitPrice) : field === 'total' && item.basis === 'price' ? localized(resolved?.total ?? null) : item[field];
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
                    return <td key={field} className="px-1 py-1 align-top">
                      {field === 'description'
                        ? <Textarea {...input} rows={1} maxLength={1200} className={rowFieldClass + ' min-h-10 resize-y'} onChange={(event) => editLine(item.key, field, event.target.value)} />
                        : <input {...input} inputMode={field in DECIMALS ? 'decimal' : undefined}
                          maxLength={field in TEXT_LIMITS ? TEXT_LIMITS[field as TextField] : 28} className={rowFieldClass}
                          onChange={(event) => editLine(item.key, field, event.target.value)} />}
                    </td>;
                  })}
                  <td className="px-1 py-1">
                    <Button type="button" size="sm" variant="ghost" aria-label={'Remover item ' + (index + 1)} disabled={busy}
                      onClick={() => {
                        markChanged();
                        setRemoved({ line: item, position: index });
                        setLines((rows) => rows.filter((row) => row.key !== item.key));
                      }} icon={<Trash2 size={15} aria-hidden="true" />} />
                  </td>
                </tr>
              );
            })}
            {!lines.length && <tr><td colSpan={8} className="px-4 py-6 text-center text-sm text-slate-500">Adicione um item para montar a proposta.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={busy || lines.length >= MAX_PROPOSAL_ITEMS} onClick={addLine} icon={<Plus size={16} aria-hidden="true" />}>
            Adicionar item
          </Button>
          {removed && <Button type="button" variant="ghost" disabled={busy} onClick={() => {
            setLines((rows) => [...rows.slice(0, removed.position), removed.line, ...rows.slice(removed.position)]);
            setRemoved(null);
            markChanged();
          }}>Desfazer remoção</Button>}
        </div>
        <output className="text-sm tabular-nums" aria-label="Total da proposta">Total da proposta {formatCents(total)}</output>
      </div>
      {(formError || save.error) && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{formError || save.error?.message}</p>}
      {save.error instanceof TendersApiError && save.error.status === 409 && <div><Button type="button" size="sm" variant="secondary" disabled={busy}
        onClick={() => void openDraft(draftId)}>Abrir versão salva</Button></div>}
      {message && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" variant="secondary" disabled={busy}>Salvar proposta</Button>
        <Button type="submit" value="continue" disabled={busy}>{save.isPending ? 'Salvando…' : 'Salvar e continuar'}</Button>
      </div>
    </form>
  );
}
