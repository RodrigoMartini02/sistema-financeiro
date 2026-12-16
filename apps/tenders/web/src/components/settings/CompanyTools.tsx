import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, Search } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Field, Input, Select } from '@ui/components/form';
import { formatCnpj } from '@ui/utils/brazilDocuments';
import { useVaultDocuments, useVaultPeople } from '../../hooks/useVault';
import { tendersQueryKeys } from '../../services/queryKeys';
import { createSavedSearch, fetchSavedSearches, previewSavedSearch } from '../../services/savedSearchesService';
import type { CompanyProfile, SavedSearchCriteriaBody, VaultPerson } from '../../types';
import { cnaeLabel } from '../../utils/companyProfile';
import { suggestedTerms } from '../../utils/companyReadiness';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';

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

const models = ['Ficha cadastral', 'Proposta comercial', 'Declaração unificada', 'Declaração de ME ou EPP',
  'Declaração sobre trabalho de menores', 'Credenciamento', 'Procuração', 'Indicação de responsável técnico'];

function generateDraft(company: CompanyProfile, people: VaultPerson[], index: number) {
  const role = (name: string) => {
    const matches = people.filter(person => person.roles.includes(name));
    return matches.length === 1 ? matches[0].name : null;
  };
  const representative = role('REPRESENTANTE_LEGAL') ?? role('SOCIO_ADMINISTRADOR') ?? '[representante habilitado]';
  const name = company.legalName || '[razão social]';
  const address = [company.street, company.number, company.complement, company.district, company.city, company.state, company.zipCode].filter(Boolean).join(', ');
  const header = [name, 'CNPJ ' + (company.document ? formatCnpj(company.document) : '[informar]'), address || '[endereço]',
    [company.phone, company.email].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
  const reference = 'Ao órgão [nome do órgão]\nEdital [número] · Processo [número]\n\n';
  const text = [
    ['Nome fantasia · ' + (company.tradeName || '[informar]'), 'Porte · ' + (company.size || '[informar]'),
     'Atividade principal · ' + (company.mainCnae ? cnaeLabel(company.mainCnae) : '[informar]'),
     'Sócios · ' + (people.filter(p => p.roles.some(r => r.startsWith('SOCIO'))).map(p => p.name).join(', ') || '[conferir]')].join('\n'),
    'Apresentamos nossa proposta para [objeto].\n\nItem [número] · [descrição] · [quantidade] · R$ [unitário]\nValor total R$ [total]\nValidade [prazo] · Entrega [condições]',
    'Para o processo acima, declaramos, por meio de nosso representante, o seguinte.\n\n1. [Inserir requisito do edital e declaração verificada]\n2. [Informar ressalvas e documentos comprobatórios]',
    'Porte informado no cadastro · ' + (company.size ?? '[informar]') + '\nDeclaramos que [confirmar enquadramento atual e condições previstas no edital].',
    'Declaramos, para fins do edital, que [confirmar situação da empresa quanto ao emprego de menores e eventual contratação de aprendizes].',
    'Credenciamos ' + (role('PREPOSTO') ?? '[nome e identificação]') + ' para representar a empresa no processo acima, com poderes para [especificar atos e limites].',
    'Por este instrumento, a empresa outorga a ' + (role('PROCURADOR') ?? '[nome do procurador]') + ', [qualificação], poderes para [atos autorizados].\nVigência [início e fim]. Substabelecimento [condições].',
    'Indicamos ' + (role('RESPONSAVEL_TECNICO') ?? '[profissional]') + ', registro [conselho e número], como responsável técnico por [objeto].\n\nAceite do profissional ____________________',
  ][index];
  return [models[index].toUpperCase(), header, (index ? reference : '') + text,
    [company.city || '[cidade]', formatIsoDate(getBrasiliaTodayIso())].join(', '), '____________________________\n' + representative].join('\n\n');
}

export function CompanyDrafts({ company }: { company: CompanyProfile }) {
  const people = useVaultPeople(true);
  const [model, setModel] = useState(0);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const value = edits[model] ?? generateDraft(company, people.data?.items ?? [], model);
  function download() {
    const href = URL.createObjectURL(new Blob(['\uFEFF', value], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = href;
    link.download = models[model] + ' - minuta.txt';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return <section className="grid min-w-0 gap-3 p-4 text-sm">
    <Field label="Modelo de documento">
      <Select value={model} onChange={e => setModel(Number(e.target.value))}>{models.map((name, i) => <option key={name} value={i}>{name}</option>)}</Select>
    </Field>
    <p className="text-xs text-slate-500 dark:text-slate-300">Minuta editável. Confira os poderes de assinatura e complete os trechos entre colchetes conforme o edital. Baixe as alterações antes de fechar.</p>
    <textarea aria-label="Minuta" rows={14} className="min-w-0 rounded-lg border bg-transparent p-4 leading-relaxed dark:border-slate-600"
      value={value} onChange={event => setEdits(current => ({ ...current, [model]: event.target.value }))} />
    <Button type="button" className="justify-self-end" icon={<Download size={15} />} disabled={!value.trim()} onClick={download}>Baixar minuta</Button>
  </section>;
}
