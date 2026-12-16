import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Field, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { PROPOSAL_PROVIDER_NAMES, type AnalyzedProposalItem, type ProposalEvidence, type ProposalProvider,
  type ProposalSource } from '../../../api/src/services/proposalAnalysisTypes';
import { useVaultDocuments } from '../hooks/useVault';
import { fetchProposalAiSettings, fetchProposalAnalysis, proposalAiSettingsKey, startProposalAnalysis,
  type ProposalDocument, type ProposalRequirement } from '../services/proposalDraftService';
import { formatIsoDateTime } from '../utils/dates';
import { matchProposalDocuments } from '../utils/proposalDocuments';
import { withSettingsParam } from '../utils/settings';
import { AttachmentPreviewDialog, FilePreviewButton } from './AttachmentPreviewDialog';
import { LoadError } from './LoadStates';

interface Props {
  accountId: number;
  noticeId: number;
  disabled: boolean;
  canConfigureAi: boolean;
  representativeId: number | null;
  referenceDate: string;
  selected: ProposalDocument[];
  onApply: (requirements: ProposalRequirement[], documents: ProposalDocument[], items: AnalyzedProposalItem[]) => void;
}

function Evidence({ evidence, sources, onOpen }: { evidence: ProposalEvidence; sources: ProposalSource[]; onOpen: (source: ProposalSource) => void }) {
  const source = sources.find(({ id }) => id === evidence.source);
  return <div className="text-xs text-slate-600 dark:text-slate-400">
    <div className="flex items-center gap-2">
      <span>{source?.name ?? 'Arquivo oficial'} · Página {evidence.page}{evidence.clause ? ' · ' + evidence.clause : ''}</span>
      {source?.downloadId && <FilePreviewButton filename={source.name} compact onClick={() => onOpen(source)} />}
    </div>
    <blockquote className="break-words">{evidence.excerpt}</blockquote>
    {!evidence.verified && <span>Confira o trecho no arquivo oficial.</span>}
  </div>;
}

