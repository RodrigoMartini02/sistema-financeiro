import { getBrasiliaTodayIso, isValidIsoDate } from './dates';

const titles: Record<string, RegExp> = {
  CERTIDAO_FEDERAL: /certidao\s+(?:negativa|positiva(?:\s+com\s+efeitos?\s+de\s+negativa)?)\s+de\s+debitos\s+relativos\s+a\s+creditos\s+tributarios\s+federais/,
  CERTIDAO_TRABALHISTA: /certidao\s+(?:negativa|positiva(?:\s+com\s+efeitos?\s+de\s+negativa)?)\s+de\s+debitos\s+trabalhistas/,
  CERTIDAO_FGTS: /certificado\s+de\s+regularidade\s+do\s+fgts/,
};
const cnpjPattern = /\b(?:cnpj|inscricao)\s*:?\s*([a-z0-9]{2}\.[a-z0-9]{3}\.[a-z0-9]{3}\/[a-z0-9]{4}-\d{2}|\d{14})(?!\d)/g;
const months = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];
const numericDate = String.raw`\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{4}`;
const printedDate = String.raw`(?:${numericDate}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:${months.join('|')})(?:\s+de)?\s+\d{4})(?!\d)`;
const issueLabel = String.raw`(?:data\s+(?:(?:de|da)\s+)?(?:emissao|expedicao)|emissao|expedicao|expedid[oa]\s+em|emitid[oa](?:\s+(?:em|no\s+dia|as\s+\d{2}:\d{2}(?::\d{2})?\s+do\s+dia))?)`;
const endLabel = String.raw`(?:valid[oa][ \t]+ate|validade\s+ate|(?:data\s+de\s+)?vencimento|vigencia\s+ate|fim\s+da\s+vigencia|termino\s+da\s+vigencia|(?:vence|expira)\s+em)(?:\s+(?:o\s+)?dia)?`;
const labelSeparator = String.raw`\s*[:\-–]?\s*`;
const intervalSeparator = String.raw`(?:\s+(?:a|ate)(?:\s+|$)|\s*[-–]\s*)`;
const dateLabel = String.raw`(?:data\s+(?:de\s+)?)?validade`;
const genericIssue = new RegExp(String.raw`\b${issueLabel}${labelSeparator}(${printedDate})`, 'g');
const genericEnd = new RegExp(String.raw`\b${endLabel}${labelSeparator}(${printedDate})`, 'g');
const validityPeriod = new RegExp(String.raw`\b(?:${dateLabel}|(?:periodo\s+de\s+)?vigencia)${labelSeparator}(?:de\s+)?(${printedDate})${intervalSeparator}(${printedDate})`, 'g');
const singleValidity = new RegExp(String.raw`\b${dateLabel}${labelSeparator}(${printedDate})(?!${intervalSeparator})`, 'g');
const documentSubject = String.raw`(?:est[ae]|[oa]\s+presente)\s+(?:certidao|certificado|documento|declaracao|procuracao|contrato|alvara)`;
const noValidityPattern = new RegExp(String.raw`\b(?:${documentSubject}\s+nao\s+(?:possui|tem|informa)\s+(?:(?:data|prazo)\s+de\s+)?validade(?:\s+expressa)?|validade\s*:\s*(?:indeterminada|sem\s+prazo|nao\s+se\s+aplica))\s*(?=[.;]|$)`);
const validityDuration = /\b(?:valid[oa]\s+por|(?:prazo\s+de\s+)?(?:validade|vigencia)\s*(?::|de))\s*\d+(?:\s+\([^)]{1,36}\))?\s+(?:dia|mes|ano)(?:s|es)?\b/;
const validityHint = new RegExp(String.raw`\b(?:${endLabel}|(?:${dateLabel}|vigencia)\s*[:–-]|data\s+(?:de\s+)?validade|prazo\s+de\s+(?:validade|vigencia)|valid[oa]\s+por)`);

export interface DocumentExcerpt {
  page: number;
  excerpt: string;
}

export interface CertificateDateEvidence extends DocumentExcerpt {
  date: string;
}

export interface CertificateDates {
  issuedOn?: CertificateDateEvidence;
  validUntil?: CertificateDateEvidence;
  validityNotInformed?: true;
  noExplicitValidity?: DocumentExcerpt;
  conflicts?: DocumentExcerpt[];
  requiresConfirmation?: boolean;
  warning?: string;
}

export interface DocumentTextPage {
  page: number;
  text: string;
  fromOcr?: boolean;
}

export function supportsCertificateReading(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(titles, type);
}

function isoFromPrintedDate(value: string): string | null {
  if (isValidIsoDate(value)) return value;
  const written = /^(\d{1,2})\s+de\s+(\w+)(?:\s+de)?\s+(\d{4})$/.exec(value);
  const numeric = /^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4})$/.exec(value);
  if (!written && !numeric) return null;
  const day = (written?.[1] ?? numeric![1]!).padStart(2, '0');
  const month = String(written ? months.indexOf(written[2]!) + 1 : numeric![2]).padStart(2, '0');
  const date = [written?.[3] ?? numeric![3], month, day].join('-');
  return isValidIsoDate(date) ? date : null;
}

