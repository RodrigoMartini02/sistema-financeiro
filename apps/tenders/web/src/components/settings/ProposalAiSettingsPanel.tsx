import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Button } from '@ui/components/button';
import { useConfirm } from '@ui/context/ConfirmContext';
import { Field, Input, Select } from '@ui/components/form';
import { PROPOSAL_PROVIDERS, PROPOSAL_PROVIDER_NAMES, type ProposalProvider } from '../../../../api/src/services/proposalAnalysisTypes';
import { fetchProposalAiSettings, proposalAiSettingsKey, savePreferredProposalProvider, saveProposalAiKey, testProposalAiKey } from '../../services/proposalDraftService';
import { LoadError, LoadingBlock } from '../LoadStates';

export function ProposalAiSettingsPanel({ accountId }: { accountId: number }) {
  const id = useId();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const queryKey = proposalAiSettingsKey(accountId);
  const settings = useQuery({ queryKey, queryFn: ({ signal }) => fetchProposalAiSettings(signal) });
  const [keys, setKeys] = useState({ openai: '', anthropic: '' });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean } | null>(null);

  function setKey(provider: ProposalProvider, value: string) {
    setKeys((previous) => ({ ...previous, [provider]: value }));
  }

  async function run(operation: () => Promise<unknown>, message: string) {
    setFeedback(null);
    setBusy(true);
    try {
      await operation();
      setFeedback({ message });
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : 'A operação falhou.', error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(provider: ProposalProvider) {
    if (!await confirm({ title: 'Remover chave da ' + PROPOSAL_PROVIDER_NAMES[provider] + '?',
      message: 'A conta precisará cadastrar uma chave para fazer novas análises com esse provedor.',
      confirmLabel: 'Remover chave', variant: 'danger' })) return;
    await run(async () => queryClient.setQueryData(queryKey, await saveProposalAiKey(provider, null)), 'Chave removida.');
  }

  if (settings.isPending) return <LoadingBlock label="Carregando integrações…" />;
  if (settings.isError) return <LoadError message={settings.error.message} retrying={settings.isFetching} onRetry={() => void settings.refetch()} />;
  const { available, configured, preferred } = settings.data;
  if (!available) return <p className="text-sm text-slate-600 dark:text-slate-300">A integração de IA ainda não está disponível neste ambiente.</p>;

  return <div className="grid gap-4 text-sm">
    <p className="text-slate-600 dark:text-slate-400">Cadastre as chaves da empresa para analisar editais. A análise e o teste usam a cota do provedor selecionado.</p>
    {PROPOSAL_PROVIDERS.map((provider) => {
      const registered = configured.includes(provider);
      return <section key={provider} className="grid gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div>{PROPOSAL_PROVIDER_NAMES[provider]} <span className="text-xs text-slate-600 dark:text-slate-300">{registered ? '· Chave cadastrada' : '· Sem chave'}</span></div>
        <Field label={registered ? 'Nova chave de API' : 'Chave de API'} htmlFor={id + provider}>
          <Input id={id + provider} type="password" autoComplete="new-password" maxLength={512} value={keys[provider]}
            placeholder={registered ? '••••••••' : undefined} disabled={busy} onChange={(event) => setKey(provider, event.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={busy || !keys[provider].trim()} onClick={() => {
            const key = keys[provider].trim();
            setKey(provider, '');
            void run(async () => queryClient.setQueryData(queryKey, await saveProposalAiKey(provider, key)), 'Chave salva.');
          }}>Salvar chave</Button>
          {registered && <>
            <Button type="button" variant="secondary" size="sm" disabled={busy}
              onClick={() => void run(() => testProposalAiKey(provider), 'Conexão testada com a ' + PROPOSAL_PROVIDER_NAMES[provider] + '.')}>Testar</Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove(provider)}>Remover chave</Button>
          </>}
        </div>
      </section>;
    })}
    {configured.length > 1 && <Field label="Provedor padrão" htmlFor={id + '-preferred'}>
      <Select id={id + '-preferred'} value={preferred ?? ''} disabled={busy} onChange={(event) => {
        const next = configured.find((provider) => provider === event.target.value);
        if (next) void run(async () => queryClient.setQueryData(queryKey, await savePreferredProposalProvider(next)), 'Provedor padrão salvo.');
      }}>
        {configured.map((provider) => <option key={provider} value={provider}>{PROPOSAL_PROVIDER_NAMES[provider]}</option>)}
      </Select>
    </Field>}
    {busy && <p role="status" className="text-slate-600 dark:text-slate-300">Aguarde…</p>}
    {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}>{feedback.message}</p>}
  </div>;
}