export function ProposalAnalysisPanel({
  accountId, noticeId, disabled, canConfigureAi, representativeId, referenceDate, selected, onApply,
}: Props) {
  const id = useId();
  const { search } = useLocation();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<ProposalProvider>();
  const [preview, setPreview] = useState<ProposalSource | null>(null);
  const documents = useVaultDocuments();
  const settings = useQuery({ queryKey: proposalAiSettingsKey(accountId), queryFn: ({ signal }) => fetchProposalAiSettings(signal) });
  const provider = chosen && settings.data?.configured.includes(chosen) ? chosen : settings.data?.preferred;
  const queryKey = ['tenders', 'proposal-analysis', accountId, noticeId, provider] as const;
  const analysis = useQuery({
    queryKey, queryFn: ({ signal }) => fetchProposalAnalysis(noticeId, provider!, signal), enabled: Boolean(provider),
    refetchInterval: (state) => state.state.data?.status === 'running' ? 2_500 : false,
  });
  const start = useMutation({
    mutationFn: (selectedProvider: ProposalProvider) => startProposalAnalysis(noticeId, selectedProvider),
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (data) => queryClient.setQueryData(['tenders', 'proposal-analysis', accountId, noticeId, data.provider], data),
  });
  const result = analysis.data?.result;
  const matches = result ? matchProposalDocuments(result.requirements, documents.data?.items ?? [], selected, referenceDate, representativeId) : [];
  const running = start.isPending || analysis.data?.status === 'running';
  const items = result?.items.filter((item) => !item.differsFromStructured && (!item.evidence || item.evidence.verified)) ?? [];
  const permitted = !disabled && !running && !analysis.isError && !analysis.data?.outdated;

  function apply() {
    if (!result || !permitted) return;
    const requirements: ProposalRequirement[] = [];
    const additions: ProposalDocument[] = [];
    result.requirements.forEach(({ type, maxAgeDays }, index) => {
      const match = matches[index];
      if (!type || !match || match.status === 'Conferir') return;
      requirements.push({ type, maxAgeDays });
      if (match.status === 'Localizado') additions.push(match.document);
    });
    onApply(requirements, additions, items);
  }

  return <fieldset className="grid min-w-0 gap-3 rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-700">
    <legend className="px-1">Análise do edital</legend>
    {settings.isPending && <p role="status" className="text-slate-500">Carregando provedores…</p>}
    {settings.isError && <LoadError message={settings.error.message} onRetry={() => void settings.refetch()} retrying={settings.isFetching} />}
    {settings.data && !provider && <div className="flex flex-wrap items-center gap-2 text-slate-500">
      <span>{settings.data.available ? 'Cadastre uma chave para analisar os anexos.' : 'A análise por IA está indisponível neste ambiente.'}</span>
      {canConfigureAi && settings.data.available && <Link to={{ search: withSettingsParam(search, 'integracoes-ia') }} className="text-brand-700 hover:underline dark:text-brand-300">
        Integrações de IA
      </Link>}
    </div>}
    {provider && <div className="flex flex-wrap items-end gap-2">
      <Field label="Provedor" htmlFor={id + '-provider'}>
        <Select id={id + '-provider'} value={provider} disabled={disabled || start.isPending} onChange={(event) => {
          setChosen(settings.data?.configured.find((value) => value === event.target.value));
          start.reset();
        }}>
          {settings.data?.configured.map((value) => <option key={value} value={value}>{PROPOSAL_PROVIDER_NAMES[value]}</option>)}
        </Select>
      </Field>
      <Button type="button" variant="secondary" size="sm" disabled={disabled || running || analysis.isPending}
        icon={<Sparkles size={16} aria-hidden="true" />} onClick={() => void start.mutate(provider)}>
        {running ? 'Analisando…' : result ? 'Atualizar análise' : 'Analisar edital'}
      </Button>
    </div>}
    {running && <p role="status" className="text-slate-500">Lendo os anexos oficiais. Você pode consultar outro edital enquanto a análise roda.</p>}
    {start.error && <p role="alert" className="text-red-700 dark:text-red-300">{start.error.message}</p>}
    {analysis.isError && <LoadError message={analysis.error.message} onRetry={() => void analysis.refetch()} retrying={analysis.isFetching} />}
    {analysis.data?.error && <p role="alert" className="text-red-700 dark:text-red-300">{analysis.data.error}</p>}
    {result && <>
      {analysis.data?.updatedAt && <p className="text-xs text-slate-500">Última análise {formatIsoDateTime(analysis.data.updatedAt)}</p>}
      {analysis.data?.outdated && <InfoBanner variant="warn">O edital mudou desde a última análise. Atualize para usar as sugestões.</InfoBanner>}
      {result.sourcesChanged && <InfoBanner variant="warn">As fontes mudaram desde a análise anterior. Confira os itens e documentos já selecionados.</InfoBanner>}
      {!result.complete && <InfoBanner variant="warn">A leitura dos anexos está incompleta. Confira o edital antes de usar a lista de exigências.</InfoBanner>}
      {result.sources.length > 0 && <details className="text-xs">
        <summary className="cursor-pointer">Arquivos oficiais ({result.sources.length})</summary>
        <ul className="mt-2 max-h-44 space-y-1 overflow-auto">
          {result.sources.map((source) => <li key={source.id} className="flex items-center gap-2">
            <span>{source.name} · {{ text: 'Lido', visual: 'Leitura visual', partial: 'Leitura parcial', unavailable: 'Não lido' }[source.status]}</span>
            {source.downloadId && <FilePreviewButton filename={source.name} compact onClick={() => setPreview(source)} />}
          </li>)}
        </ul>
      </details>}
      {result.requirements.length > 0 && <ul aria-label="Exigências identificadas" className="max-h-72 divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
        {result.requirements.map((requirement, index) => {
          const match = matches[index];
          return <li key={index} className="grid gap-1 py-2">
            <div className="flex flex-wrap justify-between gap-2">
              <span>{requirement.label}</span><span className="text-xs text-slate-500">{match?.status}</span>
            </div>
            {(match?.status === 'Selecionado' || match?.status === 'Localizado')
              && <span className="text-xs text-slate-600 dark:text-slate-400">{match.document.fileName}</span>}
            {requirement.condition && <span className="text-xs text-amber-800 dark:text-amber-300">{requirement.condition}</span>}
            <Evidence evidence={requirement.evidence} sources={result.sources} onOpen={setPreview} />
          </li>;
        })}
      </ul>}
      {result.items.some(({ evidence }) => evidence) && <details className="text-xs">
        <summary className="cursor-pointer">Evidências dos itens</summary>
        <ul className="mt-2 max-h-44 divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
          {result.items.flatMap((item) => item.evidence ? [<li key={item.number} className="py-2">
            {[('Item ' + item.number), item.description, item.quantity?.toLocaleString('pt-BR'), item.unit].filter(Boolean).join(' · ')}
            {item.differsFromStructured && <p className="text-amber-800 dark:text-amber-300">As fontes divergem. Confira o item na grade.</p>}
            <Evidence evidence={item.evidence} sources={result.sources} onOpen={setPreview} />
          </li>] : [])}
        </ul>
      </details>}
      <div className="flex justify-end">
        <Button type="button" size="sm" variant="secondary" disabled={!permitted || (!items.length && !result.requirements.length)}
          onClick={apply}>Preencher proposta</Button>
      </div>
    </>}
    {preview?.downloadId && <AttachmentPreviewDialog title={preview.name}
      path={`/notices/${noticeId}/files/${preview.downloadId}/download`} onClose={() => setPreview(null)} />}
  </fieldset>;
}
