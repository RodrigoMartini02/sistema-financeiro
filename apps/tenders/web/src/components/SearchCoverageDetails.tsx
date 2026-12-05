import { useQuery } from '@tanstack/react-query';
import { fetchSearchCoverage } from '../services/overviewService';
import { tendersQueryKeys } from '../services/queryKeys';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime } from '../utils/dates';

interface Props {
  dataset: 'notices' | 'contracts';
  scope: CatalogSphere;
  municipalityCodes: string[];
  year: number | null;
}

const COVERAGE_LABELS = {
  verified: 'Recorte consultado',
  partial: 'Cobertura parcial',
  pending: 'Consulta pendente',
  unavailable: 'Fonte indisponível na última tentativa',
  unknown: 'Cobertura desconhecida',
} as const;

/** Montado apenas quando a busca termina vazia. O pedido lê somente metadados do acervo. */
export function SearchCoverageDetails({ dataset, scope, municipalityCodes, year }: Props) {
  const params = new URLSearchParams({ dataset });
  if (municipalityCodes.length === 1) params.set('municipality', municipalityCodes[0]!);
  if (year !== null) params.set('year', String(year));
  const query = queryWithCatalogSphere(params.toString(), scope);
  const coverage = useQuery({
    queryKey: tendersQueryKeys.searchCoverage(query),
    queryFn: () => fetchSearchCoverage(query),
    staleTime: 5 * 60_000,
    retry: false,
  });

  if (coverage.isPending) return <p role="status" className="mt-3 text-xs">Consultando a cobertura do acervo…</p>;
  if (coverage.isError) return <p className="mt-3 text-xs">A informação de cobertura está indisponível.</p>;
  return (
    <ul aria-label="Cobertura e fontes oficiais" className="mt-3 space-y-2 text-xs">
      {coverage.data.sources.map((source) => (
        <li key={source.id}>
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline dark:text-brand-300">
            Portal oficial do {source.label}
          </a>
          {' · '}{COVERAGE_LABELS[source.status]}
          {source.confirmedAt && <span> · Última consulta confirmada em {formatIsoDateTime(source.confirmedAt)}</span>}
        </li>
      ))}
    </ul>
  );
}
