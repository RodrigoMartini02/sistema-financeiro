import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Textarea } from '@ui/components/form';
import { useSaveTrackingNote } from '../hooks/useNoticeTracking';
import { fetchTrackingHistory } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { TendersApiError } from '../services/tendersApiError';
import { MAX_TRACKING_NOTE_LENGTH, type NoticeDetail, type TrackingHistoryEntry } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { TRACKING_HISTORY_LABELS } from '../utils/labels';
import { LoadError, LoadingBlock } from './LoadStates';

// Aba Acompanhamento do detalhe: status, observação e histórico da conta.

function historyChange(entry: TrackingHistoryEntry): string {
  const next = TRACKING_HISTORY_LABELS[entry.newStatus];
  return entry.previousStatus ? `${TRACKING_HISTORY_LABELS[entry.previousStatus]} → ${next}` : next;
}

function TrackingHistory({ noticeId }: { noticeId: number }) {
  const history = useQuery<TrackingHistoryEntry[], TendersApiError>({
    queryKey: tendersQueryKeys.noticeHistory(noticeId),
    queryFn: () => fetchTrackingHistory(noticeId),
  });

  if (history.isPending) return <LoadingBlock label="Carregando o histórico…" />;
  if (history.isError) {
    return <LoadError message={history.error.message} onRetry={() => void history.refetch()} retrying={history.isFetching} />;
  }
  if (history.data.length === 0) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">Ninguém da conta acompanhou este edital ainda.</p>;
  }
  return (
    <ol className="grid grid-cols-1 gap-2">
      {history.data.map((entry) => (
        <li key={entry.id} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{historyChange(entry)}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {entry.userName ?? 'Usuário removido'} · {formatIsoDateTime(entry.createdAt)}
          </p>
          {entry.note && <p className="mt-1 whitespace-pre-line text-xs text-slate-600 dark:text-slate-300">{entry.note}</p>}
        </li>
      ))}
    </ol>
  );
}

export function NoticeTrackingTab({ notice }: { notice: NoticeDetail }) {
  const save = useSaveTrackingNote();
  const savedStatus = notice.tracking?.status ?? null;
  const savedNote = notice.tracking?.note ?? '';
  const status = savedStatus;
  const [note, setNote] = useState(savedNote);

  // Gravado de novo (aqui ou nas ações rápidas): o formulário acompanha.
  useEffect(() => {
    setNote(savedNote);
  }, [savedNote]);

  const dirty = note.trim() !== savedNote;
  const error = save.error;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!status || !dirty) return;
    save.mutate({ noticeId: notice.id, note: note.trim() });
  };

  return (
    <div className="grid grid-cols-1 gap-5">
      <form onSubmit={submit} className="grid grid-cols-1 gap-3">

        <div className="grid grid-cols-1 gap-1">
          <label htmlFor={`observacao-${notice.id}`} className="text-[11px] font-semibold text-[#64748b] dark:text-slate-400">
            Observação
          </label>
          <Textarea
            id={`observacao-${notice.id}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={MAX_TRACKING_NOTE_LENGTH}
            rows={4}
            disabled={!status || save.isPending}
            placeholder="Ex.: pedir atestado de capacidade técnica; visita técnica até dia 10."
          />
          <p className="text-right text-xs text-slate-600 dark:text-slate-300">
            {note.length.toLocaleString('pt-BR')}/{MAX_TRACKING_NOTE_LENGTH.toLocaleString('pt-BR')}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {error.message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={!status || !dirty || save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar observação'}
          </Button>
          {notice.tracking?.updatedAt && (
            <span className="text-xs text-slate-500 dark:text-slate-400">Atualizado em {formatIsoDateTime(notice.tracking.updatedAt)}</span>
          )}
        </div>
      </form>

      <section aria-labelledby={`historico-${notice.id}`} className="grid grid-cols-1 gap-2">
        <h3 id={`historico-${notice.id}`} className="flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
          <History size={15} aria-hidden="true" />
          Histórico
        </h3>
        <TrackingHistory noticeId={notice.id} />
      </section>
    </div>
  );
}
