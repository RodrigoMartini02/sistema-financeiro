import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchNotificationPreferences, NOTIFICATION_CATEGORY_LABELS, saveNotificationPreference, type NotificationCategory } from '../../services/notificationsService';
import { tendersQueryKeys } from '../../services/queryKeys';
import { LoadError, LoadingBlock } from '../LoadStates';

const CHANNELS = [
  { id: 'bell', label: 'Sino' },
  { id: 'email', label: 'E-mail' },
  { id: 'digest', label: 'Resumo diário' },
] as const;

const DESCRIPTIONS: Record<NotificationCategory, string> = {
  notices: 'Novos editais que correspondem às suas buscas salvas.',
  competitors: 'Novos contratos dos fornecedores que você acompanha.',
  deadlines: 'Lembretes de encerramento de editais e vencimento de contratos.',
  documents: 'Avisos de validade dos documentos da conta.',
};

export function NotificationPreferences() {
  const client = useQueryClient();
  const preferences = useQuery({ queryKey: tendersQueryKeys.notificationPreferences, queryFn: fetchNotificationPreferences });
  const save = useMutation({
    mutationFn: saveNotificationPreference,
    onSuccess: () => client.invalidateQueries({ queryKey: tendersQueryKeys.notifications }),
  });
  if (preferences.isPending) return <LoadingBlock label="Carregando preferências…" />;
  if (preferences.isError) return <LoadError message={preferences.error.message} onRetry={() => void preferences.refetch()} />;
  return (
    <div className="grid gap-3">
      {preferences.data.map((preference) => (
        <fieldset key={preference.category} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800" disabled={save.isPending}>
          <legend className="sr-only">{NOTIFICATION_CATEGORY_LABELS[preference.category]}</legend>
          <p aria-hidden="true" className="text-sm font-semibold">{NOTIFICATION_CATEGORY_LABELS[preference.category]}</p>
          <p className="mb-1 text-xs text-slate-600 dark:text-slate-300">{DESCRIPTIONS[preference.category]}</p>
          <div className="flex flex-wrap gap-4">
            {CHANNELS.map(({ id, label }) => <label key={id} className="flex min-h-[var(--control-h)] cursor-pointer items-center gap-2 text-sm">
              <input className="h-4 w-4" type="checkbox" checked={preference[id]} onChange={() => save.mutate({ ...preference, [id]: !preference[id] })} />{label}
            </label>)}
          </div>
        </fieldset>
      ))}
      {save.isError && <LoadError message={save.error.message} />}
    </div>
  );
}
