import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchProposalAiSettings, fetchProposalAnalysis, proposalAiSettingsKey, startProposalAnalysis,
} from '../services/proposalDraftService';
import { preparationKey } from './usePreparation';

const POLL_MS = 2_500;

/** A leitura do edital pela IA: se está configurada, em que pé está e como começar. */
export function useNoticeAnalysis(account: number, noticeId: number) {
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: proposalAiSettingsKey(account),
    queryFn: ({ signal }) => fetchProposalAiSettings(signal),
  });
  const provider = settings.data?.preferred ?? settings.data?.configured[0];
  const key = ['tenders', 'proposal-analysis', account, noticeId, provider];
  const analysis = useQuery({
    queryKey: key,
    enabled: !!provider,
    queryFn: ({ signal }) => fetchProposalAnalysis(noticeId, provider!, signal),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? POLL_MS : false),
  });
  const start = useMutation({
    mutationFn: () => startProposalAnalysis(noticeId, provider!),
    onSuccess: (data) => client.setQueryData(key, data),
  });
  const { status, stage, updatedAt, error } = analysis.data ?? {};
  // Quando a leitura muda de estado, a lista pode ter o que receber.
  useEffect(() => {
    if (status && status !== 'idle') void client.invalidateQueries({ queryKey: preparationKey(account, noticeId) });
  }, [status, updatedAt, account, noticeId, client]);

  const running = start.isPending || status === 'running';
  return {
    settled: settings.isSuccess,
    configured: !!provider,
    running,
    stage,
    finishedAt: status === 'ready' ? updatedAt : undefined,
    error: running ? undefined : (start.error ?? analysis.error ?? settings.error)?.message ?? error,
    start: () => start.mutate(),
  };
}
