import { isValidIsoDate } from './dates';

const titles: Record<string, RegExp> = {
  CERTIDAO_FEDERAL: /certidao\s+(?:negativa|positiva(?:\s+com\s+efeitos?\s+de\s+negativa)?)\s+de\s+debitos\s+relativos\s+a\s+creditos\s+tributarios\s+federais/,
  CERTIDAO_TRABALHISTA: /certidao\s+(?:negativa|positiva(?:\s+com\s+efeitos?\s+de\s+negativa)?)\s+de\s+debitos\s+trabalhistas/,
  CERTIDAO_FGTS: /certificado\s+de\s+regularidade\s+do\s+fgts/,
};

const dateSource = String.raw`(\d{2})\/(\d{2})\/(\d{4})`;
const federalIssue = new RegExp(String.raw`\bemitid[ao]\s+(?:as\s+\d{2}:\d{2}(?::\d{2})?\s+do\s+dia\s+|em\s+)?` + dateSource, 'g');
const laborIssue = new RegExp(String.raw`\bexpedicao\s*:\s*` + dateSource, 'g');
const federalValidity = new RegExp(String.raw`\bvalid[ao]\s+ate\s*:?\s*` + dateSource, 'g');
const laborValidity = new RegExp(String.raw`\bvalidade\s*:\s*` + dateSource, 'g');
const fgtsValidity = new RegExp(String.raw`\bvalidade\s*:\s*` + dateSource + String.raw`\s*(?:a|ate)\s*` + dateSource, 'g');
const cnpjPattern = /\b(?:cnpj|inscricao)\s*:?\s*([a-z0-9]{2}\.[a-z0-9]{3}\.[a-z0-9]{3}\/[a-z0-9]{4}-\d{2}|\d{14})(?!\d)/g;

export interface CertificateDateEvidence {
  date: string;
  page: number;
  excerpt: string;
}

export interface CertificateDates {
  issuedOn?: CertificateDateEvidence;
  validUntil?: CertificateDateEvidence;
  warning?: string;
}

export function supportsCertificateReading(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(titles, type);
}

function dateKey(match: RegExpMatchArray, position = 1): string {
  return [match[position + 2], match[position + 1], match[position]].join('-');
}

export function readCertificateDates(
  type: string, pages: readonly { page: number; text: string }[], expectedCnpj?: string | null,
): CertificateDates {
  if (!supportsCertificateReading(type)) return {};
  const issued = new Map<string, CertificateDateEvidence>();
  const validity = new Map<string, CertificateDateEvidence>();
  const identifiers = new Set<string>();
  let recognized = false;
  let invalidDate = false;

  for (const page of pages) {
    const original = page.text.replace(/\s+/g, ' ').trim();
    const plain = original.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    if (!titles[type]?.test(plain)) continue;
    recognized = true;
    for (const match of plain.matchAll(cnpjPattern)) identifiers.add(match[1]!.replace(/[^a-z0-9]/g, ''));

    const collect = (pattern: RegExp, destination: Map<string, CertificateDateEvidence>, position = 1) => {
      for (const match of plain.matchAll(pattern)) {
        const date = dateKey(match, position);
        if (!isValidIsoDate(date)) {
          invalidDate = true;
          continue;
        }
        destination.set(date, { date, page: page.page, excerpt: original.slice(match.index, match.index + match[0].length) });
      }
    };
    if (type === 'CERTIDAO_FEDERAL') {
      collect(federalIssue, issued);
      collect(federalValidity, validity);
    } else if (type === 'CERTIDAO_TRABALHISTA') {
      collect(laborIssue, issued);
      collect(laborValidity, validity);
    } else {
      // No CRF, o início da vigência e a data da consulta não comprovam a emissão.
      collect(fgtsValidity, validity, 4);
    }
  }

  if (!recognized) return { warning: 'Não foi possível identificar o modelo da certidão. Preencha as datas pelo arquivo.' };
  const expected = expectedCnpj?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (identifiers.size > 1 || (expected && identifiers.size && !identifiers.has(expected))) {
    return { warning: 'O CNPJ encontrado precisa de conferência. Confira o arquivo e preencha as datas manualmente.' };
  }
  const issuedOn = issued.values().next().value;
  const validUntil = validity.values().next().value;
  if (invalidDate || issued.size > 1 || validity.size > 1 || (issuedOn && validUntil && issuedOn.date > validUntil.date)) {
    return { warning: 'O arquivo traz datas conflitantes ou ilegíveis. Confira o documento e preencha as datas manualmente.' };
  }
  return {
    issuedOn,
    validUntil,
    ...(expected && !identifiers.size ? { warning: 'Confira o CNPJ no arquivo. A leitura não conseguiu identificá-lo.' } : {}),
    ...(!validUntil ? { warning: 'Confira a validade no documento. A leitura não conseguiu identificá-la.' } : {}),
  };
}

