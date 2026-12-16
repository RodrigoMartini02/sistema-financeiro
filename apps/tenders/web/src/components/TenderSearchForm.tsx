import { lazy, Suspense, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, Check, ChevronDown, Sparkles, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Z_DROPDOWN } from '@ui/components/zIndex';
import { normalizeSearchText } from '@ui/utils/text';
import { changeNoticeInterests, fetchNoticeInterests } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getToken, getUser } from '../services/session';
import { useTenderAccess, type TenderAccess } from '../hooks/useTenderAccess';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { parseSearchSubmission, searchNumberInput, type SearchText } from '../utils/searchKeywords';
import { TagInput } from './TagInput';
import { ScreenBoundary } from './ScreenBoundary';

const CompanyKeywordSuggestions = lazy(() => import('./CompanyKeywordSuggestions'));

interface SearchOrder<Value extends string> {
  value: Value;
  options: ReadonlyArray<{ value: Value; label: string }>;
  onChange: (value: Value) => void;
}

function SearchOrderControl<Value extends string>({ value, options, onChange }: SearchOrder<Value>) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const current = options.find((option) => option.value === value)?.label;
  function close() {
    if (details.current) details.current.open = false;
    trigger.current?.focus();
  }

  return (
    <details ref={details} className="relative shrink-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.stopPropagation();
        close();
      }}>
      <summary ref={trigger} aria-label={current ? `Ordenar: ${current}` : 'Ordenar'} title="Ordenar"
        data-button-variant="secondary" data-button-size="icon"
        className="ui-button tenders-primary-search flex cursor-pointer list-none items-center justify-center border [&::-webkit-details-marker]:hidden">
        <ArrowDownUp size={17} aria-hidden="true" />
      </summary>
      <div role="group" aria-label="Opções de ordenação"
        className={`absolute right-0 top-full mt-1 w-max max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-600 dark:bg-slate-800 ${Z_DROPDOWN}`}>
        {options.map((option) => (
          <button key={option.value} type="button" aria-pressed={value === option.value}
            className="tenders-menu-item flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-100 focus-visible:bg-slate-100 dark:hover:bg-slate-700 dark:focus-visible:bg-slate-700"
            onClick={() => {
              close();
              if (option.value !== value) onChange(option.value);
            }}>
            <Check size={15} aria-hidden="true" className={value === option.value ? 'text-brand-700 dark:text-brand-300' : 'invisible'} />
            {option.label}
          </button>
        ))}
      </div>
    </details>
  );
}

interface TenderSearchFormProps<Value extends string> {
  label: string;
  applied: SearchText;
  appliedNumber: string;
  showCompanySuggestions?: boolean;
  onDraftChange?: (changed: boolean) => void;
  onSearch: (search: SearchText, number: string) => boolean | void;
  order: SearchOrder<Value>;
}

interface SearchDraft {
  terms: string[];
  text: string;
  number: string;
}

export const TENDERS_SEARCH_FORM_ID = 'tenders-search-form';

