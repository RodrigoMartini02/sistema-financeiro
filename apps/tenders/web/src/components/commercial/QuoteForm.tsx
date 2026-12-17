import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { CustomerPicker } from '../CustomerPicker';
import { customerKeys, getCustomer, historyFor, bidLabel } from '../../services/customers';
import { commercialKey, commercialPost } from '../../services/commercial';
import { listItems } from '../documents/studio';
import { getBrasiliaTodayIso } from '../../utils/dates';
import { card, control, Field, grid, Feedback, Heading, row, muted, link, Pager, useSearch } from './Kit';
import { Picker } from './Catalog';
import { currency, useSheets, useSheet, sheetKey, sheetLabel, CountField } from './Pricing';
import { QuoteItems, QuoteTotals } from './QuoteItems';
import { type QuoteInput, type QuoteDetail, type QuotePrices, reference } from './QuoteList';

function emptyQuote(customerId: string): QuoteInput {
  return {
    customerId,
    title: 'Proposta comercial',
    salesperson: '',
    date: getBrasiliaTodayIso(),
    validDays: 60,
    months: 12,
    tableId: '',
    version: 0,
    presentation: '',
    object: '',
    payment: '',
    conditions: '',
    lines: [],
    materialIds: [],
    paperId: 'company',
  };
}
function useCustomer(account: number, id?: string) {
  return useQuery({
    queryKey: [...customerKeys(account), 'detail', id],
    queryFn: ({ signal }) => getCustomer(id!, signal),
    enabled: !!id,
  });
}
function Notices({
  account,
  id,
  current,
  change,
}: {
  account: number;
  id: string;
  current?: number;
  change: (id?: number) => void;
}) {
  const state = useSearch();
  const history = useQuery({
    queryKey: [...customerKeys(account), 'history', id, state.page],
    queryFn: ({ signal }) => historyFor(id, state.page, signal),
  });
  const bids = history.data?.bids ?? [];
  if (!current && !state.page && !bids.length && history.isSuccess) return null;
  return (
    <div>
      <Field label="Edital do cliente (opcional)">
        <select className={control} value={current ?? ''} onChange={(e) => change(Number(e.target.value) || undefined)}>
          <option value="">Sem edital</option>
          {current && !bids.slice(0, 20).some((b) => b.id === current) && (
            <option value={current}>Edital selecionado</option>
          )}
          {bids.slice(0, 20).map((b) => (
            <option key={b.id} value={b.id}>
              {bidLabel(b)}
            </option>
          ))}
        </select>
      </Field>
      <Feedback error={history.error} />
      <Pager state={state} more={bids.length > 20} />
    </div>
  );
}
export default function QuoteForm({
  account,
  customerId,
  previous,
}: {
  account: number;
  customerId: string;
  previous?: QuoteDetail;
}) {
  // A trava acompanha a cópia aberta no formulário mesmo se a consulta for revalidada.
  const [source] = useState(previous);
  const [form, set] = useState(() => source?.snapshot.input ?? emptyQuote(customerId));
  const patch = (changes: Partial<QuoteInput>) => set((old) => ({ ...old, ...changes }));
  const customer = useCustomer(account, form.customerId);
  const unit = useCustomer(account, form.unitId);
  const profile = (form.unitId ? unit : customer).data?.profile;
  const invalidUnit = !!unit.data && unit.data.parentId !== form.customerId;
  const population =
    form.population === undefined
      ? (profile?.population ?? customer.data?.profile.population ?? null)
      : form.population;
  const keys = commercialKey(account);
  const papers = useQuery({
    queryKey: [...keys, 'papers'],
    queryFn: ({ signal }) => listItems(signal, undefined, 'letterhead'),
  });
  const { months, date, lines } = form;
  const tables = useSheets(account, date);
  const onlyTable = tables.data?.length === 1 ? tables.data[0] : undefined;
  const tableId = form.tableId || onlyTable?.id || '';
  const version = form.version || onlyTable?.version || 0;
  const key = tableId ? sheetKey({ id: tableId, version }) : '';
  const active = tables.data?.find((table) => sheetKey(table) === key);
  const sheet = useSheet(account, key);
  const calculation = { tableId, version, months, population, lines };
  const prices = useQuery({
    queryKey: [...keys, 'calculate', calculation],
    queryFn: ({ signal }) => commercialPost<QuotePrices>('quotes/calculate', calculation, 'POST', signal),
    enabled: !!active && !!months && !!lines.length,
    retry: false,
    gcTime: 0,
  });
  const navigate = useNavigate();
  const { state } = useLocation();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      const input = { ...form, tableId, version, population };
      return source
        ? commercialPost<{ id: string }>('quotes/' + source.id + '/revisions', {
            input,
            revision: source.revision,
            change: source.change,
          })
        : commercialPost<{ id: string }>('quotes', input);
    },
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: [...keys, 'quotes'] });
      navigate('/orcamentos?id=' + result.id, {
        replace: true,
        state: source ? state : customerId ? { fromCustomer: customerId } : null,
      });
    },
  });
  const canSave =
    !!customer.data &&
    !customer.data.archived &&
    !invalidUnit &&
    (!form.unitId || (!!unit.data && !unit.data.archived)) &&
    !!active &&
    !!prices.data;
  const reset = { department: undefined, contactId: undefined, population: undefined, noticeId: undefined };
  const suggested = [
    ...new Set(
      lines.flatMap((l) =>
        l.components.flatMap((c) => sheet.data?.products.find((p) => p.id === c.productId)?.materialIds ?? []),
      ),
    ),
  ];
  const combined = [...new Set([...form.materialIds, ...suggested])];
  const [showCustomer, setShowCustomer] = useState(!customerId);
  const [attachments, expandAttachments] = useState(!!form.materialIds.length);
  const pending = prices.data?.items.filter((item) => item.pending).length ?? 0;
  const back = previous ? '/orcamentos?id=' + previous.id : customerId ? '/clientes?id=' + customerId : '/orcamentos';
  return (
    <form
      className="space-y-5 [&_input]:scroll-mb-40 [&_select]:scroll-mb-40 [&_textarea]:scroll-mb-40"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave && !save.isPending) save.mutate();
      }}
    >
      <Heading
        title={source ? 'Nova revisão de ' + reference(source) : 'Novo orçamento'}
        note="Cada salvamento cria uma revisão e preserva as anteriores."
      />
      <section className={card}>
        <h2 className="font-semibold">Destinatário</h2>
        <div className={grid + ' items-end'}>
          {(!showCustomer || previous) && customer.data ? (
            <div className="min-w-0 break-words">
              <p className={muted}>Cliente</p>
              <strong>{customer.data.legalName}</strong>
              {!previous && (
                <button type="button" className={link + ' ml-2'} onClick={() => setShowCustomer(true)}>
                  Trocar
                </button>
              )}
            </div>
          ) : (
            <CustomerPicker
              account={account}
              id={form.customerId}
              disabled={!!previous}
              onChange={(customerId) => {
                patch({ ...reset, customerId, unitId: undefined });
                if (customerId) setShowCustomer(false);
              }}
            />
          )}
          {form.customerId && (
            <CustomerPicker
              key={form.customerId}
              account={account}
              id={form.unitId}
              parentId={form.customerId}
              label="Unidade vinculada (opcional)"
              onChange={(unitId) => patch({ ...reset, unitId: unitId || undefined })}
            />
          )}
          <CountField
            label="Habitantes para o cálculo"
            value={population}
            change={(population) => patch({ population })}
          />
          {!!profile?.departments.length && (
            <Field label="Setor">
              <select
                className={control}
                value={form.department ?? ''}
                onChange={(e) => patch({ department: e.target.value || undefined, contactId: undefined })}
              >
                <option value="">Sem setor</option>
                {profile.departments.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </Field>
          )}
          {!!profile?.contacts.length && (
            <Field label="Contato">
              <select
                className={control}
                value={form.contactId ?? ''}
                onChange={(e) => {
                  const contactId = e.target.value || undefined;
                  const person = profile.contacts.find((person) => person.id === contactId);
                  patch({ contactId, department: person?.department || form.department });
                }}
              >
                <option value="">Sem contato</option>
                {profile.contacts
                  .filter((p) => !form.department || !p.department || p.department === form.department)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.role}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {form.customerId && (
            <Notices
              account={account}
              key={form.unitId || form.customerId}
              id={form.unitId || form.customerId}
              current={form.noticeId}
              change={(noticeId) => patch({ noticeId })}
            />
          )}
        </div>
        {invalidUnit && <p role="alert">Escolha uma unidade cuja entidade principal seja o cliente selecionado.</p>}
        {(customer.data?.archived || unit.data?.archived) && (
          <p role="alert">Reative o cadastro arquivado antes de continuar.</p>
        )}
      </section>
      <section className={card}>
        <h2 className="font-semibold">Condições da oferta</h2>
        <div className={grid}>
          <Field label="Título">
            <input
              className={control}
              required
              maxLength={180}
              value={form.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </Field>
          <Field label="Responsável comercial">
            <input
              className={control}
              required
              maxLength={180}
              value={form.salesperson}
              onChange={(e) => patch({ salesperson: e.target.value })}
            />
          </Field>
          <Field label="Data">
            <input
              className={control}
              type="date"
              required
              value={date}
              onChange={(e) => patch({ date: e.target.value })}
            />
          </Field>
          <CountField
            label="Validade em dias"
            min={1}
            max={3650}
            required
            value={form.validDays || null}
            change={(n) => patch({ validDays: n ?? 0 })}
          />
          <CountField
            label="Duração em meses"
            min={1}
            max={1200}
            required
            value={months || null}
            change={(n) => patch({ months: n ?? 0 })}
          />
          <Field label="Tabela vigente">
            <select
              className={control}
              value={key}
              required
              onChange={(e) => {
                const selected = tables.data?.find((t) => sheetKey(t) === e.target.value);
                if (
                  lines.length &&
                  !window.confirm('A troca da tabela ou versão vai remover as linhas atuais. Continuar?')
                )
                  return;
                patch({
                  tableId: selected?.id ?? '',
                  version: selected?.version ?? 0,
                  lines: [],
                });
              }}
            >
              {!onlyTable && <option value="">Selecione a versão</option>}
              {key && !active && <option value={key}>Versão fora de vigência</option>}
              {tables.data?.map((t) => (
                <option key={sheetKey(t)} value={sheetKey(t)}>
                  {sheetLabel(t)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Feedback
          pending={tables.isLoading || sheet.isLoading}
          error={tables.error || sheet.error}
          empty={!tables.data?.length ? 'Confira a data ou cadastre uma tabela de preços vigente.' : undefined}
        />
        {key && tables.data && !active && <p role="alert">Selecione a versão vigente para a data do orçamento.</p>}
      </section>
      {sheet.data && active && (
        <QuoteItems
          key={key}
          sheet={sheet.data}
          lines={lines}
          change={(lines) => patch({ tableId, version, lines })}
          prices={prices.data}
        />
      )}
      {prices.data && <QuoteTotals prices={prices.data} months={months} compact />}
      <section className={card}>
        <h2 className="font-semibold">Documento comercial</h2>
        <Field label="Timbrado">
          <select className={control} value={form.paperId} onChange={(e) => patch({ paperId: e.target.value })}>
            <option value="company">Empresa</option>
            <option value="none">Sem timbrado</option>
            {papers.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </Field>
        <Feedback error={papers.error} />
        <div className="grid gap-4 md:grid-cols-2">
          {(
            [
              ['object', 'Objeto comercial'],
              ['payment', 'Condições de pagamento'],
            ] as const
          ).map(([field, label]) => (
            <Field key={field} label={label}>
              <textarea
                className={control}
                rows={3}
                required
                maxLength={field === 'payment' ? 4000 : 8000}
                value={form[field]}
                onChange={(e) => patch({ [field]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <details
          className="space-y-3"
          open={!!(source?.snapshot.input.presentation || source?.snapshot.input.conditions)}
        >
          <summary className="tenders-disclosure font-medium">Apresentação e condições adicionais</summary>
          {(
            [
              ['presentation', 'Apresentação da empresa'],
              ['conditions', 'Outras condições'],
            ] as const
          ).map(([field, label]) => (
            <Field key={field} label={label}>
              <textarea
                className={control}
                rows={3}
                maxLength={8000}
                value={form[field]}
                onChange={(e) => patch({ [field]: e.target.value })}
              />
            </Field>
          ))}
        </details>
        <details className="space-y-3" open={attachments} onToggle={(e) => expandAttachments(e.currentTarget.open)}>
          <summary className="tenders-disclosure font-medium">Anexos ({form.materialIds.length})</summary>
          {attachments && (
            <>
              {combined.length > 100 ? (
                <p role="alert">
                  Os vínculos ultrapassam o limite de 100 anexos. Selecione os materiais individualmente.
                </p>
              ) : (
                combined.length > form.materialIds.length && (
                  <button type="button" className={link} onClick={() => patch({ materialIds: combined })}>
                    Adicionar materiais vinculados aos itens
                  </button>
                )
              )}
              <Picker
                account={account}
                kind="materials"
                ids={form.materialIds}
                onChange={(materialIds) => patch({ materialIds })}
                label="Materiais anexos"
              />
              <p className={muted}>Os anexos ficam disponíveis para baixar separadamente. Nenhum envio automático.</p>
            </>
          )}
        </details>
      </section>
      <footer className="sticky bottom-0 z-10 space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-md dark:border-slate-700 dark:bg-slate-800">
        <Feedback error={save.error || prices.error} />
        <div className={row + ' justify-between'}>
          <div aria-live="polite">
            {prices.data ? (
              <strong className="text-base tabular-nums">Total do período · {currency(prices.data.total)}</strong>
            ) : (
              <span className={muted}>
                {prices.isLoading
                  ? 'Calculando…'
                  : !form.customerId
                    ? 'Selecione um cliente.'
                    : !active
                      ? 'Selecione a tabela vigente.'
                      : !lines.length
                        ? 'Adicione produtos ou serviços.'
                        : 'Confira os itens.'}
              </span>
            )}
            {!!pending && (
              <p className="text-amber-800 dark:text-amber-300">
                {pending === 1 ? '1 item pendente' : pending + ' itens pendentes'} · Resolva antes de emitir.
              </p>
            )}
          </div>
          <div className={row}>
            <Link className={link} state={state} to={back}>
              Cancelar
            </Link>
            <Button type="submit" disabled={!canSave || save.isPending}>
              {save.isPending ? 'Salvando…' : previous ? 'Salvar nova revisão' : 'Salvar rascunho'}
            </Button>
          </div>
        </div>
      </footer>
    </form>
  );
}
