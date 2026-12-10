import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { replaceNoticeInterests } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getToken, selectedTenderAccount } from '../services/session';
import type { NoticeInterests, SearchTermsMode } from '../types';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { parseSearchSubmission, uniqueSearchKeywords } from '../utils/searchKeywords';
import { TagInput } from './TagInput';

interface TenderSearchFormProps {
  label: string;
  appliedText?: string;
  appliedTerms?: readonly string[];
  appliedTermsMode: SearchTermsMode;
  contextual?: boolean;
  onSearch: (q: string, termsMode: SearchTermsMode, useInterests: boolean, hasInterests?: boolean) => void;
}

interface SearchDraft {
  terms?: string[];
  text: string;
}

export function TenderSearchForm({ label, appliedText, appliedTerms, appliedTermsMode, contextual = false, onSearch }: TenderSearchFormProps) {
  const account = selectedTenderAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const currentTerms = useMemo(() => appliedTerms && uniqueSearchKeywords(appliedTerms), [appliedTerms]);
  const [lastApplied, setLastApplied] = useState(currentTerms ?? []);
  const [draft, setDraft] = useState<SearchDraft | null>(null);
  const [validationError, setValidationError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const latestSearch = useRef(onSearch);
  useLayoutEffect(() => { latestSearch.current = onSearch; }, [onSearch]);
  useEffect(() => {
    if (currentTerms !== undefined) setLastApplied(currentTerms);
  }, [currentTerms]);

  const interestsKey = tendersQueryKeys.noticeInterests(account);
  const mutationKey = [...interestsKey, 'replace'];
  const saving = useIsMutating({ mutationKey }) > 0;
  const isCurrent = (token: string | null) => getToken() === token && selectedTenderAccount() === account;
  const save = useMutation({
    mutationKey,
    mutationFn: ({ terms, token }: { terms: string[]; token: string | null }) => {
      if (!isCurrent(token)) throw new Error('A conta mudou. Tente buscar de novo.');
      return replaceNoticeInterests(terms);
    },
    onSuccess: async (data, { token }) => {
      if (!isCurrent(token)) return;
      const relatedQueries = {
        queryKey: tendersQueryKeys.all,
        predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
          queryKey[4] === account && (queryKey[1] === 'notices' || queryKey[1] === 'contracts') &&
          typeof queryKey[3] === 'string' && new URLSearchParams(queryKey[3]).get('myInterests') === 'true',
      };
      if (queryClient.getQueryData<NoticeInterests>(interestsKey)?.updatedAt === data.updatedAt) {
        void queryClient.refetchQueries({
          ...relatedQueries,
          type: 'active',
          predicate: (query) => relatedQueries.predicate(query) && query.state.status === 'error',
        });
        return;
      }
      await queryClient.cancelQueries(relatedQueries);
      if (!isCurrent(token)) return;
      queryClient.setQueryData(interestsKey, data);
      void queryClient.invalidateQueries({ ...relatedQueries, refetchType: 'none' });
    },
  });

  const terms = draft?.terms ?? currentTerms ?? lastApplied;
  const text = draft?.text ?? appliedText ?? '';
  const error = validationError ?? save.error?.message;
  function updateDraft(next: SearchDraft) {
    setDraft(next);
    setValidationError(undefined);
    setStatus(undefined);
    if (save.isError) save.reset();
  }

  function openCnpj(): boolean {
    const cnpj = cnpjFromSearchText(text);
    if (!cnpj) return false;
    navigate(cnpjPagePath(cnpj));
    return true;
  }

  function addKeywords() {
    if (saving || !text.trim() || openCnpj()) return;
    const submission = parseSearchSubmission(text, false, terms);
    if (submission.kind === 'keywords') updateDraft({ terms: submission.terms, text: '' });
    else if (submission.kind === 'invalid') setValidationError(submission.message);
    else setStatus('Use Buscar para aplicar as exclusões.');
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (queryClient.isMutating({ mutationKey })) return;
    setValidationError(undefined);
    setStatus(undefined);
    save.reset();
    if (openCnpj()) return;
    if (draft === null && appliedText?.trim()) {
      onSearch(appliedText, appliedTermsMode, false);
      return;
    }
    const submission = parseSearchSubmission(text, contextual, terms);
    if (submission.kind === 'invalid') {
      setValidationError(submission.message);
      return;
    }
    if (submission.kind === 'query') {
      setDraft(null);
      onSearch(submission.q, submission.termsMode, false);
      return;
    }
    const token = getToken();
    save.mutate({ terms: submission.terms, token }, {
      onSuccess: () => {
        if (!isCurrent(token)) return;
        setDraft(null);
        latestSearch.current('', 'E', true, submission.terms.length > 0);
      },
    });
  }

  return (
    <form role="search" onSubmit={submitSearch}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <TagInput
            id="tenders-local-search"
            label={label}
            values={terms}
            onChange={(values) => updateDraft({ terms: values, text })}
            disabled={saving}
            placeholder="Digite um termo e pressione Enter"
            search={{
              text, error, onEnter: addKeywords,
              onChange: (value) => updateDraft({ terms: draft?.terms, text: value }),
            }}
          />
          {status && !error && <p role="status" className="mt-1 text-xs text-slate-600 dark:text-slate-300">{status}</p>}
        </div>
        <Button type="submit" className="tenders-primary-search" disabled={saving}>
          {saving ? 'Salvando…' : 'Buscar'}
        </Button>
      </div>
    </form>
  );
}
