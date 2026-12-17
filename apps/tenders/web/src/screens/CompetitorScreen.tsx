import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { isValidCnpj } from '@ui/utils/brazilDocuments';
import { Barras } from '@ui/charts/Barras';
import { corDaPaleta, useCoresGrafico } from '@ui/charts/coresGrafico';
import { CompetitorButton } from '../components/CompetitorButton';
import { CountBars } from '../components/CountBars';
import { useCompetitors } from '../hooks/useCompetitors';
import { LoadError, LoadingBlock } from '../components/LoadStates';
import { PageHeader } from '../components/PageHeader';
import { TabPanel, Tabs } from '../components/Tabs';
import { fetchCnpjSummary } from '../services/cnpjService';
import { fetchCompetitorTrends } from '../services/competitorsService';
import { tendersQueryKeys } from '../services/queryKeys';
import type { CatalogSphere } from '../utils/catalogSphere';
import { formatCnpj } from '../utils/labels';
import { formatMoneyValue } from '../utils/money';
import { CnpjPartners } from './CnpjScreen';
import { ContractsScreen } from './ContractsScreen';

const tabs = [{ id: 'resumo', label: 'Visão geral' }, { id: 'contratos', label: 'Contratos' }, { id: 'orgaos', label: 'Órgãos clientes' }] as const;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function monthLabel(isoMonth: string): string {
  const month = MONTHS[Number(isoMonth.slice(5, 7)) - 1];
  return month ? `${month}/${isoMonth.slice(2, 4)}` : isoMonth;
}

export function CompetitorScreen() {
  const { cnpj = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const sphere = useOutletContext<CatalogSphere>();
  const colors = useCoresGrafico();
  const monitored = useCompetitors();
  const valid = isValidCnpj(cnpj);
  const active = tabs.find(({ id }) => id === params.get('aba'))?.id ?? 'resumo';
  const profile = useQuery({
    queryKey: tendersQueryKeys.cnpj(cnpj, sphere),
    queryFn: ({ signal }) => fetchCnpjSummary(cnpj, sphere, signal),
    enabled: valid,
    staleTime: 5 * 60_000,
  });
  const trends = useQuery({
    queryKey: tendersQueryKeys.competitorTrends(cnpj, sphere),
    queryFn: ({ signal }) => fetchCompetitorTrends(cnpj, sphere, signal),
    enabled: valid && active === 'resumo',
    staleTime: 5 * 60_000,
  });
  if (!valid) return <LoadError title="CNPJ inválido" message="Confira o número do CNPJ do concorrente." />;
  const totals = profile.data?.supplier?.contracts;
  const nickname = monitored.data?.items.find((item) => item.cnpj === cnpj)?.nickname;
  return (
    <section className={`min-w-0${active === 'contratos' ? ' flex min-h-0 flex-1 flex-col [&>[role=tablist]]:shrink-0' : ''}`}>
      <Link to="/concorrentes" className="tenders-text-action mb-3 shrink-0 self-start gap-2 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
        <ArrowLeft size={16} strokeWidth={1.65} aria-hidden="true" />
        Concorrentes
      </Link>
      <PageHeader title={nickname || profile.data?.name || 'Concorrente'} subtitle={`CNPJ ${formatCnpj(cnpj)}`} action={<CompetitorButton cnpj={cnpj} />} />
      <Tabs tabs={tabs} active={active} onChange={(tab) => {
        const next = new URLSearchParams(params);
        next.set('aba', tab);
        next.delete('contrato');
        setParams(next, { replace: true });
      }} label="Perfil do concorrente" idPrefix="competitor" />
      <TabPanel idPrefix="competitor" tabId={active} className={active === 'contratos' ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        {active === 'contratos' && <ContractsScreen supplierCnpj={cnpj} />}
        {active === 'orgaos' && <CnpjPartners cnpj={cnpj} role="fornecedor" />}
        {active === 'resumo' && <div className="grid gap-4">
          {profile.isPending && <LoadingBlock layout="dashboard" />}
          {profile.isError && <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} />}
          {totals && <dl className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 max-sm:[&>div:last-child]:col-span-full dark:border-slate-700 dark:bg-slate-800 sm:grid-cols-3">
            <div><dt className="text-xs">Contratos</dt><dd className="text-lg font-semibold">{totals.total.toLocaleString('pt-BR')}</dd></div>
            <div><dt className="text-xs">Vigentes</dt><dd className="text-lg font-semibold">{totals.active.toLocaleString('pt-BR')}</dd></div>
            <div><dt className="text-xs">Valor publicado</dt><dd className="text-lg font-semibold">{formatMoneyValue(totals.totalValue)}</dd></div>
          </dl>}
          {trends.isPending && <LoadingBlock layout="detail" />}
          {trends.isError && <LoadError message={trends.error.message} onRetry={() => void trends.refetch()} />}
          {trends.data && <div className="grid gap-3 lg:grid-cols-2">
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
              <h2 className="mb-3 font-semibold">Contratos por UF</h2>
              <CountBars label="Contratos por UF" labelSize="wide" items={trends.data.byState.map(({ label, count }) => ({ key: label, label, count }))} />
            </section>
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
              <h2 className="mb-3 font-semibold">Evolução mensal</h2>
              {trends.data.byMonth.length ? (
                <Barras altura={210} series={[{ chave: 'contracts', rotulo: 'Contratos', cor: corDaPaleta(0, colors) }]}
                  pontos={trends.data.byMonth.map(({ label, count }) => ({ rotulo: monthLabel(label), valores: { contracts: count } }))} />
              ) : <p className="text-sm text-slate-600 dark:text-slate-300">Nenhum contrato no período.</p>}
            </section>
          </div>}
        </div>}
      </TabPanel>
    </section>
  );
}
