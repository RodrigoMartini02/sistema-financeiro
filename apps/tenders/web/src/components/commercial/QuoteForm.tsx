import { ArrowLeft, Eye } from 'lucide-react';
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@ui/components/button';
import {
  customerKeys,
  getCustomer,
  findCustomers,
  customerLabel,
  type CustomerOption,
  type Customer,
} from '../../services/customers';
import { fetchProposalNotices } from '../../services/proposalDraftService';
import { commercialKey, commercialPost } from '../../services/commercial';
import { listItems, openItem, type EditorNode } from '../documents/studio';
import { getBrasiliaTodayIso } from '../../utils/dates';
import { card, control, Field, Feedback, row } from './Kit';
import { useSheets, sheetKey, sheetLabel } from './Pricing';
import { ProposalItemsGrid, useProposalItems, emptyLine, asEditorLine } from '../ProposalItemsGrid';
import { QuotePdfDialog, reference } from './QuotePdf';
import { quoteIssueProblem } from './quoteDocument';
import type { QuoteInput, QuoteDetail } from './QuoteList';

const QuotePreview = lazy(() => import('./QuotePreview'));

function hasToken(node: EditorNode, key: string): boolean {
  return (
    (node.type === 'documentToken' && node.attrs?.token === key) ||
    !!node.content?.some((child) => hasToken(child, key))
  );
}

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
function CustomerSelect({
  account,
  id,
  current,
  disabled,
  onChange,
}: {
  account: number;
  id?: string;
  current?: Customer;
  disabled?: boolean;
  onChange: (id: string) => void;
}) {
  const customers = useQuery({
    queryKey: [...customerKeys(account), 'select'],
    queryFn: async ({ signal }) => {
      const options: CustomerOption[] = [];
      for (let page = 0; ; page++) {
        const part = await findCustomers('', page, false, signal);
        options.push(...part.slice(0, 20));
        if (part.length <= 20) return options;
      }
    },
    enabled: !disabled,
  });
  const options = customers.data ?? [];
  return (
    <Field label="Cliente">
      <select
        className={control}
        value={id ?? ''}
        required
        disabled={disabled || customers.isLoading}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {customers.isLoading ? 'Carregando…' : options.length ? 'Selecionar cliente' : 'Nenhum cliente ativo'}
        </option>
        {id && !options.some((item) => item.id === id) && (
          <option value={id}>{current ? customerLabel(current) : 'Carregando…'}</option>
        )}
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {customerLabel(item)}
          </option>
        ))}
      </select>
      <Feedback error={customers.error} />
    </Field>
  );
}

