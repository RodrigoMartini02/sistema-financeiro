import { normalizeSearchText } from '@ui/utils/text';
import type { SearchTermsMode } from '../types';

export const SEARCH_SCOPE_PARAM = 'recorte';

type SearchSubmission =
  | { kind: 'keywords'; terms: string[] }
  | { kind: 'query'; q: string; termsMode: SearchTermsMode }
  | { kind: 'invalid'; message: string };

const QUOTED_TEXT = /"(?:[^"]|"")*"/g;
const EXCLUSION = /(?:^|[\s,])-(?=\S)/;
const MAX_KEYWORDS = 30;

export function uniqueSearchKeywords(values: readonly string[]): string[] {
  const terms = new Map<string, string>();
  for (const value of values) {
    const term = value.trim().replace(/\s+/g, ' ');
    const key = normalizeSearchText(term);
    if (key && !terms.has(key)) terms.set(key, term);
  }
  return [...terms.values()];
}

export function readContextSearchKeywords(q: string, termsMode: SearchTermsMode): string[] | undefined {
  if (termsMode !== 'OU' || !/^"[^"]*"(?:\s+"[^"]*")*$/.test(q)) return undefined;
  return Array.from(q.matchAll(/"([^"]*)"/g), ([, term]) => term);
}

function quotedQueryTerms(terms: readonly string[]): string {
  return terms.map((term) => `"${term.replace(/"/g, ' ')}"`).join(' ');
}

function explicitQuery(q: string, termsMode: SearchTermsMode): SearchSubmission {
  return q.length <= 500
    ? { kind: 'query', q, termsMode }
    : { kind: 'invalid', message: 'A busca aceita até 500 caracteres.' };
}

export function parseSearchSubmission(text: string, contextual: boolean, selectedTerms: readonly string[] = []): SearchSubmission {
  const query = text.trim();
  const unquoted = query.replace(QUOTED_TEXT, '"');
  if ((query.match(/"/g)?.length ?? 0) % 2 !== 0) {
    return { kind: 'invalid', message: 'Feche as aspas antes de buscar.' };
  }
  if (EXCLUSION.test(unquoted)) {
    const q = query.replace(/"(?:[^"]|"")*"|,/g, (match) => match === ',' ? ' ' : match);
    return selectedTerms.length > 0 ? explicitQuery(`${quotedQueryTerms(selectedTerms)} ${q}`, 'OU') : explicitQuery(q, 'E');
  }

  const entries = query.match(/(?:"(?:[^"]|"")*"|[^",])+/g) ?? [];
  const pending = uniqueSearchKeywords(entries.map((entry) => entry.trim().replace(/^"((?:[^"]|"")*)"$/, '$1').replace(/""/g, '"')));
  if ((query && pending.length === 0) || pending.some((term) => term.length < 2 || term.length > 80)) {
    return { kind: 'invalid', message: 'Cada palavra-chave deve ter de 2 a 80 caracteres.' };
  }
  const terms = uniqueSearchKeywords([...selectedTerms, ...pending]);
  if (terms.length > MAX_KEYWORDS) {
    return { kind: 'invalid', message: `A busca aceita até ${MAX_KEYWORDS} palavras-chave.` };
  }
  if (!contextual) return { kind: 'keywords', terms };
  return explicitQuery(quotedQueryTerms(terms), 'OU');
}

export function usesSearchInterests(params: URLSearchParams, filterParams: readonly string[]): boolean {
  if (params.get('q')?.trim() || params.has('busca')) return false;
  const scope = params.get(SEARCH_SCOPE_PARAM);
  if (scope === 'ramo' || scope === 'todos') return scope === 'ramo';
  return !filterParams.some((key) => params.has(key));
}

export function withSearchInterests(apiQuery: string): string {
  const query = new URLSearchParams(apiQuery);
  query.set('myInterests', 'true');
  return query.toString();
}
