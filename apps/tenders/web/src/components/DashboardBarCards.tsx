import { Filter } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '@ui/components/EmptyState';
import type { DashboardView } from '../types';
import { funnelItems } from '../utils/dashboard';
import { CountBars } from './CountBars';
import { DashboardCard, dashboardLinkClass } from './DashboardCard';

/** Funil dos últimos 30 dias: acompanhados, vou participar e participei, com a % de cada etapa sobre a anterior. */
export function FunnelCard({ funnel }: { funnel: DashboardView['funnel'] }) {
  return (
    <DashboardCard title="Funil de acompanhamento" subtitle="Editais que entraram em análise ou em Vou participar nos últimos 30 dias" className="h-full">
      {funnel.tracked === 0 ? (
        <EmptyState
          icon={Filter}
          title="Nenhum edital acompanhado nos últimos 30 dias."
          action={
            <Link to="/buscar" className={dashboardLinkClass}>
              Ver editais
            </Link>
          }
        />
      ) : (
        <CountBars label="Funil de acompanhamento" labelSize="wide" items={funnelItems(funnel)} />
      )}
    </DashboardCard>
  );
}