export default function QuoteForm({
  account,
  customerId,
  previous,
  children,
}: {
  account: number;
  customerId: string;
  previous?: QuoteDetail;
  children?: ReactNode;
}) {
  // A trava acompanha a cópia aberta no formulário mesmo se a consulta for revalidada.
  const [source] = useState(previous);
  const [form, set] = useState(() =>
    source ? { ...source.snapshot.input, date: getBrasiliaTodayIso() } : emptyQuote(customerId),
  );
  const historical = !!source && source.revision !== source.current;
  const [changed, setChanged] = useState(false);
  const [showPdf, setShowPdf] = useState(false);
  const [problem, setProblem] = useState('');
  function markChanged() {
    setChanged(true);
    setProblem('');
  }
  const patch = (changes: Partial<QuoteInput>) => {
    markChanged();
    set((old) => ({ ...old, ...changes }));
  };
  const customer = useCustomer(account, form.customerId);
  const unit = useCustomer(account, form.unitId);
  const profile = (form.unitId ? unit : customer).data?.profile;
  const invalidUnit = !!unit.data && unit.data.parentId !== form.customerId;
  const population =
    form.population === undefined
      ? (profile?.population ?? customer.data?.profile.population ?? null)
      : form.population;
  const keys = commercialKey(account);
  const notices = useQuery({
    queryKey: ['tenders', 'proposal-notices', account],
    queryFn: ({ signal }) => fetchProposalNotices(signal),
    refetchOnWindowFocus: true,
  });
  const unlistedNotice = form.noticeId && !notices.data?.some((notice) => notice.id === form.noticeId);
  const templates = useQuery({
    queryKey: [...keys, 'templates'],
    queryFn: ({ signal }) => listItems(signal, undefined, 'template'),
  });
  const ref = form.template;
  const selected = ref ? ref.id + '/' + ref.revision : '';
  const model = useQuery({
    queryKey: [...keys, 'template', selected],
    queryFn: () => openItem(ref!.id, ref!.revision),
    enabled: !!ref,
  });
  const template = model.data?.payload.kind === 'template' ? model.data.payload : undefined;
  const hasTable = !!template && hasToken(template.body, 'proposal.items');
  const editor = useProposalItems(() => {
    if (source?.snapshot.input.items) return source.snapshot.input.items.map(asEditorLine);
    if (source)
      return source.snapshot.prices.items.map((item, i) =>
        asEditorLine({
          number: item.number || String(i + 1),
          description: item.description,
          unit: item.billing === 'monthly' ? 'mês' : item.unit,
          quantity:
            item.billing === 'monthly'
              ? String(Number(item.quantity) * source.snapshot.input.months)
              : item.quantity,
          unitPrice: item.unitCents === null ? null : (item.unitCents / 100).toFixed(2),
          discount: String(item.discount / 100),
          total: item.total === null ? null : (item.total / 100).toFixed(2),
          basis: 'price',
        }),
      );
    return [{ ...emptyLine('1'), unit: 'mês', quantity: '12' }];
  });
  const items = editor.calculations.flatMap((result) => ('line' in result ? [result.line] : []));
  const duration = Number(items.find((item) => /^(mês|mes|meses)$/i.test(item.unit.trim()))?.quantity);
  const saving = useRef(false);
  const { date } = form;
  const tables = useSheets(account, date);
  const onlyTable = tables.data?.length === 1 ? tables.data[0] : undefined;
  const tableId = form.tableId || onlyTable?.id || '';
  const version = form.version || onlyTable?.version || 0;
  const key = tableId ? sheetKey({ id: tableId, version }) : '';
  const active = tables.data?.find((table) => sheetKey(table) === key);
  const navigate = useNavigate();
  const { state } = useLocation();
  const client = useQueryClient();
  type Saved = Pick<QuoteDetail, 'id'>;
  const refresh = () => client.invalidateQueries({ queryKey: [...keys, 'quotes'] });
  const save = useMutation({
    mutationFn: () => {
      const input = {
        ...form,
        lines: [],
        items,
        months: Number.isInteger(duration) && duration >= 1 && duration <= 1200 ? duration : form.months,
        tableId,
        version,
        population,
        paperId: template?.letterheadId ?? form.paperId,
        presentation: '',
        object: '',
        payment: '',
        conditions: '',
        salesperson: '',
      };
      return source
        ? commercialPost<Saved>('quotes/' + source.id + '/revisions', {
            input,
            revision: source.revision,
            change: source.change,
          })
        : commercialPost<Saved>('quotes', input);
    },
    onError: () => {
      saving.current = false;
    },
    onSuccess: async (result) => {
      navigate('/orcamentos?id=' + result.id, {
        replace: true,
        state: { fromCustomer: source ? state?.fromCustomer : customerId },
      });
      await refresh();
    },
  });
  const locked = historical || save.isPending;
  const canSave =
    (!source || changed || (!source.pdfId && !!quoteIssueProblem(source))) &&
    !(unlistedNotice && notices.data) &&
    hasTable &&
    !!active &&
    !!customer.data &&
    !customer.data.archived &&
    !invalidUnit &&
    (!form.unitId || (!!unit.data && !unit.data.archived)) &&
    !model.error &&
    !!editor.lines.length;
  const reset = { department: undefined, contactId: undefined, population: undefined };
  const origin = source ? state?.fromCustomer : customerId;
  const back = historical
    ? '/orcamentos?id=' + source.id
    : origin && [customerId, form.unitId].includes(origin)
      ? '/clientes?id=' + origin
      : '/orcamentos';
  return (
    <>
      <form
        className="space-y-5 [&_input]:scroll-mb-40 [&_select]:scroll-mb-40 [&_textarea]:scroll-mb-40"
        onSubmit={(e) => {
          e.preventDefault();
          if (locked || saving.current) return;
          if (canSave) {
            const incomplete = editor.calculations.findIndex(
              (result) =>
                'error' in result ||
                !result.line.description.trim() ||
                !result.line.quantity ||
                !result.line.unitPrice ||
                !result.line.total,
            );
            if (incomplete !== -1) {
              const result = editor.calculations[incomplete];
              setProblem(
                'Item ' +
                  (incomplete + 1) +
                  '. ' +
                  ('error' in result ? result.error : 'Informe descrição, quantidade e valor.'),
              );
              return;
            }
            saving.current = true;
            save.mutate();
          }
        }}
      >
        <header className={row}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            title="Voltar"
            aria-label="Voltar"
            onClick={() => navigate(back, { state })}
          >
            <ArrowLeft size={19} aria-hidden />
          </Button>
          <h1 className="text-[11px] font-bold uppercase tracking-[0.11em] text-[#087281] dark:text-[#66d8d6]">
            {source
              ? 'Orçamento ' + reference(source) + (historical ? ' · Somente leitura' : '')
              : 'Novo orçamento'}
          </h1>
        </header>
        <fieldset disabled={locked} className={card + ' min-w-0'}>
          <div className="grid gap-4 md:grid-cols-3">
            <CustomerSelect
              account={account}
              id={form.customerId}
              current={customer.data}
              disabled={!!previous}
              onChange={(customerId) => patch({ ...reset, customerId, unitId: undefined })}
            />
            <Field label="Modelo">
              <select
                className={control}
                required
                value={selected}
                onChange={(event) => {
                  const match = templates.data?.find((t) => t.id + '/' + t.revision === event.target.value);
                  patch({
                    template: match ? { id: match.id, revision: match.revision } : undefined,
                    title: match?.title || 'Proposta comercial',
                  });
                }}
              >
                <option value="">Selecionar modelo</option>
                {ref && !templates.data?.some((t) => t.id + '/' + t.revision === selected) && (
                  <option value={selected}>
                    {source?.snapshot.template?.title ?? model.data?.title} · r{ref.revision}
                  </option>
                )}
                {templates.data?.map((t) => (
                  <option key={t.id} value={t.id + '/' + t.revision}>
                    {t.title}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Edital (opcional)">
              <select
                className={control}
                value={form.noticeId ?? ''}
                onChange={(event) => patch({ noticeId: Number(event.target.value) || undefined })}
              >
                <option value="">{notices.isLoading ? 'Carregando…' : 'Sem edital'}</option>
                {unlistedNotice && (
                  <option value={form.noticeId} disabled>
                    {source?.snapshot.values['notice.number'] || 'Edital ' + form.noticeId}
                  </option>
                )}
                {notices.data?.length === 0 && <option disabled>Nenhum edital em Vou participar</option>}
                {notices.data?.map((notice) => (
                  <option key={notice.id} value={notice.id}>
                    {[notice.number || 'Edital ' + notice.id, notice.agency].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            </Field>
            {!!tables.data?.length && (tables.data.length > 1 || (key && !active)) && (
              <Field label="Tabela vigente">
                <select
                  className={control}
                  value={key}
                  required
                  onChange={(e) => {
                    const selected = tables.data?.find((t) => sheetKey(t) === e.target.value);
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
            )}
          </div>
          <Feedback
            pending={templates.isLoading || model.isLoading || tables.isLoading}
            error={customer.error || unit.error || templates.error || model.error || tables.error || notices.error}
          />
          {unlistedNotice && notices.data && !historical && (
            <p role="alert">O edital saiu de Vou participar. Escolha outro ou selecione Sem edital para salvar.</p>
          )}
          {templates.data?.length === 0 && (
            <p role="status">Cadastre um modelo em Modelos de documentos com a variável Tabela de itens.</p>
          )}
          {model.data && !hasTable && (
            <p role="alert">Escolha um modelo com a variável Tabela de itens da proposta.</p>
          )}
          {tables.data?.length === 0 && <p role="alert">Não há tabela de preços vigente para esta data.</p>}
          {key && !!tables.data?.length && !active && <p role="alert">Selecione uma tabela vigente.</p>}
          {invalidUnit && <p role="alert">Confira a unidade vinculada ao cliente.</p>}
          {(customer.data?.archived || unit.data?.archived) && (
            <p role="alert">Reative o cadastro arquivado antes de continuar.</p>
          )}
        </fieldset>
        <ProposalItemsGrid items={editor} busy={locked} markChanged={markChanged} />
        <Feedback error={save.error} />
        {problem && (
          <p className="text-red-700 dark:text-red-300" role="alert">
            {problem}
          </p>
        )}
        <div className={row + ' justify-end'}>
          {changed && (!form.customerId || !ref) && (
            <span role="status" className="text-sm">
              {!form.customerId ? 'Selecione o cliente.' : 'Selecione o modelo.'}
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            icon={<Eye size={17} aria-hidden />}
            disabled={!source || changed || save.isPending || (historical && !source.pdfId)}
            onClick={() => setShowPdf(true)}
          >
            Pré-visualizar
          </Button>
          <Button type="submit" disabled={!canSave || locked}>
            {save.isPending ? 'Salvando…' : 'Salvar rascunho'}
          </Button>
        </div>
      </form>
      {showPdf &&
        source &&
        (source.pdfId ? (
          <QuotePdfDialog quote={source} onClose={() => setShowPdf(false)} />
        ) : (
          <Suspense fallback={<Feedback pending />}>
            <QuotePreview
              account={account}
              record={source}
              close={() => setShowPdf(false)}
              finished={async () => {
                await refresh();
                setShowPdf(false);
              }}
            />
          </Suspense>
        ))}
      {!changed && children}
    </>
  );
}
