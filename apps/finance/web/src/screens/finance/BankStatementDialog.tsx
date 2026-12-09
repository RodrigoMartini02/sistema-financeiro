import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, Plus, RefreshCw } from 'lucide-react';
import { IsoDateField } from '@ui/components/DateField';
import { Dialog } from '@ui/components/dialog';
import { fieldInputStyle, neutralOutlineButtonStyle, saveButtonStyle } from '@ui/components/dialogFormTokens';
import { getLocalTodayIso } from '@ui/utils/date';
import { groupSelectableCategories } from '../../utils/categorySuggestions';
import { fetchCategorias } from '../../services/configService';
import { fetchClassificacoesReceita } from '../../services/incomeClassificationsService';
import { invalidateExpenseQueries, invalidateIncomeQueries, queryKeys } from '../../services/queryKeys';
import type { OpcaoCatalogo } from '../../types/config';
import {
  addBankConnection, deleteBankRule, getBankCandidates, getBankConnections, getBankingAvailability, getBankMovements,
  getBankRules, previewBankConnection, reviewBankMovement, updateBankConnection,
  type BankConnection, type BankConnectionAction, type BankMovement, type BankReviewInput,
} from '../../services/bankingService';
import { formatCurrency, formatDate } from '@ui/utils/formatters';

const statuses: Record<BankConnection['status'], string> = {
  waiting: 'Aguardando sincronização',
  active: 'Conectada',
  action_required: 'Renove a autorização no Meu Pluggy',
  error: 'Falha na sincronização',
  paused: 'Importação pausada',
};

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});

function bankDateTime(value: string | null) {
  if (!value) return '—';
  const parsed = new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  return Number.isNaN(parsed.getTime()) ? '—' : dateTime.format(parsed);
}

function movementStatus(movement: BankMovement) {
  if (movement.needsRecheck) return 'Revisão necessária';
  if (movement.bankStatus === 'removed') return 'Removida pelo banco';
  if (movement.bankStatus === 'pending') return 'Pendente no banco';
  if (movement.resolution === 'linked') return 'Conciliada';
  if (movement.resolution === 'transfer') return 'Transferência própria';
  if (movement.resolution === 'ignored') return 'Ignorada';
  return 'Para conciliar';
}

function ErrorMessage({ error }: { error: Error | null }) {
  return error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error.message}</p>;
}

interface ConnectFormProps {
  accountId: number;
  existing: BankConnection | null;
  onCancel: () => void;
  onSaved: (id: number) => void;
}

