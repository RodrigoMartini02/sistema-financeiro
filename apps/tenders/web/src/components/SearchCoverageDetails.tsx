import { useQuery } from '@tanstack/react-query';
import { fetchSearchCoverage } from '../services/overviewService';
import { tendersQueryKeys } from '../services/queryKeys';
import { queryWithCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDate, formatIsoDateTime } from '../utils/dates';

interface Props {
  dataset: 'notices' | 'contracts';
  scope: CatalogSphere;
  municipalityCodes: string[];
  year: number | null;
  stateCodes?: string[];
  modalityIds?: number[];
  publishedFrom?: string | null;
  publishedTo?: string | null;
}

const COVERAGE_LABELS = {
  verified: 'Recorte consultado',
  partial: 'Cobertura parcial',
  pending: 'Consulta pendente',
  unavailable: 'Fonte indisponível na última tentativa',
  unknown: 'Cobertura desconhecida',
} as const;

/** Montado apenas quando a busca termina vazia. O pedido lê somente metadados do acervo. */
export function SearchCoverageDetails({ dataset, scope, municipalityCodes, year, stateCodes, modalityIds, publishedFrom, publishedTo }: Props) {
  const params = new URLSearchParams({ dataset });
  if (dataset === 'notices' || municipalityCodes.length === 1) municipalityCodes.forEach((code) => params.append('municipality', code));
  if (year !== null) params.set('year', String(year));
  stateCodes?.forEach((code) => params.append('state', code));
  modalityIds?.forEach((id) => params.append('modality', String(id)));
  if (publishedFrom) params.set('publishedFrom', publishedFrom);
  if (publishedTo) params.set('publishedTo', publishedTo);
  const query = queryWithCatalogSphere(params.toString(), scope);
  const coverage = useQuery({
    queryKey: tendersQueryKeys.searchCoverage(query),
    queryFn: () => fetchSearchCoverage(query),
    staleTime: 5 * 60_000,
    retry: false,
  });

  if (coverage.isPending) return <p role="status" className="mt-3 text-xs">Consultando a cobertura do acervo…</p>;
  if (coverage.isError) return (
    <p className="mt-3 text-xs">
      A informação de cobertura está indisponível.
      {dataset === 'notices' && (
        <a href="https://www.pncp.gov.br/app/editais" target="_blank" rel="noopener noreferrer" className="ml-1 text-brand-700 underline dark:text-brand-300">
          Consultar no portal oficial
        </a>
      )}
    </p>
  );
  return (
    <ul aria-label="Cobertura e fontes oficiais" className="mt-3 space-y-2 text-xs">
      {coverage.data.sources.map((source) => (
        <li key={source.id}>
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand-700 underline dark:text-brand-300">
            Portal oficial do {source.label}
          </a>
          {' · '}{COVERAGE_LABELS[source.status]}
          {source.confirmedAt && <span> · Última consulta confirmada em {formatIsoDateTime(source.confirmedAt)}</span>}
          {source.period && <span className="block">Período avaliado para publicações e atualizações de {formatIsoDate(source.period.from)} a {formatIsoDate(source.period.to)}</span>}
        </li>
      ))}
    </ul>
  );
}
