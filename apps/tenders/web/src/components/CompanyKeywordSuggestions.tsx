import { useQuery } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { normalizeSearchText } from '@ui/utils/text';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchCompany } from '../services/settingsService';
import { fetchVaultDocuments } from '../services/vaultService';
import { fetchDomainLists } from '../services/overviewService';
import { suggestedTerms } from '../utils/keywordSuggestions';

interface Props {
  accountId: number;
  userId: number | null;
  savedKeys: ReadonlySet<string>;
  selectedKeys: ReadonlySet<string>;
  onToggle: (term: string) => void;
}

/** Montado só ao expandir. O cache das sugestões guarda apenas as palavras da conta. */
export default function CompanyKeywordSuggestions({ accountId, userId, savedKeys, selectedKeys, onToggle }: Props) {
  const suggestions = useQuery({
    queryKey: [...tendersQueryKeys.companySuggestions, accountId, userId],
    queryFn: async () => {
      const [{ company }, documents, lists] = await Promise.all([fetchCompany(), fetchVaultDocuments(), fetchDomainLists()]);
      return suggestedTerms(company, documents.items, lists.documentTypes);
    },
    staleTime: 60_000,
    retry: false,
  });

  if (suggestions.isPending) return <p role="status">Consultando atividades e atestados…</p>;
  if (suggestions.isError) {
    return (
      <p role="status">
        Sugestões indisponíveis.{' '}
        <button type="button" disabled={suggestions.isFetching} className="underline" onClick={() => void suggestions.refetch()}>
          {suggestions.isFetching ? 'Consultando…' : 'Tentar novamente'}
        </button>
      </p>
    );
  }

  const options = suggestions.data.filter((term) => !savedKeys.has(normalizeSearchText(term)));
  if (!options.length) {
    return <p>{suggestions.data.length ? 'Todas as sugestões já estão em Minhas palavras.' :
      'Ainda não há sugestões a partir dos CNAEs e atestados da empresa.'}</p>;
  }
  return (
    <>
      <p className="mb-2">Sugestões dos CNAEs e atestados. Selecione os termos e clique em Buscar.</p>
      <div role="group" aria-label="Palavras sugeridas" className="scrollbar-thin flex max-h-32 flex-wrap gap-1.5 overflow-y-auto p-0.5">
        {options.map((term) => {
          const selected = selectedKeys.has(normalizeSearchText(term));
          const Icon = selected ? Check : Plus;
          return (
            <button key={term} type="button" aria-pressed={selected} onClick={() => onToggle(term)}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-left text-slate-700 hover:border-teal-600 aria-pressed:border-teal-700 aria-pressed:bg-teal-700 aria-pressed:text-white dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:aria-pressed:bg-teal-700">
              <Icon aria-hidden="true" size={13} className="shrink-0" />
              <span className="[overflow-wrap:anywhere]">{term}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