const months = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];
const printedDate = String.raw`(?:\d{1,2}[/.\-]\d{1,2}[/.\-]\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:${months.join('|')})\s+de\s+\d{4})(?!\d)`;
const issueLabel = String.raw`(?:data\s+(?:(?:de|da)\s+)?(?:emissao|expedicao)|emissao|expedicao|expedid[oa]\s+em|emitid[oa]\s+(?:em|as\s+\d{2}:\d{2}(?::\d{2})?\s+do\s+dia))`;
const endLabel = String.raw`(?:valid[oa]\s+ate|vencimento|vigencia\s+ate|fim\s+da\s+vigencia|termino\s+da\s+vigencia|expira\s+em)`;
const labelSeparator = String.raw`\s*[:\-–]?\s*`;
const intervalSeparator = String.raw`\s+(?:a|ate|[-–])\s+`;
const genericIssue = new RegExp(String.raw`\b${issueLabel}${labelSeparator}(${printedDate})`, 'g');
const genericEnd = new RegExp(String.raw`\b${endLabel}${labelSeparator}(${printedDate})`, 'g');
const validityPeriod = new RegExp(String.raw`\b(?:validade|(?:periodo\s+de\s+)?vigencia)${labelSeparator}(?:de\s+)?(${printedDate})${intervalSeparator}(${printedDate})`, 'g');
const singleValidity = new RegExp(String.raw`\bvalidade${labelSeparator}(${printedDate})(?!${intervalSeparator}${printedDate})`, 'g');

function isoFromPrintedDate(value: string): string | null {
  if (isValidIsoDate(value)) return value;
  const written = /^(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})$/.exec(value);
  const numeric = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(value);
  if (!written && !numeric) return null;
  const day = (written?.[1] ?? numeric![1]!).padStart(2, '0');
  const month = String(written ? months.indexOf(written[2]!) + 1 : numeric![2]).padStart(2, '0');
  const date = `${written?.[3] ?? numeric![3]}-${month}-${day}`;
  return isValidIsoDate(date) ? date : null;
}

function readGenericDocumentDates(pages: readonly { page: number; text: string }[]): CertificateDates {
  const issued = new Map<string, CertificateDateEvidence>();
  const validity = new Map<string, CertificateDateEvidence>();
  let invalid = false;
  for (const page of pages) {
    const original = page.text.normalize('NFC').replace(/\s+/g, ' ').trim();
    const plain = original.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    for (const [pattern, destination, position] of [
      [genericIssue, issued, 1], [genericEnd, validity, 1],
      [validityPeriod, validity, 2], [singleValidity, validity, 1],
    ] as const) {
      for (const match of plain.matchAll(pattern)) {
        const date = isoFromPrintedDate(match[position]!);
        if (!date) { invalid = true; continue; }
        destination.set(date, { date, page: page.page, excerpt: original.slice(match.index, match.index + match[0].length) });
      }
    }
  }
  const issuedOn = issued.size === 1 ? issued.values().next().value : undefined;
  const validUntil = validity.size === 1 ? validity.values().next().value : undefined;
  if (invalid || (issuedOn && validUntil && issuedOn.date > validUntil.date)) {
    return { warning: 'Confira as datas no arquivo. A leitura encontrou uma data inválida ou fora de ordem.' };
  }
  const warning = issued.size > 1 || validity.size > 1 ? 'O arquivo traz datas diferentes para o mesmo campo. Confira as datas no documento.'
    : !issuedOn && !validUntil ? 'A leitura não identificou datas de emissão ou validade. Confira o arquivo.' : undefined;
  return { issuedOn, validUntil, warning };
}

export function readDocumentDates(type: string, pages: readonly { page: number; text: string }[], expectedCnpj?: string | null): CertificateDates {
  return supportsCertificateReading(type)
    ? readCertificateDates(type, pages, expectedCnpj)
    : readGenericDocumentDates(pages);
}
