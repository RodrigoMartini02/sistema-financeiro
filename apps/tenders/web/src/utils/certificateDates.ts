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
