import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bell, CalendarClock, CalendarSync, Clock, FileClock, FileWarning, Radar, RefreshCw, Sparkles, X, type LucideIcon } from 'lucide-react';
import { Z_SYSTEM_OVERLAY } from '@ui/components/zIndex';
import { LoadError, LoadingBlock, RetainedListNotice } from '../components/LoadStates';
import { Tabs } from '../components/Tabs';
import { Select } from '@ui/components/form';
import { formatMoneyValue } from '../utils/money';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useOpenNotification } from '../hooks/useNotificationActions';
import { useUnreadNotificationsCount } from '../hooks/useUnreadNotificationsCount';
import { fetchNotificationGroup, fetchNotifications, NOTIFICATION_CATEGORY_LABELS } from '../services/notificationsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getUser } from '../services/session';
import { useTenderAccountKey } from '../hooks/useTenderAccess';
import { isTransientTenderReadError, tenderForegroundRetry, type TendersApiError } from '../services/tendersApiError';
import type { Paginated, TenderNotification, TenderNotificationType } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { NOTIFICATION_TYPE_LABELS } from '../utils/labels';

// Sino da barra superior (escopo, seção 9.4): painel lateral à direita com as
// 10 mais recentes, no visual do painel de notificações do app de finanças
// (AppShell). O clique marca como lida e abre o edital ou o contrato; no rodapé,
// "Marcar todas como lidas". O painel vai para o body: a barra superior
// tem desfoque, que prenderia o `fixed` dentro dela.

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

const AMBER_CIRCLE = 'bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:ring-amber-900';
const ROSE_CIRCLE = 'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-900';
const CYAN_CIRCLE = 'bg-cyan-50 text-cyan-600 ring-cyan-100 dark:bg-cyan-950 dark:text-cyan-300 dark:ring-cyan-900';
const TYPE_STYLES: Record<TenderNotificationType, { icon: LucideIcon; circle: string }> = {
  NOVO_EDITAL: { icon: Sparkles, circle: CYAN_CIRCLE },
  EDITAL_ALTERADO: { icon: RefreshCw, circle: AMBER_CIRCLE },
  PRAZO_3D: { icon: Clock, circle: AMBER_CIRCLE },
  PRAZO_1D: { icon: AlertTriangle, circle: ROSE_CIRCLE },
  CONTRATO_VENCE_90D: { icon: CalendarClock, circle: AMBER_CIRCLE },
  CONTRATO_VENCE_30D: { icon: CalendarClock, circle: ROSE_CIRCLE },
  CONTRATO_ALTERADO: { icon: CalendarSync, circle: CYAN_CIRCLE },
  CONTRATO_NOVO_CONCORRENTE: { icon: Radar, circle: CYAN_CIRCLE },
  DOCUMENTO_VENCE_30D: { icon: FileClock, circle: AMBER_CIRCLE },
  DOCUMENTO_VENCE_7D: { icon: FileWarning, circle: ROSE_CIRCLE },
};

const linkClass =
  'rounded font-semibold text-brand-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-brand-300';

