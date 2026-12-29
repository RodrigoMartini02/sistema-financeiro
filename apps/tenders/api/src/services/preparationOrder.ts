import type { ChecklistItem } from './preparationRules';

// A ordem das exigências é a do edital: o corpo pelo número do item, depois os anexos e, por último, o que não tem número.

const ROMAN: Readonly<Record<string, number>> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const ANNEX_MARK = /\b(?:anexo|apendice|adendo)\s+([ivxlc]+|\d+|[a-z])\b/;
const ANNEX = /\b(?:anexo|apendice|adendo)\b|\btermo de referencia\b/;
/** Palavras que só dizem o que é o número ("item 8.2, alínea b"). */
const CLAUSE_WORDS = /termo de referencia|\b(?:sub)?ite(?:m|ns)\b|\bclausula\b|\balinea\b|\bletra\b/g;

/** O termo de referência primeiro, depois I, II, III ou A, B, C. */
function annexOrder(name: string): number {
  if (name.includes('termo de referencia')) return 0;
  const mark = ANNEX_MARK.exec(name)?.[1];
  if (!mark) return Number.MAX_SAFE_INTEGER;
  if (/^\d+$/.test(mark)) return Number(mark);
  if (mark.length === 1 && !'ivx'.includes(mark)) return mark.charCodeAt(0) - 96;
  const values = [...mark].map((letter) => ROMAN[letter] ?? 0);
  return values.reduce((total, value, index) => total + (value < (values[index + 1] ?? 0) ? -value : value), 0);
}

const plainText = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function positionOf(item: ChecklistItem) {
  // "8.3.2 / 11.6.2" fica no primeiro lugar em que aparece.
  const reference = plainText(item.reference).split(/\s+\/\s+/)[0] ?? '';
  // Quem corrigiu o número disse onde o item está: o anexo lido pela IA não vale mais.
  const readAnnex = item.edits?.includes('reference') ? '' : plainText(item.source?.annex ?? '');
  const annex = ANNEX.test(reference) ? reference : readAnnex;
  const parts = (reference.replace(ANNEX_MARK, ' ').replace(CLAUSE_WORDS, ' ').match(/\d+|[a-z]+/g) ?? [])
    .map((part) => /^\d/.test(part) ? Number(part) : part);
  return {
    section: annex ? 1 : typeof parts[0] === 'number' ? 0 : 2,
    annex: annex ? annexOrder(annex) : 0,
    parts,
    // Vários anexos pedidos no mesmo item ("7.2.5") seguem o número do modelo.
    model: item.officialModel ? annexOrder(plainText(item.officialModel)) : 0,
    page: item.source?.evidence.page ?? 0,
  };
}

type Position = ReturnType<typeof positionOf>;

/** 8.2 antes de 8.10; "9.1 a" antes de "9.1.1". */
function compareParts(left: Position['parts'], right: Position['parts']): number {
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const [a, b] = [left[index], right[index]];
    if (a === b) continue;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
    return typeof a === 'string' ? -1 : 1;
  }
  return 0;
}

export function sortByNotice<T extends { item: ChecklistItem }>(rows: readonly T[]): T[] {
  return rows.map((row) => ({ row, at: positionOf(row.item) }))
    .sort(({ at: left }, { at: right }) => left.section - right.section || left.annex - right.annex
      || compareParts(left.parts, right.parts) || left.model - right.model || left.page - right.page)
    .map(({ row }) => row);
}
