import { useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { normalizeSearchText } from '@ui/utils/text';
import { changeNoticeInterests, fetchNoticeInterests } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getToken, getUser, selectedTenderAccount } from '../services/session';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { parseSearchSubmission, type SearchText } from '../utils/searchKeywords';
import { TagInput } from './TagInput';

interface TenderSearchFormProps {
  label: string;
  applied: SearchText;
  onSearch: (search: SearchText) => void;
}

interface SearchDraft {
  terms: string[];
  text: string;
}

export function TenderSearchForm({ label, applied, onSearch }: TenderSearchFormProps) {
  const account = selectedTenderAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<SearchDraft>();
  const [validationError, setValidationError] = useState<string>();
  const [showSaved, setShowSaved] = useState(false);
  const [status, setStatus] = useState<string>();

  const interestsKey = tendersQueryKeys.noticeInterests(account, getUser()?.id ?? null);
  const saved = useQuery({
    queryKey: interestsKey,
    queryFn: ({ signal }) => fetchNoticeInterests(signal),
    enabled: showSaved,
  });
  const mutationKey = [...interestsKey, 'change'];
  const saving = useIsMutating({ mutationKey }) > 0;
  const isCurrent = (token: string | null) => getToken() === token && selectedTenderAccount() === account;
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
  const selectedKeys = new Set(terms.map(normalizeSearchText));

  function updateDraft(next: SearchDraft) {
    setDraft(next);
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
    const submission = parseSearchSubmission(text, terms);
    if (submission.kind === 'keywords') updateDraft({ terms: submission.terms, text: '' });
    else if (submission.kind === 'invalid') setValidationError(submission.message);
    else setStatus('Use Buscar para aplicar as exclusões.');
  }

  function toggleSavedTerm(term: string) {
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
    if (text === applied.q && text.trim()) {
      onSearch({ q: text, terms, termsMode: applied.termsMode });
      return;
    }
    const submission = parseSearchSubmission(text, terms);
    if (submission.kind === 'invalid') {
      setValidationError(submission.message);
      return;
    }
    setDraft(undefined);
    if (submission.kind === 'query') {
      const { q, terms, termsMode } = submission;
      onSearch({ q, terms, termsMode });
      return;
    }
    const termsMode = applied.terms.length > 0 ? applied.termsMode : 'OU';
    onSearch({ q: '', terms: submission.terms, termsMode: submission.terms.length ? termsMode : 'E' });
  }

  const savedTerms = saved.data?.terms ?? [];
  const savedKeys = new Set(savedTerms.map(normalizeSearchText));
  const newTerms = terms.filter((term) => !savedKeys.has(normalizeSearchText(term)));

  return (
    <form role="search" onSubmit={submitSearch}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <TagInput
            id="tenders-local-search"
            label={label}
            values={terms}
            onChange={(values) => updateDraft({ terms: values, text })}
            placeholder="Digite um termo e pressione Enter"
            search={{
              text, error: validationError, onEnter: addKeywords,
              onChange: (value) => updateDraft({ terms, text: value }),
            }}
          />
          {status && <p role="status" className="mt-1 text-xs text-slate-600 dark:text-slate-300">{status}</p>}
        </div>
        <Button type="submit" className="tenders-primary-search">Buscar</Button>
      </div>
      <details className="mt-1.5 text-xs" onToggle={(event) => setShowSaved(event.currentTarget.open)}>
        <summary className="w-fit cursor-pointer rounded font-semibold text-brand-700 focus-visible:outline focus-visible:outline-2 dark:text-brand-300">
          Palavras salvas
        </summary>
        {showSaved && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {saved.isPending && <p role="status">Carregando palavras salvas…</p>}
            {saved.isError && <button type="button" className="text-red-700 underline dark:text-red-300" onClick={() => void saved.refetch()}>Tentar carregar novamente</button>}
            {saved.isSuccess && (
              <>
                {savedTerms.length === 0 && <p className="text-slate-500 dark:text-slate-400">Nenhuma palavra salva.</p>}
                {savedTerms.map((term) => (
                  <span key={term} className="inline-flex max-w-full items-center rounded-md border border-slate-200 dark:border-slate-600">
                    <button type="button" aria-pressed={selectedKeys.has(normalizeSearchText(term))} onClick={() => toggleSavedTerm(term)}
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
                <Button type="button" variant="secondary" size="sm" disabled={saving || newTerms.length === 0}
                  onClick={() => save.mutate({ operation: 'add', terms: newTerms, token: getToken() })}>
                  {saving ? 'Salvando…' : 'Salvar etiquetas'}
                </Button>
              </>
            )}
            {save.isError && <p role="alert" className="text-red-700 dark:text-red-300">{save.error.message}</p>}
          </div>
        )}
      </details>
    </form>
  );
}
