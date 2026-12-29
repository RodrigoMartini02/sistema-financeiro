import type { ProposalEvidence } from './proposalAnalysisTypes';

/** O texto de um arquivo do edital, por página (uma só quando o arquivo não tem página). */
export interface NoticeText { id: number; pages: string[] }

const MAX_EXCERPT = 650;
// Com 40 letras o começo do item já é único: o fim do trecho pode ter atravessado o rodapé da página.
const ENOUGH_LETTERS = 40;
const MIN_LETTERS = 10;
const MAX_OCCURRENCES = 60;
const CLAUSE_WINDOW = 6_000;

/** Só letras e números, sem acento nem maiúscula: compara nomes e trechos escritos de jeitos diferentes. */
export function lettersOf(text: string | null | undefined): string {
  return (text ?? '').normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

/** As letras do texto com a posição de cada uma no original. */
function searchable(text: string) {
  const letters: string[] = [];
  const positions: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    for (const letter of lettersOf(text[index])) {
      letters.push(letter);
      positions.push(index);
    }
  }
  return { letters: letters.join(''), positions };
}

interface IndexedText { id: number; text: string; starts: number[]; letters: string; positions: number[] }

function indexText({ id, pages }: NoticeText): IndexedText {
  const starts: number[] = [];
  let length = 0;
  for (const page of pages) {
    starts.push(length);
    length += page.length + 1;
  }
  const text = pages.join('\n');
  return { id, text, starts, ...searchable(text) };
}

const lineNumber = /(?:^|\n)[ \t]*(?:item\s+)?(\d{1,2}(?:\.\d{1,3})*)(?=[.)\s–-])/gi;
const lineLetter = /(?:^|\n)[ \t]*["“'(]?([a-z](?:\.\d{1,2})?)["”']?[ \t]*[)–.-]/gi;

/** O número do item está no começo do trecho ou é a última numeração antes dele. */
function hasClause(text: string, start: number, clause: string): boolean {
  const before = text.slice(Math.max(0, start - CLAUSE_WINDOW), start + 24);
  const annex = /anexo\s+([ivxlc]+|\d+|[a-z])\b/i.exec(clause)?.[1];
  const number = /\d+(?:\.\d+)*/.exec(clause)?.[0];
  if (annex && (!number || number === annex)) {
    const named = [...before.matchAll(/anexo\s+([ivxlc]+|\d+|[a-z])\b/gi)].at(-1)?.[1];
    return named?.toLowerCase() === annex.toLowerCase();
  }
  if (!number) return false;
  // Uma data ou uma lei no começo da linha também parece numeração: valem as três últimas, desde que o texto não tenha
  // passado para outro item do mesmo capítulo.
  const numbers = [...before.matchAll(lineNumber)].slice(-3).map((match) => match[1]!);
  const chapter = number.split('.')[0]!;
  const inside = numbers.includes(number) && numbers.slice(numbers.lastIndexOf(number) + 1)
    .every((next) => next.startsWith(number + '.') || next.split('.')[0] !== chapter);
  const letter = /(?:^|[\s.,)"“])([a-z](?:\.\d{1,2})?)["”]?\)?$/i.exec(clause.trim())?.[1]?.toLowerCase();
  if (!letter) return inside;
  const letters = [...before.matchAll(lineLetter)].slice(-2).map((match) => match[1]!.toLowerCase());
  return inside && letters.includes(letter);
}

/** O texto do próprio edital, do começo do trecho até o item seguinte. */
function readExcerpt(text: string, start: number, end: number): string {
  const rest = text.slice(end, start + MAX_EXCERPT);
  const next = /\n\s*(?:\d{1,2}(?:\.\d{1,3})+\.?|\d{1,2}\.|[a-z]\))\s/i.exec(rest);
  const stop = next ? end + next.index : start + MAX_EXCERPT;
  // As reticências avisam que o item continua: a releitura não pode tomar o corte por mudança no edital.
  return text.slice(start, stop).replace(/\s+/g, ' ').trim() + (!next && stop < text.length ? '…' : '');
}

/**
 * Acha no texto do edital o trecho que a IA copiou. A página e o número do item saem daqui: a IA costuma errar a página,
 * mas copia o trecho certo.
 */
export function createExcerptFinder(texts: readonly NoticeText[]) {
  let indexed: IndexedText[] | undefined;

  return (evidence: Omit<ProposalEvidence, 'verified' | 'clauseVerified'>): ProposalEvidence => {
    indexed ??= texts.map(indexText);
    const { letters } = searchable(evidence.excerpt);
    const found: { file: IndexedText; start: number; end: number; page: number; clause: boolean }[] = [];
    const needles = [letters, letters.slice(0, ENOUGH_LETTERS)].filter((needle) => needle.length >= MIN_LETTERS);
    for (const needle of needles) {
      if (found.length) break;
      for (const file of indexed) {
        for (let at = file.letters.indexOf(needle); at >= 0 && found.length < MAX_OCCURRENCES; at = file.letters.indexOf(needle, at + 1)) {
          const start = file.positions[at]!;
          found.push({
            file, start, end: file.positions[at + needle.length - 1]! + 1,
            page: file.starts.filter((offset) => offset <= start).length,
            clause: evidence.clause !== null && hasClause(file.text, start, evidence.clause),
          });
        }
      }
    }
    const distance = (candidate: (typeof found)[number]) => (candidate.clause ? 0 : 1_000_000)
      + (candidate.file.id === evidence.source ? 0 : 10_000) + Math.abs(candidate.page - evidence.page);
    const [best] = found.sort((left, right) => distance(left) - distance(right));
    if (!best) return { ...evidence, verified: false, clauseVerified: false };
    return {
      source: best.file.id, page: best.page, clause: evidence.clause, excerpt: readExcerpt(best.file.text, best.start, best.end),
      verified: true, clauseVerified: best.clause,
    };
  };
}
