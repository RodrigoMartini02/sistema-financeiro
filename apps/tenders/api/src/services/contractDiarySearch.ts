import { municipalCatalogIndex, type MunicipalArchiveTerm } from '../contractStore/municipalRecords';
import type { ObjectStorage } from '../objectStorage';
import type { ContractSearchFilters } from './contractSearch';
import { numberGroupsOf } from './noticeSearch';
import { keywordComparisonKey } from './searchText';

export interface ContractDocumentMatches {
  terms: string[][];
  excluded: string[][];
  numbers: string[];
}

function searchable(value: string) {
  return ' ' + keywordComparisonKey(value).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
}

function matches(text: string, term: string) {
  const word = searchable(term);
  if (text.includes(word)) return true;
  const plural: Record<string, string> = { aditivos: 'aditivo', apostilamentos: 'apostilamento',
    rescisoes: 'rescisao', retificacoes: 'retificacao' };
  const singular = plural[word.trim()];
  return Boolean(singular && text.includes(' ' + singular + ' '));
}

export function matchesContractDocuments(terms: MunicipalArchiveTerm[], filters: ContractSearchFilters) {
  const text = terms.map((term) => searchable([term.label, term.description, term.number, term.publishedAt].filter(Boolean).join(' ')));
  const positive = filters.criteria.terms.filter((term) => term.trim() !== '').map((term) => text.some((part) => matches(part, term)));
  const excluded = filters.criteria.excludedTerms.filter((term) => term.trim() !== '').map((term) => text.some((part) => matches(part, term)));
  const anchors = filters.criteria.terms.filter((term) => /\b(?:aditiv|apostil|rescis|retific)\w*/.test(keywordComparisonKey(term)));
  const reference = filters.numberReference;
  const numbers = anchors.length > 0 && filters.numberGroups.length > 0 && (!reference || reference.field === 'numberOrProcess')
    && terms.some((term) => {
      if (!term.number || !anchors.some((anchor) => matches(searchable(term.label), anchor))) return false;
      const groups = numberGroupsOf(term.number + ' ' + (term.publishedAt?.slice(0, 4) ?? ''));
      return filters.numberGroups.every((group) => groups.includes(group));
    });
  return { positive, excluded, numbers };
}

export async function contractDocumentMatches(storage: ObjectStorage | null | undefined, filters: ContractSearchFilters): Promise<ContractDocumentMatches | undefined> {
  if (!storage || (!filters.criteria.terms.length && !filters.criteria.excludedTerms.length)) return undefined;
  const catalog = await municipalCatalogIndex(storage, true);
  if (!catalog) return undefined;
  const answer: ContractDocumentMatches = {
    terms: filters.criteria.terms.filter((term) => term.trim() !== '').map(() => []),
    excluded: filters.criteria.excludedTerms.filter((term) => term.trim() !== '').map(() => []), numbers: [],
  };
  for (const [key, record] of catalog.contracts) {
    const found = matchesContractDocuments(record.terms, filters);
    found.positive.forEach((match, index) => { if (match) answer.terms[index]!.push(key); });
    found.excluded.forEach((match, index) => { if (match) answer.excluded[index]!.push(key); });
    if (found.numbers) answer.numbers.push(key);
  }
  return answer;
}
