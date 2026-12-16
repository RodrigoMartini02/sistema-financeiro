import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Select } from '@ui/components/form';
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
      <span className="min-w-0 break-words">{source?.name ?? 'Arquivo oficial'} · Página {evidence.page}{evidence.clause ? ' · ' + evidence.clause : ''}</span>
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
  const evidenceItems = result?.items.filter((item) => item.evidence) ?? [];
  const hasEvidenceDetails = Boolean(result?.sources.length || evidenceItems.length);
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

  return <section aria-labelledby={id + '-heading'} className="grid min-w-0 gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm sm:px-4 dark:border-slate-700 dark:bg-slate-800">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id={id + '-heading'} className="text-sm font-medium">Análise do edital</h2>
        {settings.isPending && <p role="status" className="text-xs text-slate-500">Carregando provedores…</p>}
        {settings.data && !provider && <p className="text-xs text-slate-500">
          {settings.data.available ? 'Cadastre uma chave para analisar os anexos.' : 'A análise por IA está indisponível neste ambiente.'}
        </p>}
        {result && analysis.data?.updatedAt && <p className="text-xs text-slate-500">
          Última análise {formatIsoDateTime(analysis.data.updatedAt)}
        </p>}
      </div>
      {canConfigureAi && settings.data?.available && !provider && <Link to={{ search: withSettingsParam(search, 'integracoes-ia') }}
        className="text-sm text-brand-700 hover:underline dark:text-brand-300">Integrações de IA</Link>}
      {provider && <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Select aria-label="Provedor" className="min-w-28" value={provider} disabled={disabled || start.isPending} onChange={(event) => {
          setChosen(settings.data?.configured.find((value) => value === event.target.value));
          start.reset();
        }}>
          {settings.data?.configured.map((value) => <option key={value} value={value}>{PROPOSAL_PROVIDER_NAMES[value]}</option>)}
        </Select>
        <Button type="button" variant="secondary" size="sm" disabled={disabled || running || analysis.isPending}
          icon={<Sparkles size={16} aria-hidden="true" />} onClick={() => void start.mutate(provider)}>
          {running ? 'Analisando…' : result ? 'Atualizar análise' : 'Analisar edital'}
        </Button>
        {result && <Button type="button" size="sm" disabled={!permitted || (!items.length && !result.requirements.length)}
          onClick={apply}>Preencher proposta</Button>}
      </div>}
    </div>
    {settings.isError && <LoadError message={settings.error.message} onRetry={() => void settings.refetch()} retrying={settings.isFetching} />}
    {running && <p role="status" className="text-slate-500">Lendo os anexos oficiais. Você pode consultar outro edital enquanto a análise roda.</p>}
    {start.error && <p role="alert" className="text-red-700 dark:text-red-300">{start.error.message}</p>}
    {analysis.isError && <LoadError message={analysis.error.message} onRetry={() => void analysis.refetch()} retrying={analysis.isFetching} />}
    {analysis.data?.error && <p role="alert" className="text-red-700 dark:text-red-300">{analysis.data.error}</p>}
    {result && <>
      {analysis.data?.outdated && <InfoBanner variant="warn">O edital mudou desde a última análise. Atualize para usar as sugestões.</InfoBanner>}
      {result.sourcesChanged && <InfoBanner variant="warn">As fontes mudaram desde a análise anterior. Confira os itens e documentos já selecionados.</InfoBanner>}
      {!result.complete && <InfoBanner variant="warn">A leitura dos anexos está incompleta. Confira o edital antes de usar a lista de exigências.</InfoBanner>}
      {(result.requirements.length > 0 || hasEvidenceDetails) && <div className={`grid min-w-0 items-start gap-2 border-t border-slate-100 pt-2 dark:border-slate-700${result.requirements.length && hasEvidenceDetails ? ' lg:grid-cols-[minmax(0,1fr)_minmax(13rem,25%)]' : ''}`}>
        {result.requirements.length > 0 && <ul aria-label="Exigências identificadas"
          className="grid max-h-64 min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-2 overflow-y-auto">
          {result.requirements.map((requirement, index) => {
            const match = matches[index];
            return <li key={index} className="grid min-w-0 content-start gap-1 break-words rounded-lg border border-slate-100 px-2.5 py-2 dark:border-slate-700">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <span>{requirement.label}</span><span className="text-xs text-slate-500">{match?.status}</span>
              </div>
              {(match?.status === 'Selecionado' || match?.status === 'Localizado')
                && <span className="text-xs text-slate-600 dark:text-slate-400">{match.document.fileName}</span>}
              {requirement.condition && <span className="text-xs text-amber-800 dark:text-amber-300">{requirement.condition}</span>}
              <Evidence evidence={requirement.evidence} sources={result.sources} onOpen={setPreview} />
            </li>;
          })}
        </ul>}
        {hasEvidenceDetails && <div className="grid min-w-0 gap-1 text-xs">
          {result.sources.length > 0 && <details className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-900">
            <summary className="cursor-pointer">Arquivos oficiais ({result.sources.length})</summary>
            <ul className="mt-2 max-h-44 space-y-1 overflow-auto">
              {result.sources.map((source) => <li key={source.id} className="flex items-center gap-2">
                <span className="min-w-0 break-words">{source.name} · {{ text: 'Lido', visual: 'Leitura visual', partial: 'Leitura parcial', unavailable: 'Não lido' }[source.status]}</span>
                {source.downloadId && <FilePreviewButton filename={source.name} compact onClick={() => setPreview(source)} />}
              </li>)}
            </ul>
          </details>}
          {evidenceItems.length > 0 && <details className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-900">
            <summary className="cursor-pointer">Evidências dos itens</summary>
            <ul className="mt-2 max-h-44 divide-y divide-slate-200 overflow-auto dark:divide-slate-700">
              {evidenceItems.map((item) => item.evidence && <li key={item.number} className="break-words py-2">
                {[('Item ' + item.number), item.description, item.quantity?.toLocaleString('pt-BR'), item.unit].filter(Boolean).join(' · ')}
                {item.differsFromStructured && <p className="text-amber-800 dark:text-amber-300">As fontes divergem. Confira o item na grade.</p>}
                <Evidence evidence={item.evidence} sources={result.sources} onOpen={setPreview} />
              </li>)}
            </ul>
          </details>}
        </div>}
      </div>}
    </>}
    {preview?.downloadId && <AttachmentPreviewDialog title={preview.name}
      path={`/notices/${noticeId}/files/${preview.downloadId}/download`} onClose={() => setPreview(null)} />}
  </section>;
}
