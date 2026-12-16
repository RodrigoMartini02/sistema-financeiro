import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Controller, useForm, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, ToggleGroup, ToggleRow } from '@ui/components/form';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDomainLists, useDomainLookups } from '../hooks/useDomainLists';
import { useSaveSavedSearch } from '../hooks/useSavedSearchMutations';
import { tendersQueryKeys } from '../services/queryKeys';
import { previewSavedSearch } from '../services/savedSearchesService';
import type { TendersApiError } from '../services/tendersApiError';
import type { SavedSearch, SavedSearchCriteriaBody, SavedSearchPreview } from '../types';
import { parseCnpj } from '../utils/cnpj';
import { TERMS_MODE_LABELS, formatCnpj } from '../utils/labels';
import {
  MAX_AGENCIES,
  MAX_MUNICIPALITIES,
  MAX_TERMS,
  formToBody,
  formToCriteria,
  sameNoticeCriteria,
  parseTerm,
  previewCriteria,
  savedSearchFieldError,
  savedSearchFormSchema,
  type SavedSearchFormValues,
} from '../utils/savedSearchForm';
import { CheckList, StatePicker } from './ChoicePickers';
import { CountdownBadge } from './CountdownBadge';
import { LoadError, LoadingBlock } from './LoadStates';
import { MoneyField } from './MoneyField';
import { MunicipalityPicker } from './MunicipalityPicker';
import { noticePlace } from './NoticeCard';
import { TagInput } from './TagInput';

// Formulário da busca salva (escopo, seção 9.4): diálogo grande com prévia ao
// vivo. Serve para criar, editar e "Salvar esta busca" (Editais).

const PREVIEW_DEBOUNCE_MS = 500;
const FORM_FIELDS = new Set<string>([
  'name',
  'terms',
  'termsMode',
  'excludedTerms',
  'states',
  'cityIbgeCodes',
  'agencyCnpjs',
  'modalities',
  'minValue',
  'maxValue',
  'includeWithoutValue',
  'priceRegistration',
]);

const PRICE_REGISTRATION_OPTIONS = [
  { value: 'any', label: 'Indiferente' },
  { value: 'yes', label: 'Só SRP' },
  { value: 'no', label: 'Sem SRP' },
];

export interface SavedSearchFormTarget {
  /** Busca em edição; sem ela, criação. */
  search?: SavedSearch;
  initialValues: SavedSearchFormValues;
  fromNotices?: boolean;
}

