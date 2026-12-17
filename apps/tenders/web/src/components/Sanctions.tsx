import { useQuery, useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { SanctionOverview } from '../../../api/src/services/sanctions';
import { tendersRequest } from '../services/tendersApi';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { Button } from '@ui/components/button';

export function Sanctions() {
  const [open, setOpen] = useState(new URLSearchParams(window.location.search).get('area') === 'sancoes');
  const access = useTenderAccess(true);
  const query = useQuery({
    queryKey: ['sanctions', access.data?.account.id],
    queryFn: () => tendersRequest<SanctionOverview>('/sanctions'),
    enabled: open && !!access.data,
  });
  const check = useMutation({
    mutationFn: (personId?: number) =>
      tendersRequest('/sanctions/check', { method: 'POST', body: JSON.stringify({ personId }) }),
    onSuccess: () => void query.refetch(),
  });
  const data = query.data;
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="text-sm">
      <summary className="tenders-disclosure font-medium">Consultas de sanções</summary>
      {(check.error || query.error) && <p role="alert">{(check.error ?? query.error)?.message}</p>}
      {data && !data.available && <p>Consulta indisponível. Exibindo registros já consultados.</p>}
      {data &&
        [data.company, ...(data.people ?? [])].map((subject) => (
          <div
            className="my-2 grid gap-2 rounded-lg border p-3 dark:border-slate-700"
            key={'id' in subject ? subject.id : 'company'}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">{subject.name ?? 'Empresa'}</b>
              <Button
                variant="secondary"
                size="sm"
                disabled={!data.available || check.isPending}
                onClick={() => check.mutate('id' in subject ? subject.id : undefined)}
              >
                Consultar
              </Button>
            </div>
            {subject.bases.map((base) => (
              <div key={base.base}>
                {base.base} · {base.status} {base.stale ? ' · Revisar' : ''}
                {base.truncated ? ' · Resultado parcial' : ''}
                {base.records.map((record, i) => (
                  <p key={i}>
                    {[record.organ, record.category, record.startDate, record.endDate, record.process, record.note]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ))}
              </div>
            ))}
          </div>
        ))}
    </details>
  );
}
