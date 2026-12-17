import { RequestInputError } from '../utils/requestInput';

// Texto da busca da tela (`q`) convertido nos termos da busca salva, para as
// duas usarem a mesma regra (escopo, seção 7.3):
// - "frase exata" vira um termo;
// - -palavra ou -"frase" vira exclusão;
// - as outras palavras viram termos soltos.

export const MAX_SEARCH_TEXT_LENGTH = 500;
export const MAX_TERMS = 30;
export const MIN_TERM_LENGTH = 2;
export const MAX_TERM_LENGTH = 80;

export interface ParsedSearchText {
  terms: string[];
  excludedTerms: string[];
}

export interface SearchNumberReference {
  value: string;
  year: number | null;
  field: 'control' | 'number' | 'process' | 'numberOrProcess';
  purchaseLabel?: true;
  letteredNumber?: string;
}

const TOKEN_PATTERN = /(-?)"([^"]*)"|(\S+)/g;

function addUnique(target: string[], term: string): void {
  const key = term.toLocaleLowerCase('pt-BR');
  if (!target.some((existing) => existing.toLocaleLowerCase('pt-BR') === key)) {
    target.push(term);
  }
}

export function normalizeTerms(values: readonly string[]): string[] {
  const terms: string[] = [];
  for (const value of values) {
    const term = value.trim().replace(/\s+/g, ' ');
    if (term) addUnique(terms, term);
  }
  return terms;
}

export function keywordComparisonKey(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').trim();
}

// Famílias de adjetivos testadas no contexto de Licitações. Trocar qualquer final
// em o/a misturaria palavras de sentidos diferentes, como diário e diária.
const GENDERED_ADJECTIVE_BASES = new Set(['tributari', 'orcamentari', 'previdenciari', 'licitatori']);
const MAX_INTERACTIVE_TERM_FORMS = 4;

function alternateAdjective(part: string): string {
  const match = /^([^\p{L}\p{M}]*)([\p{L}\p{M}]+)([^\p{L}\p{M}]*)$/u.exec(part);
  if (!match) return part;
  const [, prefix = '', word = '', suffix = ''] = match;
  const gender = /^(.*)([oa])(s?)$/.exec(keywordComparisonKey(word));
  const [, base = '', ending, plural = ''] = gender ?? [];
  if (!GENDERED_ADJECTIVE_BASES.has(base)) return part;
  return `${prefix}${base}${ending === 'o' ? 'a' : 'o'}${plural}${suffix}`;
}

/** Alternativas positivas do mesmo termo. Preserva a frase e limita a expansão. */
export function interactiveTermForms(term: string): string[] {
  const parts = term.split(/(\s+)/u);
  const alternate = parts.map(alternateAdjective);
  const alternatePhrase = alternate.join('');
  if (alternatePhrase === term) return [term];

  const forms = new Set([term, alternatePhrase]);
  for (const [index, part] of parts.entries()) {
    if (forms.size >= MAX_INTERACTIVE_TERM_FORMS) break;
    if (part !== alternate[index]) {
      forms.add(parts.map((value, position) => position === index ? alternate[index] : value).join(''));
    }
  }
  return [...forms];
}

/**
 * Termos com menos de 2 caracteres são ignorados (ex.: "a", "-"). Termo com
 * mais de 80 caracteres ou mais de 30 termos (ou exclusões) recusam a busca.
 */
export function parseSearchText(text: string): ParsedSearchText {
  const terms: string[] = [];
  const excludedTerms: string[] = [];

  for (const match of text.matchAll(TOKEN_PATTERN)) {
    const [, quotedMinus, quoted, bare] = match;
    let excluded: boolean;
    let rawTerm: string;
    if (quoted !== undefined) {
      excluded = quotedMinus === '-';
      rawTerm = quoted;
    } else {
      const word = (bare ?? '').replaceAll('"', '');
      excluded = word.startsWith('-');
      rawTerm = excluded ? word.slice(1) : word;
    }

    const term = rawTerm.trim().replace(/\s+/g, ' ');
    if (term.length < MIN_TERM_LENGTH) {
      continue;
    }
    if (term.length > MAX_TERM_LENGTH) {
      throw new RequestInputError(`Cada termo da busca pode ter até ${MAX_TERM_LENGTH} caracteres.`);
    }
    addUnique(excluded ? excludedTerms : terms, term);
  }

  if (terms.length > MAX_TERMS || excludedTerms.length > MAX_TERMS) {
    throw new RequestInputError(`A busca aceita até ${MAX_TERMS} termos e ${MAX_TERMS} exclusões.`);
  }
  return { terms, excludedTerms };
}