function PreviewPanel({ criteria }: { criteria: SavedSearchCriteriaBody | null }) {
  const key = criteria ? JSON.stringify(criteria) : null;
  const debouncedKey = useDebouncedValue(key, PREVIEW_DEBOUNCE_MS);
  const preview = useQuery<SavedSearchPreview, TendersApiError>({
    queryKey: tendersQueryKeys.savedSearchPreview(debouncedKey ?? ''),
    queryFn: () => previewSavedSearch(JSON.parse(debouncedKey ?? '{}') as SavedSearchCriteriaBody),
    enabled: debouncedKey !== null,
    placeholderData: keepPreviousData,
    staleTime: 30 * 1000,
    retry: false,
  });
  const waiting = key !== debouncedKey || preview.isFetching;

  let body;
  if (key === null) {
    body = <p className="text-xs text-slate-500 dark:text-slate-400">Informe ao menos um critério válido para ver quantos editais abertos batem.</p>;
  } else if (preview.isError) {
    body = <LoadError title="Prévia indisponível" message={preview.error.message} onRetry={() => void preview.refetch()} retrying={preview.isFetching} />;
  } else if (!preview.data) {
    body = <LoadingBlock label="Calculando…" />;
  } else {
    const { count, items } = preview.data;
    body = (
      <div className={waiting ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {count === 1 ? '1 edital aberto bate com esta busca' : `${count.toLocaleString('pt-BR')} editais abertos batem com esta busca`}
        </p>
        {items.length > 0 && (
          <ul className="mt-2 grid grid-cols-1 gap-2">
            {items.map((notice) => (
              <li key={notice.id} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-800">
                <p className="line-clamp-2 text-xs font-semibold text-slate-800 dark:text-slate-100">{notice.procurementObject}</p>
                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{noticePlace(notice)}</p>
                <div className="mt-1">
                  <CountdownBadge closesAt={notice.proposalClosesAt} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <aside aria-label="Prévia" aria-live="polite" className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/40">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Prévia</h3>
        {waiting && key !== null && <Loader2 size={14} className="animate-spin text-brand-600" aria-label="Atualizando a prévia" />}
      </div>
      {body}
    </aside>
  );
}

interface SavedSearchFormProps {
  target: SavedSearchFormTarget;
  onClose: () => void;
  onSaved?: (search: SavedSearch, matchesInitialCriteria: boolean) => void;
}

function SavedSearchForm({ target, onClose, onSaved }: SavedSearchFormProps) {
  const domains = useDomainLists();
  const lookups = useDomainLookups();
  const save = useSaveSavedSearch();
  const [notify, setNotify] = useState(false);
  const fromNotices = target.fromNotices && !target.search;
  const form = useForm<SavedSearchFormValues>({
    resolver: zodResolver(savedSearchFormSchema),
    defaultValues: target.initialValues,
  });
  const values = form.watch();
  const { errors, isSubmitted } = form.formState;

  // Depois da primeira tentativa, confere tudo a cada mudança: as regras que
  // cruzam campos (critério, mínimo e máximo) também se atualizam.
  useEffect(() => {
    if (!isSubmitted) return undefined;
    const subscription = form.watch(() => void form.trigger());
    return () => subscription.unsubscribe();
  }, [form, isSubmitted]);

  const applyServerErrors = (error: TendersApiError) => {
    for (const fieldError of error.fieldErrors) {
      const field = fieldError.field.split(/[.[]/)[0] ?? '';
      if (FORM_FIELDS.has(field)) {
        form.setError(field as keyof SavedSearchFormValues, { type: 'server', message: fieldError.message });
      }
    }
  };

  const onSubmit = form.handleSubmit((data) => {
    save.mutate(
      {
        id: target.search?.id,
        body: fromNotices ? { ...formToBody(data), notify } : formToBody(data),
        checkDuplicate: fromNotices,
      },
      {
        onSuccess: (saved) => {
          onSaved?.(saved, sameNoticeCriteria(saved, formToCriteria(target.initialValues)));
          onClose();
        },
        onError: applyServerErrors,
      },
    );
  });

  const fieldError = (name: keyof FieldErrors<SavedSearchFormValues>) => savedSearchFieldError(errors[name]);
  const hasValueRange = (values.minValue ?? 0) > 0 || (values.maxValue ?? 0) > 0;

  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-[var(--dialog-px)] py-4">
        <div className={fromNotices ? '' : 'grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]'}>
          <div className="grid grid-cols-1 content-start gap-4">
            <Field label="Nome" required error={fieldError('name')}>
              <Input {...form.register('name')} aria-label="Nome da busca" placeholder="Ex.: Software de gestão em SP" autoFocus />
            </Field>

            {fromNotices && (
              <ToggleRow label="Notificar sobre novos editais" description="Receba no sino os avisos desta busca."
                checked={notify} onChange={() => setNotify((current) => !current)} />
            )}

            <Field label="Termos" error={fieldError('terms')} hint="Enter ou vírgula acrescenta. Cada termo pode ser uma frase, como licença de uso.">
              <Controller
                control={form.control}
                name="terms"
                render={({ field }) => (
                  <TagInput
                    label="Termos"
                    values={field.value}
                    onChange={field.onChange}
                    parse={parseTerm}
                    placeholder="Ex.: software, sistema de gestão"
                    maxItems={MAX_TERMS}
                    maxItemsMessage={`Até ${MAX_TERMS} termos.`}
                    commaSeparates
                    invalid={Boolean(fieldError('terms'))}
                  />
                )}
              />
            </Field>

            <Field label="Os termos valem como">
              <Controller
                control={form.control}
                name="termsMode"
                render={({ field }) => (
                  <div>
                    <ToggleGroup
                      value={field.value}
                      onChange={(value) => field.onChange(value === 'E' ? 'E' : 'OU')}
                      options={[
                        { value: 'OU', label: TERMS_MODE_LABELS.OU },
                        { value: 'E', label: TERMS_MODE_LABELS.E },
                      ]}
                    />
                  </div>
                )}
              />
            </Field>

            <Field label="Termos de exclusão" error={fieldError('excludedTerms')} hint="Edital com algum destes termos fica de fora.">
              <Controller
                control={form.control}
                name="excludedTerms"
                render={({ field }) => (
                  <TagInput
                    label="Termos de exclusão"
                    values={field.value}
                    onChange={field.onChange}
                    parse={parseTerm}
                    placeholder="Ex.: obra, combustível"
                    maxItems={MAX_TERMS}
                    maxItemsMessage={`Até ${MAX_TERMS} termos de exclusão.`}
                    commaSeparates
                    invalid={Boolean(fieldError('excludedTerms'))}
                  />
                )}
              />
            </Field>

            {domains.isError ? (
              <LoadError title="Listas indisponíveis" message={domains.error.message} onRetry={() => void domains.refetch()} retrying={domains.isFetching} />
            ) : !domains.data ? (
              <LoadingBlock label="Carregando listas…" />
            ) : (
              <>
                <Field label="UF" error={fieldError('states')}>
                  <Controller
                    control={form.control}
                    name="states"
                    render={({ field }) => (
                      <StatePicker label="UF" states={domains.data.states} selected={field.value} onChange={field.onChange} />
                    )}
                  />
                </Field>

                <Field label="Municípios" error={fieldError('cityIbgeCodes')}>
                  <Controller
                    control={form.control}
                    name="cityIbgeCodes"
                    render={({ field }) => (
                      <MunicipalityPicker
                        label="Municípios"
                        municipalities={domains.data.municipalities}
                        selected={field.value}
                        onChange={field.onChange}
                        nameOf={lookups.municipalityName}
                        maxItems={MAX_MUNICIPALITIES}
                      />
                    )}
                  />
                </Field>

                <Field label="Modalidades" error={fieldError('modalities')}>
                  <Controller
                    control={form.control}
                    name="modalities"
                    render={({ field }) => (
                      <CheckList
                        label="Modalidades"
                        options={domains.data.modalities.map((modality) => ({ value: modality.id, label: modality.name }))}
                        selected={field.value}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </Field>
              </>
            )}

            <Field label="Órgãos (CNPJ)" error={fieldError('agencyCnpjs')}>
              <Controller
                control={form.control}
                name="agencyCnpjs"
                render={({ field }) => (
                  <TagInput
                    label="Órgãos (CNPJ)"
                    values={field.value}
                    onChange={field.onChange}
                    parse={parseCnpj}
                    format={formatCnpj}
                    placeholder="00.000.000/0000-00 e Enter"
                    maxItems={MAX_AGENCIES}
                    maxItemsMessage={`Até ${MAX_AGENCIES} órgãos.`}
                    invalid={Boolean(fieldError('agencyCnpjs'))}
                  />
                )}
              />
            </Field>

            <div className="grid grid-cols-1 gap-2">
              <div className="grid grid-cols-2 gap-2">
                <Field label="Valor mínimo" error={fieldError('minValue')}>
                  <Controller
                    control={form.control}
                    name="minValue"
                    render={({ field }) => (
                      <MoneyField label="Valor mínimo" value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={Boolean(fieldError('minValue'))} />
                    )}
                  />
                </Field>
                <Field label="Valor máximo" error={fieldError('maxValue')}>
                  <Controller
                    control={form.control}
                    name="maxValue"
                    render={({ field }) => (
                      <MoneyField label="Valor máximo" value={field.value} onChange={field.onChange} onBlur={field.onBlur} invalid={Boolean(fieldError('maxValue'))} />
                    )}
                  />
                </Field>
              </div>
              <Controller
                control={form.control}
                name="includeWithoutValue"
                render={({ field }) => (
                  <ToggleRow
                    label="Incluir editais sem valor"
                    description={hasValueRange ? 'Os que não informam o valor também entram.' : 'Vale quando há valor mínimo ou máximo.'}
                    checked={hasValueRange && field.value}
                    disabled={!hasValueRange}
                    onChange={() => field.onChange(!field.value)}
                  />
                )}
              />
            </div>

            <Field label="Registro de preços (SRP)">
              <Controller
                control={form.control}
                name="priceRegistration"
                render={({ field }) => (
                  <div>
                    <ToggleGroup
                      value={field.value}
                      onChange={(value) => field.onChange(value === 'yes' || value === 'no' ? value : 'any')}
                      options={PRICE_REGISTRATION_OPTIONS}
                    />
                  </div>
                )}
              />
            </Field>
          </div>

          {!fromNotices && (
            <div className="lg:sticky lg:top-0 lg:self-start">
              <PreviewPanel criteria={previewCriteria(values)} />
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[#eef2f6] px-[var(--dialog-px)] py-3 dark:border-slate-700">
        {save.error && (
          <p role="alert" className="mr-auto text-xs font-medium text-red-600 dark:text-red-400">
            {save.error.message}
          </p>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending ? 'Salvando…' : 'Salvar busca'}
        </Button>
      </div>
    </form>
  );
}

interface SavedSearchFormDialogProps {
  target: SavedSearchFormTarget | null;
  onClose: () => void;
  onSaved?: (search: SavedSearch, matchesInitialCriteria: boolean) => void;
}

export function SavedSearchFormDialog({ target, onClose, onSaved }: SavedSearchFormDialogProps) {
  return (
    <Dialog
      open={target !== null}
      title={target?.fromNotices ? 'Salvar busca de editais' : target?.search ? 'Editar busca salva' : 'Nova busca salva'}
      description={target?.fromNotices
        ? 'Confira os critérios da última pesquisa. Somente os campos abaixo serão salvos. Prazos, número e esfera ficam na tela de Editais.'
        : 'Os editais abertos que batem aparecem em Buscas salvas e, com Notificar ligado, no sino.'}
      onClose={onClose}
      size={target?.fromNotices ? 'lg' : 'xl'}
      scrollBody={false}
      fullHeight
    >
      {target && <SavedSearchForm key={target.search?.id ?? 'nova'} target={target} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}
