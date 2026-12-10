import type { SearchTermsMode } from '../types';

export const SEARCH_SCOPE_PARAM = 'recorte';

type SearchSubmission =
  | { kind: 'keywords'; terms: string[] }
  | { kind: 'query'; q: string; termsMode: SearchTermsMode }
  | { kind: 'invalid'; message: string };

const QUOTED_TEXT = /"(?:[^"]|"")*"/g;
const EXCLUSION = /(?:^|[\s,])-(?=\S)/;

export function formatSearchKeywords(terms: readonly string[]): string {
  return terms.map((term) => /[",]/.test(term) || EXCLUSION.test(term)
    ? `"${term.replace(/"/g, '""')}"`
    : term).join(', ');
}

export function formatContextSearch(q: string, termsMode: SearchTermsMode): string {
  if (termsMode !== 'OU' || !/^"[^"]*"(?:\s+"[^"]*")*$/.test(q)) return q;
  return formatSearchKeywords(Array.from(q.matchAll(/"([^"]*)"/g), ([, term]) => term));
}

export function parseSearchSubmission(text: string, contextual: boolean): SearchSubmission {
  const query = text.trim();
  const unquoted = query.replace(QUOTED_TEXT, '"');
  if ((query.match(/"/g)?.length ?? 0) % 2 !== 0) {
    return { kind: 'invalid', message: 'Feche as aspas antes de buscar.' };
  }
  if (EXCLUSION.test(unquoted)) {
    const q = query.replace(/"(?:[^"]|"")*"|,/g, (match) => match === ',' ? ' ' : match);
    return q.length <= 500
      ? { kind: 'query', q, termsMode: 'E' }
      : { kind: 'invalid', message: 'A busca aceita até 500 caracteres.' };
  }

  const entries = query.match(/(?:"(?:[^"]|"")*"|[^",])+/g) ?? [];
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const trimmed = entry.trim();
    const term = trimmed.replace(/^"((?:[^"]|"")*)"$/, '$1').replace(/""/g, '"').trim().replace(/\s+/g, ' ');
    const folded = term.toLocaleLowerCase('pt-BR');
    if (term && !seen.has(folded)) {
      terms.push(term);
      seen.add(folded);
    }
  }
  if ((query && terms.length === 0) || terms.some((term) => term.length < 2 || term.length > 80)) {
    return { kind: 'invalid', message: 'Cada palavra-chave deve ter de 2 a 80 caracteres.' };
  }
  if (terms.length > 30) {
    return { kind: 'invalid', message: 'A busca aceita até 30 palavras-chave.' };
  }
  if (!contextual) return { kind: 'keywords', terms };

  const q = terms.map((term) => `"${term.replace(/"/g, ' ')}"`).join(' ');
  return q.length <= 500
    ? { kind: 'query', q, termsMode: 'OU' }
    : { kind: 'invalid', message: 'A busca aceita até 500 caracteres.' };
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