function PanelNotification({ notification, onOpen }: { notification: TenderNotification; onOpen: (notification: TenderNotification) => void }) {
  const unread = !notification.readAt;
  const { icon: Icon, circle } = TYPE_STYLES[notification.type];
  const grouped = notification.type === 'CONTRATO_NOVO_CONCORRENTE' && (notification.groupCount ?? 0) > 1;
  const name = notification.context?.supplierName ?? notification.title.replace(/^Novo contrato de /, '');
  const secondary = notification.context
    ? [notification.context.agencyName, notification.context.state, notification.context.value === null ? null : formatMoneyValue(notification.context.value)].filter(Boolean).join(' · ')
    : notification.message;
  return (
    <div
      className={[
        'flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left shadow-sm',
        'border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-900',
      ].join(' ')}
    >
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ${circle}`} aria-hidden="true">
        <Icon size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`line-clamp-2 text-sm text-slate-900 dark:text-white ${unread ? 'font-bold' : 'font-medium'}`}>
          {grouped ? `${name} publicou ${notification.groupCount} contratos novos` : notification.title}
        </span>
        {secondary && (
          <span className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{secondary}</span>
        )}
        <span className="mt-1 block text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
          {NOTIFICATION_TYPE_LABELS[notification.type]} · {formatIsoDateTime(notification.createdAt)}
          {unread && <span className="sr-only"> Não lida.</span>}
        </span>
      </span>
      {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cyan-500" aria-hidden="true" />}
      <button type="button" onClick={() => onOpen(notification)} aria-label={`Ver notificação: ${notification.title}`}
        className={`tenders-control-chip shrink-0 px-2 ${linkClass}`}>Ver</button>
    </div>
  );
}

interface NotificationsBellProps {
  buttonClassName: string;
}

export function NotificationsBell({ buttonClassName }: NotificationsBellProps) {
  const [open, setOpen] = useState(false);
  const { data: unreadCount = 0 } = useUnreadNotificationsCount(open);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const [selectedGroup, setSelectedGroup] = useState<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();
  // Abrir uma notificação navega: o foco fica na página nova.
  const close = useCallback(() => { setSelectedGroup(null); setOpen(false); }, []);
  // Esc, X e clique fora: o foco volta para o sino.
  const dismiss = useCallback(() => {
    setOpen(false);
    setSelectedGroup(null);
    buttonRef.current?.focus();
  }, []);
  const openNotification = useOpenNotification(close);
  const markAll = useMarkAllNotificationsRead();
  const markRead = useMarkNotificationRead();
  const query = new URLSearchParams({ page: String(page), perPage: '15', grouped: 'true', unread: String(tab === 'unread') });
  if (category) query.set('category', category);
  const queryText = query.toString();
  const accountKey = useTenderAccountKey();
  const scope = JSON.stringify([accountKey, getUser()?.id, tab, category]);
  const lastPage = useRef<{ scope: string; data: Paginated<TenderNotification> } | undefined>(undefined);
  const list = useQuery<Paginated<TenderNotification>, TendersApiError>({
    queryKey: [...tendersQueryKeys.notificationList(queryText), scope],
    queryFn: ({ signal }) => fetchNotifications(queryText, signal),
    enabled: open,
    ...tenderForegroundRetry,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[4] === scope ? previous : undefined,
  });
  useEffect(() => {
    if (!open || lastPage.current?.scope !== scope || (list.isError && !isTransientTenderReadError(list.error))) {
      lastPage.current = undefined;
    }
    if (!open || !list.isSuccess || list.isPlaceholderData) return;
    lastPage.current = { scope, data: list.data };
    if (list.data.items.length === 0 && page > 1) setPage(Math.max(1, Math.min(list.data.totalPages, page - 1)));
  }, [open, scope, list.isError, list.error, list.isSuccess, list.isPlaceholderData, list.data, page]);
  const group = useQuery({
    queryKey: tendersQueryKeys.notificationGroup(selectedGroup),
    queryFn: () => fetchNotificationGroup(selectedGroup!),
    enabled: open && selectedGroup !== null,
  });

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusables = panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, dismiss]);

  const unreadLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const transient = isTransientTenderReadError(list.error);
  const previous = lastPage.current?.scope === scope ? lastPage.current.data : undefined;
  const shownPage = list.isError ? (transient ? list.data ?? previous : undefined) : list.data;
  const items = shownPage?.items ?? [];

  let body;
  if (selectedGroup !== null) {
    body = (
      <div className="grid gap-3">
        <button type="button" className={`${linkClass} justify-self-start text-sm`} onClick={() => setSelectedGroup(null)}>← Voltar às notificações</button>
        {group.isPending && <LoadingBlock label="Carregando os avisos do grupo…" />}
        {group.isError && <LoadError message={group.error.message} onRetry={() => void group.refetch()} />}
        {group.data?.map((notification) => <PanelNotification key={notification.id} notification={notification} onOpen={openNotification} />)}
      </div>
    );
  } else if (list.isPending) {
    body = <LoadingBlock label="Carregando notificações…" />;
  } else if (list.isError && !shownPage) {
    body = <LoadError message={list.error.message} onRetry={() => void list.refetch()} retrying={list.isFetching} />;
  } else if (items.length === 0) {
    body = (
      <div className="rounded-2xl border border-cyan-100 bg-cyan-50 px-4 py-10 text-center text-sm text-slate-600 dark:border-cyan-900 dark:bg-cyan-950 dark:text-cyan-100">
        <Bell size={30} className="mx-auto mb-3 text-cyan-500" aria-hidden="true" />
        <p className="font-semibold">Nenhuma notificação.</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-cyan-100/70">
          Elas aparecem quando um edital novo bate com uma busca salva com Notificar ligado.
        </p>
      </div>
    );
  } else {
    body = (
      <ul className="grid gap-2">
        {items.map((notification) => (
          <li key={notification.id}>
            <PanelNotification notification={notification} onOpen={(item) => {
              if (item.type === 'CONTRATO_NOVO_CONCORRENTE' && (item.groupCount ?? 0) > 1) {
                setSelectedGroup(item.id);
                if (!item.readAt) markRead.mutate({ id: item.id, grouped: true });
              } else openNotification(item);
            }} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unreadCount > 0 ? `Notificações (${unreadCount} não lidas)` : 'Notificações'}
        className={buttonClassName}
      >
        <span className="relative inline-flex">
          <Bell size={16} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="pointer-events-none absolute -right-2 -top-2 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-rose-500 px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-[#0D2E3C]">
              {unreadLabel}
            </span>
          )}
        </span>
      </button>

      {open &&
        createPortal(
          <>
            <div className={`fixed inset-0 bg-slate-950/15 backdrop-blur-[1px] ${Z_SYSTEM_OVERLAY}`} onClick={dismiss} aria-hidden="true" />
            <aside
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              className={`tenders-controls fixed inset-y-0 right-0 flex w-[min(100vw,410px)] flex-col border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/25 dark:border-slate-800 dark:bg-slate-950 ${Z_SYSTEM_OVERLAY}`}
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-5 dark:border-slate-800">
                <div>
                  <p id={titleId} className="text-base font-bold text-slate-950 dark:text-white">
                    Notificações
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Editais, contratos, prazos e documentos</p>
                </div>
                <button
                  type="button"
                  onClick={dismiss}
                  aria-label="Fechar notificações"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:hover:bg-slate-900 dark:hover:text-white"
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>

              <div className="grid gap-2 px-5 pt-3">
                <Tabs tabs={[{ id: 'all', label: 'Todas' }, { id: 'unread', label: 'Não lidas' }]} active={tab} label="Leitura das notificações"
                  idPrefix="notification-filter" onChange={(next) => { setTab(next); setPage(1); setSelectedGroup(null); }} />
                <Select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); setSelectedGroup(null); }} aria-label="Tipo de notificação">
                  <option value="">Todos os tipos</option>
                  {Object.entries(NOTIFICATION_CATEGORY_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </Select>
              </div>
              <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-3" role="tabpanel" id={`notification-filter-panel-${tab}`}>
                {selectedGroup === null && transient && shownPage && <RetainedListNotice message="Não foi possível atualizar as notificações."
                  onRetry={() => void list.refetch()} retrying={list.isFetching} />}
                {body}
                {selectedGroup === null && (page > 1 || (shownPage?.totalPages ?? 0) > page) && <nav aria-label="Páginas das notificações" className="mt-4 flex justify-between text-xs">
                  <button type="button" className={linkClass} disabled={page === 1 || list.isFetching} onClick={() => setPage(page - 1)}>Anterior</button>
                  <button type="button" className={linkClass} disabled={list.isFetching || shownPage?.page !== page || shownPage.totalPages <= page} onClick={() => setPage(page + 1)}>Próxima</button>
                </nav>}
              </div>

              {markAll.error && (
                <p role="alert" className="px-5 pb-2 text-xs font-medium text-red-600 dark:text-red-400">
                  {markAll.error.message}
                </p>
              )}
              <div className="flex items-center border-t border-slate-100 px-5 py-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => markAll.mutate()}
                  disabled={unreadCount === 0 || markAll.isPending}
                  className={`${linkClass} text-xs disabled:pointer-events-none disabled:opacity-40`}
                >
                  Marcar todas como lidas
                </button>
              </div>
            </aside>
          </>,
          document.body,
        )}
    </>
  );
}