function ConnectForm({ accountId, existing, onCancel, onSaved }: ConnectFormProps) {
  const [itemId, setItemId] = useState('');
  const [externalAccount, setExternalAccount] = useState('');
  const [startDate, setStartDate] = useState(existing?.startDate ?? getLocalTodayIso());
  const preview = useMutation({
    mutationFn: (item: string) => previewBankConnection(accountId, item),
    onSuccess: (accounts) => setExternalAccount(accounts.length === 1 ? accounts[0].id : ''),
  });
  const save = useMutation({
    mutationFn: () => addBankConnection(accountId, {
      itemId: itemId.trim(), bankAccountId: externalAccount, startDate, reconnectId: existing?.id,
    }),
    onSuccess: (connection) => onSaved(connection.id),
  });
  const busy = preview.isPending || save.isPending;
  return (
    <section className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-600">
      <h3 className="text-sm font-semibold">{existing ? 'Reconectar ' + existing.label : 'Adicionar conta bancária'}</h3>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Autorize o banco no Meu Pluggy e copie o identificador (Item ID) da conexão no painel da Pluggy.
        {existing ? ' Selecione a mesma conta bancária para preservar o histórico.' : ''}
      </p>
      <a href="https://meu.pluggy.ai/api-guide" target="_blank" rel="noreferrer" className="w-fit text-sm font-medium text-sky-700 underline dark:text-sky-300">
        Guia para obter o Item ID
      </a>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-[15rem] flex-1 gap-1 text-sm">
          Item ID
          <input style={fieldInputStyle} value={itemId} disabled={busy} autoComplete="off" spellCheck={false}
            onChange={(event) => { setItemId(event.target.value); setExternalAccount(''); preview.reset(); save.reset(); }} />
        </label>
        <button type="button" style={neutralOutlineButtonStyle} disabled={busy || !itemId.trim()}
          onClick={() => preview.mutate(itemId.trim())}>
          {preview.isPending ? 'Buscando…' : 'Buscar contas'}
        </button>
      </div>
      {preview.data && preview.data.length === 0 && <p role="status" className="text-sm">Nenhuma conta corrente em reais disponível nesta conexão.</p>}
      {preview.data && preview.data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            Conta bancária
            <select style={fieldInputStyle} value={externalAccount} disabled={busy}
              onChange={(event) => setExternalAccount(event.target.value)}>
              <option value="">Selecione</option>
              {preview.data.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
            </select>
          </label>
          {existing === null && (
            <label className="grid gap-1 text-sm">
              Importar extrato desde
              <IsoDateField value={startDate} onChange={setStartDate} label="Data inicial do extrato" inputStyle={fieldInputStyle} required />
            </label>
          )}
        </div>
      )}
      <ErrorMessage error={preview.error ?? save.error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" style={saveButtonStyle} disabled={busy || !externalAccount || !startDate} onClick={() => save.mutate()}>
          {save.isPending ? 'Vinculando…' : 'Vincular conta'}
        </button>
        <button type="button" style={neutralOutlineButtonStyle} disabled={busy} onClick={onCancel}>Cancelar</button>
      </div>
    </section>
  );
}

interface ReviewProps {
  accountId: number;
  connectionId: number;
  movement: BankMovement;
  onDone: () => void;
}

function MovementReview({ accountId, connectionId, movement, onDone }: ReviewProps) {
  const [categoryId, setCategoryId] = useState('');
  const [entryId, setEntryId] = useState('');
  const [remember, setRemember] = useState(false);
  const credit = movement.direction === 'credit';
  const mayPost = movement.resolution === 'review' && movement.bankStatus === 'posted';
  const categories = useQuery<OpcaoCatalogo[]>({
    queryKey: credit ? queryKeys.classificacoesReceita(accountId) : queryKeys.categorias(accountId),
    queryFn: () => credit ? fetchClassificacoesReceita(accountId) : fetchCategorias(accountId),
    enabled: mayPost,
  });
  const candidates = useQuery({
    queryKey: ['banking', accountId, connectionId, 'candidates', movement.id],
    queryFn: () => getBankCandidates(accountId, connectionId, movement.id),
    enabled: mayPost,
    staleTime: 0,
  });
  const review = useMutation({
    mutationFn: (input: BankReviewInput) => reviewBankMovement(accountId, connectionId, movement.id, input),
    onSuccess: onDone,
  });
  const eligible = (candidates.data ?? []).filter((candidate) => candidate.eligible && candidate.amount === movement.amount);
  const options = groupSelectableCategories((categories.data ?? []).filter((item) => !item.is_system));
  return (
    <div className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-900/70">
      {movement.needsRecheck && (
        <p className="text-sm">
          {movement.resolution === 'review'
            ? 'Pode haver uma movimentação equivalente no histórico. Confira antes de criar um lançamento.'
            : 'O banco alterou esta movimentação depois da conciliação. Confira o lançamento antes de concluir a revisão.'}
        </p>
      )}
      {movement.kind === 'review' && movement.resolution === 'review' && (
        <p className="text-sm">Confira se a movimentação é transferência, estorno ou pagamento de fatura.</p>
      )}
      {mayPost && eligible.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-[14rem] flex-1 gap-1 text-sm">
            Lançamento existente
            <select style={fieldInputStyle} value={entryId} onChange={(event) => setEntryId(event.target.value)}>
              <option value="">Selecione</option>
              {eligible.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {formatDate(entry.date)} · {entry.description} · {entry.settled ? 'Já baixado' : 'Em aberto'}
                </option>
              ))}
            </select>
          </label>
          <button type="button" style={neutralOutlineButtonStyle} disabled={!entryId || review.isPending}
            onClick={() => review.mutate({ action: 'link', entryId: Number(entryId) })}>Conciliar</button>
        </div>
      )}
      {mayPost && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-[14rem] flex-1 gap-1 text-sm">
              Categoria do novo lançamento
              <select style={fieldInputStyle} value={categoryId} disabled={categories.isPending}
                onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">Selecione</option>
                {options.map((group) => group.parent
                  ? <optgroup key={group.parent.id} label={group.parent.nome}>
                      {group.items.map((category) => <option key={category.id} value={category.id}>{category.nome}</option>)}
                    </optgroup>
                  : group.items.map((category) => <option key={category.id} value={category.id}>{category.nome}</option>))}
              </select>
            </label>
            <button type="button" style={saveButtonStyle} disabled={!categoryId || review.isPending || candidates.isPending || candidates.isError}
              onClick={() => review.mutate({ action: 'create', categoryId: Number(categoryId), remember })}>
              {credit ? 'Criar receita' : 'Criar despesa'}
            </button>
          </div>
          {movement.kind === 'ordinary' && (
            <label className="flex w-fit items-center gap-2 text-sm">
              <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
              Usar a categoria nas próximas movimentações com esta descrição
            </label>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {mayPost && (
          <button type="button" style={neutralOutlineButtonStyle} disabled={review.isPending}
            onClick={() => review.mutate({ action: 'transfer' })}>Marcar transferência própria</button>
        )}
        {movement.resolution === 'review' && (
          <button type="button" style={neutralOutlineButtonStyle} disabled={review.isPending}
            onClick={() => review.mutate({ action: 'ignore' })}>Ignorar</button>
        )}
        {movement.needsRecheck && movement.resolution !== 'review' && (
          <button type="button" style={neutralOutlineButtonStyle} disabled={review.isPending}
            onClick={() => review.mutate({ action: 'acknowledge' })}>Concluir revisão</button>
        )}
      </div>
      <ErrorMessage error={review.error ?? categories.error ?? candidates.error} />
    </div>
  );
}

function BankStatementDialog({ accountId, onClose }: { accountId: number; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [connectionId, setConnectionId] = useState<number | undefined>();
  const [connectionForm, setConnectionForm] = useState<BankConnection | null | undefined>();
  const [page, setPage] = useState(1);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [reviewing, setReviewing] = useState<number>();
  const [showRules, setShowRules] = useState(false);
  const connections = useQuery({
    queryKey: ['banking', accountId, 'connections'],
    queryFn: () => getBankConnections(accountId),
    refetchInterval: 8000,
  });
  const selected = connections.data?.find((connection) => connection.id === connectionId) ?? connections.data?.[0];
  const selectedId = selected?.id;
  const movements = useQuery({
    queryKey: ['banking', accountId, selectedId, 'movements', page, reviewOnly],
    queryFn: () => getBankMovements(accountId, selectedId!, page, reviewOnly),
    enabled: !!selectedId,
    refetchInterval: reviewing ? false : 8000,
  });
  const rules = useQuery({
    queryKey: ['banking', accountId, selectedId, 'rules'],
    queryFn: () => getBankRules(accountId, selectedId!),
    enabled: !!selectedId && showRules,
  });

  function refreshBalances() {
    invalidateExpenseQueries(queryClient);
    invalidateIncomeQueries(queryClient);
  }

  useEffect(() => {
    if (selected?.lastSyncAt) {
      invalidateExpenseQueries(queryClient);
      invalidateIncomeQueries(queryClient);
    }
  }, [selected?.lastSyncAt, queryClient]);

  function refreshStatement() {
    void queryClient.invalidateQueries({ queryKey: ['banking', accountId] });
  }

  const update = useMutation({
    mutationFn: ({ id, input }: { id: number; input: BankConnectionAction }) => updateBankConnection(accountId, id, input),
    onSuccess: refreshStatement,
  });
  const removeRule = useMutation({
    mutationFn: ({ id, ruleId }: { id: number; ruleId: number }) => deleteBankRule(accountId, id, ruleId),
    onSuccess: refreshStatement,
  });

  function selectConnection(id: number) {
    setConnectionId(id);
    setPage(1);
    setReviewing(undefined);
    setShowRules(false);
    update.reset();
    removeRule.reset();
  }

  return (
    <Dialog open title="Extrato bancário" onClose={onClose} size="lg">
      <div className="grid gap-4 p-4 text-slate-900 sm:p-6 dark:text-slate-100">
        <div className="flex flex-wrap items-end justify-between gap-2">
          {selected && (
            <label className="grid min-w-[14rem] gap-1 text-sm">
              Conta bancária
              <select style={fieldInputStyle} value={selected.id} disabled={connectionForm !== undefined}
                onChange={(event) => selectConnection(Number(event.target.value))}>
                {connections.data?.map((connection) => <option key={connection.id} value={connection.id}>{connection.label}</option>)}
              </select>
            </label>
          )}
          {connectionForm === undefined && (
            <button type="button" style={neutralOutlineButtonStyle} onClick={() => setConnectionForm(null)}>
              <Plus size={15} /> Adicionar conta
            </button>
          )}
        </div>
        {connections.isPending && <p role="status" className="text-sm">Carregando contas…</p>}
        {connections.data?.length === 0 && connectionForm === undefined && <p className="text-sm">Nenhuma conta vinculada.</p>}
        <ErrorMessage error={connections.error} />
        {connectionForm !== undefined && (
          <ConnectForm key={connectionForm?.id ?? 'new'} accountId={accountId} existing={connectionForm}
            onCancel={() => setConnectionForm(undefined)} onSaved={(id) => {
              selectConnection(id);
              setConnectionForm(undefined);
              refreshStatement();
            }} />
        )}
        {selected && connectionForm === undefined && (
          <>
            <section className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-600">
              <div className="grid gap-2 text-sm sm:grid-cols-3">
                <p><strong className="block">Status</strong>{statuses[selected.status]}</p>
                <p><strong className="block">Última leitura do extrato</strong>{bankDateTime(selected.lastSyncAt)}</p>
                <p><strong className="block">Autorização até</strong>{bankDateTime(selected.consentExpiresAt)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selected.status !== 'paused' && selected.status !== 'action_required' && (
                  <button type="button" style={neutralOutlineButtonStyle} disabled={update.isPending}
                    onClick={() => update.mutate({ id: selected.id, input: { action: 'sync' } })}>
                    <RefreshCw size={14} /> Ler extrato novamente
                  </button>
                )}
                {selected.status !== 'paused' && (
                  <button type="button" style={neutralOutlineButtonStyle} disabled={update.isPending}
                    onClick={() => update.mutate({ id: selected.id, input: { action: 'pause' } })}>Pausar</button>
                )}
                <button type="button" style={neutralOutlineButtonStyle} onClick={() => setConnectionForm(selected)}>Reconectar</button>
                <button type="button" style={neutralOutlineButtonStyle} onClick={() => setShowRules(!showRules)}>
                  {showRules ? 'Ocultar regras' : 'Ver regras'}
                </button>
              </div>
              <label className="flex w-fit items-center gap-2 text-sm">
                <input type="checkbox" checked={selected.autoReconcile}
                  disabled={update.isPending || (!selected.autoReconcile && (selected.status !== 'active' || !selected.lastSyncAt))}
                  onChange={(event) => update.mutate({ id: selected.id, input: { action: 'auto', enabled: event.target.checked } })} />
                Conciliar novas movimentações automaticamente
              </label>
              <ErrorMessage error={update.error} />
              {update.isSuccess && update.variables?.input.action === 'sync' && (
                <p role="status" className="text-sm">Leitura solicitada. O Meu Pluggy atualiza a origem a cada 24 horas.</p>
              )}
              {showRules && (
                <div className="grid gap-2 border-t border-slate-200 pt-3 dark:border-slate-600">
                  {rules.isPending && <p role="status" className="text-sm">Carregando regras…</p>}
                  {rules.data?.length === 0 && <p className="text-sm">Nenhuma regra cadastrada.</p>}
                  {rules.data?.map((rule) => (
                    <div key={rule.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{rule.direction === 'credit' ? 'Entrada' : 'Saída'} · {rule.description}</span>
                      <button type="button" style={neutralOutlineButtonStyle} disabled={removeRule.isPending}
                        onClick={() => removeRule.mutate({ id: selected.id, ruleId: rule.id })}>Remover regra</button>
                    </div>
                  ))}
                  <ErrorMessage error={rules.error ?? removeRule.error} />
                </div>
              )}
            </section>
            <label className="flex w-fit items-center gap-2 text-sm">
              <input type="checkbox" checked={reviewOnly}
                onChange={(event) => { setReviewOnly(event.target.checked); setPage(1); setReviewing(undefined); }} />
              Só movimentações para revisão
            </label>
            {movements.isPending && <p role="status" className="text-sm">Carregando extrato…</p>}
            {movements.data?.rows.length === 0 && <p className="text-sm">Nenhuma movimentação nesta página.</p>}
            <ErrorMessage error={movements.error} />
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-600 dark:border-slate-600">
              {movements.data?.rows.map((movement) => {
                const canReview = movement.needsRecheck || (movement.resolution === 'review' && movement.bankStatus !== 'removed');
                return (
                  <li key={movement.id} className="grid gap-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{movement.description}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{formatDate(movement.date)} · {movementStatus(movement)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="whitespace-nowrap text-sm font-semibold">
                          {movement.direction === 'credit' ? '+' : '−'} {formatCurrency(Number(movement.amount))}
                        </span>
                        {canReview && (
                          <button type="button" style={neutralOutlineButtonStyle} aria-expanded={reviewing === movement.id}
                            onClick={() => setReviewing(reviewing === movement.id ? undefined : movement.id)}>
                            {reviewing === movement.id ? 'Fechar revisão' : 'Revisar'}
                          </button>
                        )}
                      </div>
                    </div>
                    {canReview && reviewing === movement.id && (
                      <MovementReview key={movement.id} accountId={accountId} connectionId={selected.id} movement={movement}
                        onDone={() => { setReviewing(undefined); refreshStatement(); refreshBalances(); }} />
                    )}
                  </li>
                );
              })}
            </ul>
            {(page > 1 || movements.data?.hasMore) && (
              <div className="flex items-center justify-between gap-2">
                <button type="button" style={neutralOutlineButtonStyle} disabled={page <= 1}
                  onClick={() => { setPage(page - 1); setReviewing(undefined); }}>Anterior</button>
                <span className="text-sm">Página {page}</span>
                <button type="button" style={neutralOutlineButtonStyle} disabled={!movements.data?.hasMore}
                  onClick={() => { setPage(page + 1); setReviewing(undefined); }}>Próxima</button>
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

export function BankStatementButton({ accountId }: { accountId: number }) {
  const [open, setOpen] = useState(false);
  const availability = useQuery({
    queryKey: ['banking-availability', accountId],
    queryFn: () => getBankingAvailability(accountId),
    retry: false,
    staleTime: 60_000,
  });
  if (!availability.data?.enabled) return null;
  return (
    <>
      <button type="button" style={neutralOutlineButtonStyle} onClick={() => setOpen(true)}>
        <Landmark size={15} /> Extrato bancário
      </button>
      {open && <BankStatementDialog accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}
