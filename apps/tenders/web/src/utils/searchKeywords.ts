import { normalizeSearchText } from '@ui/utils/text';
import type { SearchTermsMode } from '../types';

export interface SearchText {
  q: string;
  terms: string[];
  termsMode: SearchTermsMode;
}

export function hasSearchText({ q, terms }: SearchText): boolean {
  return q.trim().length > 0 || terms.length > 0;
}

type SearchSubmission =
  | { kind: 'keywords'; terms: string[] }
  | ({ kind: 'query' } & SearchText)
  | { kind: 'invalid'; message: string };

const QUOTED_TEXT = /"(?:[^"]|"")*"/g;
const EXCLUSION = /(?:^|[\s,])-(?=\S)/;
const MAX_KEYWORDS = 30;

export function searchNumberInput(text: string): string | null {
  const value = text.trim();
  if (value.length > 60 || !/\d/.test(value)) return null;
  const explicit = /^(?:(?:n[uú]mero|controle(?: pncp)?)\s*:\s*|n[.º°]+\s*)(.+)$/iu.exec(value);
  if (explicit?.[1] && /\d/.test(explicit[1])) return explicit[1];
  const normalized = normalizeSearchText(value);
  const numeric = /^\d[\d./\s-]*$/.test(normalized);
  const lettered = /^[a-z]{1,8}\d{1,16}\s*\/\s*\d{4}$/.test(normalized);
  const labeled = /^(?:edital|pregao(?: (?:eletronico|presencial))?|contrato|processo(?: administrativo)?|pe|sei)\s*:?\s+(?:n(?:[.º°o]+ *| +))?(?:[a-z]{1,8}\s*)?\d[\d./\s-]*$/.test(normalized);
  return numeric || lettered || labeled ? value : null;
}

export function uniqueSearchKeywords(values: readonly string[]): string[] {
  const terms = new Map<string, string>();
  for (const value of values) {
    const term = value.trim().replace(/\s+/g, ' ');
    const key = normalizeSearchText(term);
    if (key && !terms.has(key)) terms.set(key, term);
  }
  return [...terms.values()];
}

export function readQuotedKeywords(q: string, termsMode: SearchTermsMode): string[] | undefined {
  if (termsMode !== 'OU' || !/^"[^"]*"(?:\s+"[^"]*")*$/.test(q)) return undefined;
  return Array.from(q.matchAll(/"([^"]*)"/g), ([, term]) => term);
}

function explicitQuery(q: string, terms: string[]): SearchSubmission {
  return q.length <= 500
    ? { kind: 'query', q, terms, termsMode: terms.length > 0 ? 'OU' : 'E' }
    : { kind: 'invalid', message: 'A busca aceita até 500 caracteres.' };
}

export function parseSearchSubmission(text: string, selectedTerms: readonly string[] = []): SearchSubmission {
  const query = text.trim();
  const unquoted = query.replace(QUOTED_TEXT, '"');
  if ((query.match(/"/g)?.length ?? 0) % 2 !== 0) {
    return { kind: 'invalid', message: 'Feche as aspas antes de buscar.' };
  }
  if (EXCLUSION.test(unquoted)) {
    const q = query.replace(/"(?:[^"]|"")*"|,/g, (match) => match === ',' ? ' ' : match);
    return explicitQuery(q, [...selectedTerms]);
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
  return { kind: 'keywords', terms };
}
