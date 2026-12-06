import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchNotificationPreferences, NOTIFICATION_CATEGORY_LABELS, saveNotificationPreference } from '../../services/notificationsService';
import { tendersQueryKeys } from '../../services/queryKeys';
import { LoadError, LoadingBlock } from '../LoadStates';

const CHANNELS = [
  { id: 'bell', label: 'Sino' },
  { id: 'email', label: 'E-mail' },
  { id: 'digest', label: 'Resumo diário' },
] as const;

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
        <fieldset key={preference.category} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700" disabled={save.isPending}>
          <legend className="px-1 text-sm font-semibold">{NOTIFICATION_CATEGORY_LABELS[preference.category]}</legend>
          <div className="flex flex-wrap gap-4">
            {CHANNELS.map(({ id, label }) => <label key={id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={preference[id]} onChange={() => save.mutate({ ...preference, [id]: !preference[id] })} />{label}
            </label>)}
          </div>
        </fieldset>
      ))}
      {save.isError && <LoadError message={save.error.message} />}
    </div>
  );
}
