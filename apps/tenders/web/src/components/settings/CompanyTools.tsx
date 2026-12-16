import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Search } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input } from '@ui/components/form';
import { useVaultDocuments } from '../../hooks/useVault';
import { tendersQueryKeys } from '../../services/queryKeys';
import { createSavedSearch, fetchSavedSearches, previewSavedSearch } from '../../services/savedSearchesService';
import type { CompanyProfile, SavedSearchCriteriaBody } from '../../types';
import { suggestedTerms } from '../../utils/companyReadiness';

export function OpportunitySuggestions({ company }: { company: CompanyProfile }) {
  const client = useQueryClient();
  const documents = useVaultDocuments();
  const choices = suggestedTerms(company, documents.data?.items ?? []);
  const [custom, setCustom] = useState<string[]>();
  const [extra, setExtra] = useState('');
  const terms = custom ?? choices.slice(0, 4);
  const all = [...new Set([...choices, ...terms])];
  const criteria: SavedSearchCriteriaBody = { terms, termsMode: 'OU', excludedTerms: [], states: [], cityIbgeCodes: [],
    agencyCnpjs: [], modalities: [], minValue: null, maxValue: null, includeWithoutValue: true, priceRegistration: null };
  const preview = useQuery({ queryKey: tendersQueryKeys.savedSearchPreview(JSON.stringify(criteria)),
    queryFn: () => previewSavedSearch(criteria), enabled: !!terms.length, staleTime: 60_000, retry: false });
  const save = useMutation({
    mutationFn: async () => {
      const existing = await fetchSavedSearches();
      const name = ('Atividades · ' + terms.join(', ')).slice(0, 70);
      if (existing.some(s => s.name === name || (s.termsMode === 'OU' && s.terms.length === terms.length
        && s.terms.every(t => terms.includes(t)) && !s.states.length && !s.excludedTerms.length && !s.modalities.length
        && !s.cityIbgeCodes.length && !s.agencyCnpjs.length && s.minValue == null && s.maxValue == null
        && s.priceRegistration === null && s.includeWithoutValue))) return 'Essa busca já está salva.';
      await createSavedSearch({ ...criteria, name, notify: false, active: true });
      await client.invalidateQueries({ queryKey: tendersQueryKeys.savedSearches });
      return 'Busca salva. Você pode ativar os avisos em Buscas salvas.';
    },
  });
  function toggle(term: string) {
    save.reset();
    setCustom(terms.includes(term) ? terms.filter(t => t !== term) : [...terms, term]);
  }
  return <section className="grid gap-4 p-4 text-sm">
    <div><h2 className="font-semibold">Oportunidades para a empresa</h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-300">Termos sugeridos pelos CNAEs e descrições dos atestados. Basta um dos termos aparecer na oportunidade.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {all.map(term => <button type="button" disabled={save.isPending || (!terms.includes(term) && terms.length >= 30)} key={term}
        aria-pressed={terms.includes(term)} onClick={() => toggle(term)}
        className={'inline-flex max-w-full items-center gap-1 rounded-full border px-3 py-1 text-xs [overflow-wrap:anywhere] '
          + (terms.includes(term) ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 dark:border-slate-500')}>
        {terms.includes(term) && <Check size={14} />}{term}
      </button>)}
    </div>
    <form className="flex gap-2" onSubmit={event => {
      event.preventDefault();
      const term = extra.trim().toLocaleLowerCase('pt-BR');
      if (term && !terms.includes(term) && terms.length < 30) toggle(term);
      setExtra('');
    }}>
      <Input placeholder="Adicionar palavra-chave" aria-label="Novo termo" value={extra} onChange={event => setExtra(event.target.value)} maxLength={80} />
      <Button type="submit" variant="secondary" disabled={save.isPending || !extra.trim() || terms.length >= 30}>Incluir</Button>
    </form>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{!terms.length ? 'Escolha ao menos um termo' : preview.isPending ? 'Consultando editais…'
        : preview.isError ? 'Consulta indisponível' : preview.data.count === 1 ? '1 edital aberto' : preview.data.count + ' editais abertos'}</strong>
      <Button type="button" icon={<Search size={15} />} disabled={save.isPending || !terms.length || save.isSuccess}
        onClick={() => save.mutate()}>Salvar busca</Button>
    </div>
    {(save.data || save.error || preview.error) && <p role="status">{save.data ?? save.error?.message ?? preview.error?.message}</p>}
    {!!terms.length && preview.data?.items.map(item => <article key={item.id} className="border-t pt-3 dark:border-slate-700">
      <h3 className="text-xs font-semibold text-teal-700 dark:text-teal-300">{[item.agencyName, item.cityName, item.state].filter(Boolean).join(' · ')}</h3>
      <p className="mt-1 line-clamp-3">{item.procurementObject}</p>
    </article>)}
  </section>;
}
