import { ExternalLink } from 'lucide-react';
import { Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { useToggleFavorite } from '../hooks/useNoticeFavorite';
import { useRemoveTracking, useSaveTracking } from '../hooks/useNoticeTracking';
import { TRACKING_STATUSES, type NoticeListItem, type TrackingStatus } from '../types';
import { TRACKING_STATUS_LABELS } from '../utils/labels';

export function TrackAction({ notice, external = false }: {
  notice: Pick<NoticeListItem, 'id' | 'tracking' | 'isFavorite' | 'pncpLink'>;
  external?: boolean;
}) {
  const save = useSaveTracking();
  const remove = useRemoveTracking();
  const favorite = useToggleFavorite();
  const confirm = useConfirm();
  const current = notice.tracking?.status ?? (notice.isFavorite ? 'INTERESSE' : '');
  const busy = save.isPending || remove.isPending || favorite.isPending;
  const error = save.error ?? remove.error ?? favorite.error;

  async function select(value: string) {
    if (value === current || busy) return;
    if (value === '') {
      if (notice.tracking) {
        const confirmed = await confirm({
          title: 'Remover etapa compartilhada',
          message: 'A observação da equipe é removida junto com a etapa. O histórico permanece disponível.',
          confirmLabel: 'Remover',
          variant: 'danger',
        });
        if (confirmed) remove.mutate(notice.id);
      } else if (notice.isFavorite) {
        favorite.mutate({ noticeId: notice.id, favorite: false });
      }
    } else if (value === 'INTERESSE' && !notice.tracking) {
      favorite.mutate({ noticeId: notice.id, favorite: true });
    } else {
      const status = TRACKING_STATUSES.find((item): item is TrackingStatus => item === value);
      if (status) save.mutate({ noticeId: notice.id, status });
    }
  }

  return (
    <div className="grid gap-1">
      <div className="flex items-center gap-2 [&>div]:min-w-0">
        <Select value={current} onChange={(event) => void select(event.target.value)} disabled={busy} aria-label="Acompanhar edital em Meus editais" className="max-w-full text-xs">
          <option value="">{notice.tracking ? 'Remover etapa compartilhada' : current ? 'Remover interesse' : 'Acompanhar'}</option>
          {TRACKING_STATUSES.map((status) => <option key={status} value={status}>{TRACKING_STATUS_LABELS[status]}</option>)}
        </Select>
        {external && notice.pncpLink && (
          <a href={notice.pncpLink} target="_blank" rel="noopener noreferrer" aria-label="Abrir edital original em nova aba"
            className="shrink-0 rounded-md p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-slate-300 dark:hover:bg-slate-700">
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{error.message}</p>}
    </div>
  );
}
