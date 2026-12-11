import { corDaPaleta, useCoresGrafico } from '@ui/charts/coresGrafico';
import { Legenda, Vazio } from '@ui/charts/graficoBase';
import { Barras, type PontoBarras, type SerieBarras } from '@ui/charts/Barras';
import type { DashboardMainView } from '../types';
import { buildPublicationChart } from '../utils/dashboard';
import { DashboardCard } from './DashboardCard';

const CHART_HEIGHT = 240;
const formatCount = (value: number) => value.toLocaleString('pt-BR');

/**
 * Publicações diárias em barras empilhadas por modalidade, com os mesmos dados em uma tabela para leitores de tela.
 */
export function DashboardPublications({ view }: { view: Pick<DashboardMainView, 'modalities' | 'publications'> }) {
  const colors = useCoresGrafico();
  const chart = buildPublicationChart(view, 'daily');

  const series: SerieBarras[] = chart.series.map((item) => ({
    chave: item.key,
    rotulo: item.label,
    cor: item.colorIndex === null ? colors.neutro : corDaPaleta(item.colorIndex, colors),
  }));
  const points: PontoBarras[] = chart.bars.map((bar) => ({ rotulo: bar.label, titulo: bar.title, valores: bar.values }));

  return (
    <DashboardCard
      title="Publicações"
      subtitle="Editais publicados por dia, nos últimos 30 dias (até ontem)"
      className="h-full"
    >
      {chart.total === 0 ? (
        <Vazio>Nenhum edital publicado no período.</Vazio>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-3 [&>*]:min-w-0">
          <p className="m-0 text-xs text-slate-500 dark:text-slate-400">
            Total no período: <strong className="tabular-nums text-slate-900 dark:text-slate-100">{formatCount(chart.total)}</strong>
          </p>
          <Barras pontos={points} series={series} altura={CHART_HEIGHT} empilhar mostrarParte formatar={formatCount} />
          {series.length >= 2 && <Legenda itens={series.map((item) => ({ cor: typeof item.cor === 'string' ? item.cor : colors.neutro, nome: item.rotulo }))} />}
          <div className="relative min-w-0 overflow-hidden">
            <table className="sr-only">
              <caption>Publicações por dia e modalidade</caption>
              <thead>
                <tr>
                  <th scope="col">Período</th>
                  {chart.series.map((item) => (
                    <th key={item.key} scope="col">
                      {item.label}
                    </th>
                  ))}
                  <th scope="col">Total</th>
                </tr>
              </thead>
              <tbody>
                {chart.bars.map((bar) => (
                  <tr key={bar.key}>
                    <th scope="row">{bar.title}</th>
                    {chart.series.map((item) => (
                      <td key={item.key}>{bar.values[item.key] ?? 0}</td>
                    ))}
                    <td>{bar.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {chart.note && <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">{chart.note}</p>}
    </DashboardCard>
  );
}