export function readDocumentDates(
  type: string, pages: readonly DocumentTextPage[], expectedCnpj?: string | null, today = getBrasiliaTodayIso(),
): CertificateDates {
  const specific = supportsCertificateReading(type);
  const checkCnpj = type.startsWith('CERTIDAO_');
  const issued = new Map<string, CertificateDateEvidence>();
  const validity = new Map<string, CertificateDateEvidence>();
  const identifiers = new Set<string>();
  const unreadable: DocumentExcerpt[] = [];
  const futureIssues: DocumentExcerpt[] = [];
  let recognized = !specific;
  let hasText = false;
  let noExplicitValidity: DocumentExcerpt | undefined;
  let duration: DocumentExcerpt | undefined;
  let unresolvedValidity: DocumentExcerpt | undefined;

  for (const { page, text, fromOcr } of pages) {
    const original = text.normalize('NFC').replace(/\s+/g, ' ').trim();
    const plain = original.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    hasText ||= Boolean(plain);
    if (specific && titles[type]?.test(plain)) recognized = true;

    for (const match of checkCnpj ? plain.matchAll(cnpjPattern) : []) {
      identifiers.add(match[1]!.replace(/[^a-z0-9]/g, ''));
    }

    function evidence(match: RegExpMatchArray): DocumentExcerpt {
      return { page, excerpt: original.slice(match.index, match.index! + match[0].length) };
    }

    const absent = noValidityPattern.exec(plain);
    if (absent) noExplicitValidity ??= evidence(absent);
    const printedDuration = validityDuration.exec(plain);
    if (printedDuration) duration ??= evidence(printedDuration);
    const hint = validityHint.exec(plain.replace(noValidityPattern, (clause) => ' '.repeat(clause.length)));
    if (hint) unresolvedValidity ??= evidence(hint);

    for (const [pattern, destination, position] of [
      [genericIssue, issued, 1], [genericEnd, validity, 1],
      [validityPeriod, validity, 2], [singleValidity, validity, 1],
    ] as const) {
      for (const match of plain.matchAll(pattern)) {
        const excerpt = evidence(match);
        const date = isoFromPrintedDate(match[position]!);
        if (!date) unreadable.push(excerpt);
        else if (fromOcr && destination === issued && date > today) futureIssues.push(excerpt);
        else if (!destination.has(date)) destination.set(date, { ...excerpt, date });
      }
    }
  }

  if (!recognized) return { warning: 'Não foi possível identificar o modelo da certidão. Preencha as datas pelo arquivo.' };
  const expected = expectedCnpj?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (identifiers.size > 1 || (expected && identifiers.size > 0 && !identifiers.has(expected))) {
    return { warning: 'O CNPJ encontrado precisa de conferência. Confira o arquivo e preencha as datas manualmente.' };
  }

  const issuedOn = issued.size === 1 ? issued.values().next().value : undefined;
  const validUntil = validity.size === 1 ? validity.values().next().value : undefined;
  if (unreadable.length > 0 || (issuedOn && validUntil && issuedOn.date > validUntil.date)) {
    return {
      warning: 'Confira as datas no arquivo. A leitura encontrou uma data inválida ou fora de ordem.',
      conflicts: [...unreadable, ...issued.values(), ...validity.values()].slice(0, 4),
    };
  }
  if (noExplicitValidity && (validity.size > 0 || duration)) {
    return {
      issuedOn,
      warning: 'A leitura encontrou indicações diferentes sobre a validade. Confira o arquivo.',
      conflicts: [noExplicitValidity, ...validity.values(), ...(duration ? [duration] : [])].slice(0, 4),
    };
  }
  if (issued.size > 1 || validity.size > 1) {
    return {
      issuedOn, validUntil,
      warning: 'O arquivo traz datas diferentes para o mesmo campo. Confira as datas no documento.',
      conflicts: [...(issued.size > 1 ? issued.values() : []), ...(validity.size > 1 ? validity.values() : [])].slice(0, 4),
    };
  }
  if (futureIssues.length > 0) {
    return {
      issuedOn, validUntil,
      requiresConfirmation: true,
      warning: 'A imagem sugere uma data de emissão futura. Confira a emissão no arquivo.',
      conflicts: futureIssues.slice(0, 4),
    };
  }
  const validityWithoutDate = duration ?? unresolvedValidity;
  if (!validUntil && validityWithoutDate) {
    return {
      issuedOn,
      warning: 'Confira o vencimento no arquivo. A leitura encontrou uma indicação de validade, mas não conseguiu determinar a data.',
      conflicts: [validityWithoutDate],
    };
  }
  if (expected && specific && identifiers.size === 0) {
    return {
      issuedOn, validUntil,
      requiresConfirmation: true,
      warning: 'Confira o CNPJ no arquivo. A leitura não conseguiu identificá-lo.',
    };
  }
  return {
    issuedOn, validUntil, noExplicitValidity,
    validityNotInformed: hasText && !validUntil ? true : undefined,
    warning: !issuedOn && !validUntil && !noExplicitValidity
      ? 'A leitura não identificou datas de emissão ou validade. Confira o arquivo.'
      : undefined,
  };
}

export function readCertificateDates(
  type: string, pages: readonly DocumentTextPage[], expectedCnpj?: string | null,
): CertificateDates {
  return supportsCertificateReading(type) ? readDocumentDates(type, pages, expectedCnpj) : {};
}
