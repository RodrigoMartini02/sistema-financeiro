import { getBrasiliaTodayIso, isValidIsoDate } from './dates';

// Leitura das datas de um documento (task D): a emissão e, nos tipos que vencem, o vencimento. Procura as datas pelos
// rótulos impressos ("Data de emissão", "Válida até", "Validade", "Período de vigência"...). Sem vencimento no arquivo,
// quem chama sugere a emissão + 60 dias (utils/vault.ts). A pessoa sempre confere e pode corrigir.

const months = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'];
const numericDate = String.raw`\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*\d{4}`;
const printedDate = String.raw`(?:${numericDate}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:${months.join('|')})(?:\s+de)?\s+\d{4})(?!\d)`;
const issueLabel = String.raw`(?:data\s+(?:(?:de|da)\s+)?(?:emissao|expedicao)|emissao|expedicao|expedid[oa]\s+em|emitid[oa](?:\s+(?:em|no\s+dia|as\s+\d{2}:\d{2}(?::\d{2})?\s+do\s+dia))?)`;
const endLabel = String.raw`(?:valid[oa][ \t]+ate|validade\s+ate|(?:data\s+de\s+)?vencimento|vigencia\s+ate|fim\s+da\s+vigencia|termino\s+da\s+vigencia|(?:vence|expira)\s+em)(?:\s+(?:o\s+)?dia)?`;
const labelSeparator = String.raw`\s*[:\-–]?\s*`;
const intervalSeparator = String.raw`(?:\s+(?:a|ate)(?:\s+|$)|\s*[-–]\s*)`;
const validityLabel = String.raw`(?:data\s+(?:de\s+)?)?validade`;
const issuePattern = new RegExp(String.raw`\b${issueLabel}${labelSeparator}(${printedDate})`, 'g');
const endPattern = new RegExp(String.raw`\b${endLabel}${labelSeparator}(${printedDate})`, 'g');
const periodPattern = new RegExp(String.raw`\b(?:${validityLabel}|(?:periodo\s+de\s+)?vigencia)${labelSeparator}(?:de\s+)?(${printedDate})${intervalSeparator}(${printedDate})`, 'g');
const validityPattern = new RegExp(String.raw`\b${validityLabel}${labelSeparator}(${printedDate})(?!${intervalSeparator})`, 'g');

export interface DocumentTextPage {
  page: number;
  text: string;
  /** Texto reconhecido de imagem (OCR). */
  fromOcr?: boolean;
}

/** Uma data lida, com a página e o trecho do arquivo de onde ela saiu. */
export interface DocumentDateEvidence {
  date: string;
  page: number;
  excerpt: string;
}

export interface DocumentDatesReading {
  issuedOn?: DocumentDateEvidence;
  validUntil?: DocumentDateEvidence;
  /** Alguma data lida veio de imagem (OCR): a pessoa confere antes de salvar. */
  fromImage?: true;
  warning?: string;
}

export const IMAGE_READING_WARNING = 'Datas lidas da imagem: confira no arquivo.';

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

/**
 * A emissão e o vencimento do texto das páginas. A mesma data repetida conta uma vez; datas diferentes para o mesmo campo,
 * data impossível, emissão depois do vencimento ou emissão futura lida de imagem deixam o campo em branco, com o aviso. Em
 * documento que não vence (`expires` falso), só a emissão é procurada.
 */
export function readDocumentDates(
  pages: readonly DocumentTextPage[], today = getBrasiliaTodayIso(), expires = true,
): DocumentDatesReading {
  const issued = new Map<string, DocumentDateEvidence & { fromOcr: boolean }>();
  const validity = new Map<string, DocumentDateEvidence & { fromOcr: boolean }>();
  let unreadable = false;

  for (const { page, text, fromOcr = false } of pages) {
    const original = text.normalize('NFC').replace(/\s+/g, ' ').trim();
    const plain = original.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    for (const [pattern, destination, position] of [
      [issuePattern, issued, 1], [endPattern, validity, 1], [periodPattern, validity, 2], [validityPattern, validity, 1],
    ] as const) {
      if (destination === validity && !expires) continue;
      for (const match of plain.matchAll(pattern)) {
        const date = isoFromPrintedDate(match[position]!);
        if (!date) { unreadable = true; continue; }
        if (!destination.has(date)) {
          destination.set(date, { date, page, excerpt: original.slice(match.index, match.index! + match[0].length), fromOcr });
        }
      }
    }
  }

  const warnings: string[] = [];
  const single = (found: typeof issued, label: string) => {
    if (found.size > 1) warnings.push(`O arquivo traz datas diferentes de ${label}. Confira no documento.`);
    return found.size === 1 ? found.values().next().value : undefined;
  };
  let issuedOn = single(issued, 'emissão');
  let validUntil = single(validity, 'vencimento');
  if (unreadable) warnings.push('A leitura encontrou uma data inválida. Confira as datas no arquivo.');
  if (issuedOn?.fromOcr && issuedOn.date > today) {
    warnings.push('A imagem sugere uma emissão futura. Confira a emissão no arquivo.');
    issuedOn = undefined;
  }
  if (issuedOn && validUntil && issuedOn.date > validUntil.date) {
    warnings.push('A emissão lida é posterior ao vencimento. Confira as datas no arquivo.');
    issuedOn = undefined;
    validUntil = undefined;
  }
  if (!issued.size && !validity.size && !unreadable) {
    warnings.push(`A leitura não encontrou ${expires ? 'datas de emissão ou vencimento' : 'a data de emissão'}. Confira o arquivo.`);
  }

  const evidence = (value: typeof issuedOn) => value && { date: value.date, page: value.page, excerpt: value.excerpt };
  return {
    ...(issuedOn ? { issuedOn: evidence(issuedOn) } : {}),
    ...(validUntil ? { validUntil: evidence(validUntil) } : {}),
    ...(issuedOn?.fromOcr || validUntil?.fromOcr ? { fromImage: true as const } : {}),
    ...(warnings.length ? { warning: warnings.join(' ') } : {}),
  };
}
