import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Dialog } from '@ui/components/dialog';
import { Button } from '@ui/components/button';
import { Select } from '@ui/components/form';
import { fetchProposalDrafts, fetchProposalNotices, fetchProposalDraft } from '../services/proposalDraftService';
import { tendersRequest } from '../services/tendersApi';
import { useTenderAccess } from '../hooks/useTenderAccess';

export function LegacyProposals() {
  const location = useLocation();
  const access = useTenderAccess(true);
  const account = access.data?.account.id;
  // Rascunho de proposta é preparação: com documento obrigatório pendente, a API recusa e o atalho não aparece.
  const documentsComplete = (access.data?.documentsPending ?? 0) === 0;
  const client = useQueryClient(),
    navigate = useNavigate();
  const [open, setOpen] = useState(new URLSearchParams(window.location.search).has('propostas'));
  const [id, select] = useState('');
  const [noticeId, choose] = useState(0);
  const key = ['tenders', 'proposal-drafts', account];
  const drafts = useQuery({ queryKey: key, queryFn: ({ signal }) => fetchProposalDrafts(signal), enabled: !!account && documentsComplete });
  const legacy = drafts.data?.filter((d) => !d.noticeId);
  const notices = useQuery({
    queryKey: ['tenders', 'proposal-notices', account],
    queryFn: ({ signal }) => fetchProposalNotices(signal),
    enabled: open,
  });
  const draft = useQuery({
    queryKey: ['legacy', account, id],
    queryFn: ({ signal }) => fetchProposalDraft(id, signal),
    enabled: !!id && open,
  });
  const save = useMutation({
    mutationFn: () =>
      tendersRequest('/proposal-drafts/' + id + '/notice', {
        method: 'POST',
        body: JSON.stringify({ noticeId, revision: draft.data?.revision }),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: key });
      if (location.pathname === '/documentos') {
        navigate('/documentos?aba=proposta&edital=' + noticeId + '&proposta=' + id);
      } else navigate('/documentos?' + new URLSearchParams({ aba: 'proposta', edital: String(noticeId), proposta: id }));
    },
  });
  if (!documentsComplete || !legacy?.length) return null;
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Propostas sem edital ({legacy.length})
      </Button>
      {open && (
        <Dialog portal open centered title="Vincular proposta" onClose={() => setOpen(false)}>
          <div className="grid gap-3 text-sm">
            <Select aria-label="Proposta" value={id} onChange={(e) => select(e.target.value)}>
              <option value="">Escolher proposta</option>
              {legacy.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </Select>
            {draft.data && (
              <ul className="max-h-52 overflow-auto">
                {draft.data.items.map((item, i) => (
                  <li key={i}>
                    {item.number} · {item.description} · {item.quantity} {item.unit}
                  </li>
                ))}
              </ul>
            )}
            <Select aria-label="Edital" value={noticeId} onChange={(e) => choose(Number(e.target.value))}>
              <option value={0}>Escolher edital em Vou participar</option>
              {notices.data?.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.number} · {n.agency}
                </option>
              ))}
            </Select>
            <p role="alert">{(save.error ?? notices.error ?? draft.error)?.message}</p>
            <Button disabled={!draft.data || !noticeId || save.isPending} onClick={() => save.mutate()}>
              Vincular original e readequada
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
