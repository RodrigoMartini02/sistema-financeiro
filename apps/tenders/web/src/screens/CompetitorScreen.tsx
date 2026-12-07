import { useQuery } from '@tanstack/react-query';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { isValidCnpj } from '@ui/utils/brazilDocuments';
import { CompetitorButton } from '../components/CompetitorButton';
import { CountBars } from '../components/CountBars';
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

export function CompetitorScreen() {
  const { cnpj = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const sphere = useOutletContext<CatalogSphere>();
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
    queryFn: () => fetchCompetitorTrends(cnpj, sphere),
    enabled: valid && active === 'resumo',
    staleTime: 5 * 60_000,
  });
  if (!valid) return <LoadError title="CNPJ inválido" message="Confira o número do CNPJ do concorrente." />;
  const totals = profile.data?.supplier?.contracts;
  return (
    <section className="min-w-0">
      <Link to="/concorrentes" className="mb-3 inline-block text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">← Concorrentes</Link>
      <PageHeader title={profile.data?.name ?? formatCnpj(cnpj)} subtitle={`CNPJ ${formatCnpj(cnpj)}`} action={<CompetitorButton cnpj={cnpj} />} />
      <Tabs tabs={tabs} active={active} onChange={(tab) => {
        const next = new URLSearchParams(params);
        next.set('aba', tab);
        next.delete('contrato');
        setParams(next, { replace: true });
      }} label="Perfil do concorrente" idPrefix="competitor" />
      <TabPanel idPrefix="competitor" tabId={active}>
        {active === 'contratos' && <ContractsScreen supplierCnpj={cnpj} />}
        {active === 'orgaos' && <CnpjPartners cnpj={cnpj} role="fornecedor" />}
        {active === 'resumo' && <div className="grid gap-4">
          {profile.isPending && <LoadingBlock layout="dashboard" />}
          {profile.isError && <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} />}
          {totals && <dl className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
            <div><dt className="text-xs">Contratos</dt><dd className="text-lg font-semibold">{totals.total.toLocaleString('pt-BR')}</dd></div>
            <div><dt className="text-xs">Vigentes</dt><dd className="text-lg font-semibold">{totals.active.toLocaleString('pt-BR')}</dd></div>
            <div><dt className="text-xs">Valor publicado</dt><dd className="text-lg font-semibold">{formatMoneyValue(totals.totalValue)}</dd></div>
          </dl>}
          {trends.isPending && <LoadingBlock layout="detail" />}
          {trends.isError && <LoadError message={trends.error.message} onRetry={() => void trends.refetch()} />}
          {trends.data && <div className="grid gap-3 lg:grid-cols-2">
            {[{ title: 'Contratos por UF', data: trends.data.byState }, { title: 'Evolução mensal', data: trends.data.byMonth }].map(({ title, data }) => (
              <section key={title} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
                <h2 className="mb-3 font-semibold">{title}</h2>
                <CountBars label={title} labelSize="wide" items={data.map(({ label, count }) => ({ key: label, label, count }))} />
              </section>
            ))}
          </div>}
        </div>}
      </TabPanel>
    </section>
  );
}
