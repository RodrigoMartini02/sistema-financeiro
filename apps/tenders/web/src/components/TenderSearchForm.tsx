import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { replaceNoticeInterests } from '../services/noticesService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getToken, selectedTenderAccount } from '../services/session';
import type { NoticeInterests, SearchTermsMode } from '../types';
import { cnpjFromSearchText, cnpjPagePath } from '../utils/cnpj';
import { parseSearchSubmission } from '../utils/searchKeywords';

interface TenderSearchFormProps {
  label: string;
  appliedText?: string;
  contextual?: boolean;
  onSearch: (q: string, termsMode: SearchTermsMode, useInterests: boolean, hasInterests?: boolean) => void;
}

export function TenderSearchForm({ label, appliedText, contextual = false, onSearch }: TenderSearchFormProps) {
  const account = selectedTenderAccount();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [lastApplied, setLastApplied] = useState(appliedText ?? '');
  const [draft, setDraft] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string>();
  const errorId = useId();
  const latestSearch = useRef(onSearch);
  useLayoutEffect(() => { latestSearch.current = onSearch; }, [onSearch]);
  useEffect(() => {
    if (appliedText !== undefined) setLastApplied(appliedText);
  }, [appliedText]);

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

  const text = draft ?? appliedText ?? lastApplied;
  const error = validationError ?? save.error?.message;
  function submitSearch(event: FormEvent) {
    event.preventDefault();
    if (queryClient.isMutating({ mutationKey })) return;
    setValidationError(undefined);
    save.reset();
    const cnpj = cnpjFromSearchText(text);
    if (cnpj) {
      navigate(cnpjPagePath(cnpj));
      return;
    }
    const submission = parseSearchSubmission(text, contextual);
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
      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">{label}</span>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="tenders-local-search"
            type="search"
            value={text}
            readOnly={saving}
            onChange={(event) => {
              setDraft(event.target.value);
              setValidationError(undefined);
              if (save.isError) save.reset();
            }}
            aria-describedby={error ? errorId : undefined}
            placeholder="Ex. software, sistemas, gestão escolar"
            className="tenders-primary-search w-full border bg-white pl-11 pr-3 text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100"
          />
        </label>
        <Button type="submit" className="tenders-primary-search" disabled={saving}>
          {saving ? 'Salvando…' : 'Buscar'}
        </Button>
      </div>
      {error && <p id={errorId} role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
    </form>
  );
}