export function TenderSearchForm<Value extends string>({
  label, applied, appliedNumber, onSearch, order, showCompanySuggestions = false, onDraftChange,
}: TenderSearchFormProps<Value>) {
  const access = useTenderAccess(true).data;
  const account = access ? String(access.account.id) : null;
  const userId = getUser()?.id ?? null;
  const [expanded, setExpanded] = useState(false);
  const suggestionsId = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<SearchDraft>();
  const [validationError, setValidationError] = useState<string>();
  const [status, setStatus] = useState<string>();

  const interestsKey = tendersQueryKeys.noticeInterests(account, userId);
  const saved = useQuery({
    queryKey: interestsKey,
    queryFn: ({ signal }) => fetchNoticeInterests(signal),
    staleTime: 60_000,
    retry: false,
  });
  const mutationKey = [...interestsKey, 'change'];
  const saving = useIsMutating({ mutationKey }) > 0;
  const isCurrent = (token: string | null) => getToken() === token
    && String(queryClient.getQueryData<TenderAccess>(tendersQueryKeys.access)?.account.id ?? '') === (account ?? '');
  const save = useMutation({
    mutationKey,
    mutationFn: ({ operation, terms, token }: { operation: 'add' | 'remove'; terms: string[]; token: string | null }) => {
      if (!isCurrent(token)) throw new Error('A conta mudou. Tente de novo.');
      return changeNoticeInterests(operation, terms);
    },
    onSuccess: async (data, { token }) => {
      if (!isCurrent(token)) return;
      await queryClient.cancelQueries({ queryKey: interestsKey, exact: true });
      if (isCurrent(token)) queryClient.setQueryData(interestsKey, data);
    },
  });

  const terms = draft?.terms ?? applied.terms;
  const text = draft?.text ?? applied.q;
  const number = draft?.number ?? appliedNumber;
  const tags = number && !terms.includes(number) ? [number, ...terms] : terms;
  const selectedKeys = new Set(terms.map(normalizeSearchText));
  const changed = text !== applied.q || number !== appliedNumber || terms.length !== applied.terms.length ||
    terms.some((term, i) => term !== applied.terms[i]);
  useEffect(() => { onDraftChange?.(changed); }, [changed, onDraftChange]);

  function updateDraft(next: Partial<SearchDraft>) {
    setDraft({ terms, text, number, ...next });
    setValidationError(undefined);
    setStatus(undefined);
  }

  function openCnpj(): boolean {
    const cnpj = cnpjFromSearchText(text);
    if (!cnpj) return false;
    navigate(cnpjPagePath(cnpj));
    return true;
  }

  function addKeywords() {
    if (!text.trim() || openCnpj()) return;
    const reference = searchNumberInput(text);
    if (reference) {
      updateDraft({ number: reference, text: '', terms: terms.filter((term) => term !== reference) });
      return;
    }
    const submission = parseSearchSubmission(text, terms);
    if (submission.kind === 'keywords') updateDraft({ terms: submission.terms, text: '' });
    else if (submission.kind === 'invalid') setValidationError(submission.message);
    else setStatus('Use Buscar para aplicar as exclusões.');
  }

  function toggleKeyword(term: string) {
    const key = normalizeSearchText(term);
    if (selectedKeys.has(key)) {
      updateDraft({ terms: terms.filter((value) => normalizeSearchText(value) !== key), text });
      return;
    }
    const submission = parseSearchSubmission('', [...terms, term]);
    if (submission.kind === 'keywords') updateDraft({ terms: submission.terms, text });
    if (submission.kind === 'invalid') setValidationError(submission.message);
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setValidationError(undefined);
    setStatus(undefined);
    if (openCnpj()) return;
    const termsMode = applied.terms.length > 0 ? applied.termsMode : 'OU';
    const reference = searchNumberInput(text);
    if (reference) {
      const remaining = terms.filter((term) => term !== reference);
      if (onSearch({ q: '', terms: remaining, termsMode: remaining.length ? termsMode : 'E' }, reference) !== false) setDraft(undefined);
      return;
    }
    if (text === applied.q && text.trim()) {
      if (onSearch({ q: text, terms, termsMode: applied.termsMode }, number) !== false) setDraft(undefined);
      return;
    }
    const submission = parseSearchSubmission(text, terms);
    if (submission.kind === 'invalid') {
      setValidationError(submission.message);
      return;
    }
    if (submission.kind === 'query') {
      const { q, terms, termsMode } = submission;
      if (onSearch({ q, terms, termsMode }, number) !== false) setDraft(undefined);
      return;
    }
    if (onSearch({ q: '', terms: submission.terms, termsMode: submission.terms.length ? termsMode : 'E' }, number) !== false) setDraft(undefined);
  }

  const savedTerms = saved.data?.terms ?? [];
  const savedKeys = new Set(savedTerms.map(normalizeSearchText));
  const newTerms = terms.filter((term) => !savedKeys.has(normalizeSearchText(term)));

  return (
    <form id={TENDERS_SEARCH_FORM_ID} role="search" onSubmit={submitSearch}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 basis-full sm:flex-1">
          <TagInput
            id="tenders-local-search"
            label={label}
            values={tags}
            onChange={(values) => updateDraft({
              number: values.includes(number) ? number : '',
              terms: values.filter((value) => value !== number || terms.includes(value)),
            })}
            placeholder="Objeto, número, processo ou número de controle"
            search={{
              text, error: validationError, onEnter: addKeywords,
              onChange: (value) => updateDraft({ terms, text: value }),
            }}
          />
          {status && <p role="status" className="mt-1 text-xs text-slate-600 dark:text-slate-300">{status}</p>}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" disabled={saving || !saved.data || newTerms.length === 0}
            onClick={() => save.mutate({ operation: 'add', terms: newTerms, token: getToken() })}>
            {saving ? 'Salvando…' : 'Salvar etiquetas'}
          </Button>
          <Button type="submit" className="tenders-primary-search">Buscar</Button>
          <SearchOrderControl {...order} />
        </div>
      </div>
      <div role="group" aria-label="Palavras salvas" className="scrollbar-thin mt-2 flex max-h-20 flex-wrap items-center gap-2 overflow-y-auto px-0.5 text-xs">
        {showCompanySuggestions && <span className="self-center font-semibold">Minhas palavras</span>}
        {saved.isPending && <p role="status">Carregando palavras salvas…</p>}
        {saved.isError && <button type="button" className="text-red-700 underline dark:text-red-300" onClick={() => void saved.refetch()}>Tentar carregar palavras salvas novamente</button>}
        {saved.data && savedTerms.length === 0 && <p className="text-slate-500 dark:text-slate-400">Nenhuma palavra salva.</p>}
        {savedTerms.map((term) => (
          <span key={term} className="inline-flex max-w-full items-center rounded-md border border-slate-200 dark:border-slate-600">
            <button type="button" aria-pressed={selectedKeys.has(normalizeSearchText(term))} onClick={() => toggleKeyword(term)}
              className="break-all rounded-l-md px-2 py-1 hover:text-brand-700 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 dark:aria-pressed:bg-brand-500/20 dark:aria-pressed:text-brand-200">
              {term}
            </button>
            <button type="button" aria-label={`Excluir ${term} das palavras salvas`} disabled={saving}
              className="shrink-0 rounded-r-md px-1.5 py-1 text-slate-500 hover:text-red-700 disabled:opacity-60 dark:text-slate-400 dark:hover:text-red-300"
              onClick={() => save.mutate({ operation: 'remove', terms: [term], token: getToken() })}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        {save.isError && <p role="alert" className="text-red-700 dark:text-red-300">{save.error.message}</p>}
      </div>
      {showCompanySuggestions && access?.permissions.manageCompany && (
        <div className="mt-2 text-xs text-slate-600 dark:text-slate-300">
          <button type="button" aria-expanded={expanded} aria-controls={suggestionsId}
            onClick={() => setExpanded((open) => !open)}
            className="inline-flex items-center gap-1.5 rounded py-1 font-semibold text-teal-700 hover:underline dark:text-teal-300">
            <Sparkles size={14} aria-hidden="true" />
            Sugestões para sua empresa
            <ChevronDown size={14} aria-hidden="true" className={expanded ? 'rotate-180' : ''} />
          </button>
          <div id={suggestionsId} hidden={!expanded} className="mt-1 rounded-lg border border-slate-200 p-2.5 dark:border-slate-700">
            {expanded && (
              <ScreenBoundary>
                <Suspense fallback={<p role="status">Carregando sugestões…</p>}>
                  <CompanyKeywordSuggestions accountId={access.account.id} userId={userId}
                    savedKeys={savedKeys} selectedKeys={selectedKeys} onToggle={toggleKeyword} />
                </Suspense>
              </ScreenBoundary>
            )}
          </div>
        </div>
      )}
    </form>
  );
}
