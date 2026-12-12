// Cálculo puro também usado pela grade de Licitações. A API valida o resultado ao gravar.
export const MAX_PROPOSAL_ITEMS = 200;

export interface ProposalLine {
  number: string;
  description: string;
  unit: string;
  quantity: string | null;
  unitPrice: string | null;
  discount: string | null;
  total: string | null;
  basis: 'price' | 'total';
}

const DECIMAL_SCALE = 1_000_000n;
const FULL_PERCENT = 100n * DECIMAL_SCALE;
const TO_CENTS = 10_000_000_000n;
const MAX_UNIT = 999_999_999_999_999_999n;
const MAX_TOTAL = 99_999_999_999_999n;

function scaled(value: string | null, digits: number): bigint | null {
  if (value === null) return null;
  const [whole = '', fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(digits, '0'));
}

function decimal(value: bigint | null, digits: number): string | null {
  if (value === null) return null;
  const text = value.toString().padStart(digits + 1, '0');
  return text.slice(0, -digits) + '.' + text.slice(-digits);
}

function round(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

export function priceProposalLine(line: ProposalLine): { error: string } | { line: ProposalLine; cents: bigint } {
  const quantity = scaled(line.quantity, 6);
  const discount = scaled(line.discount, 6) ?? 0n;
  let unitPrice = scaled(line.unitPrice, 6);
  let total = scaled(line.total, 2);
  if (quantity === 0n) return { error: 'Informe uma quantidade maior que zero.' } as const;
  if (discount > FULL_PERCENT) return { error: 'Informe um desconto entre 0% e 100%.' } as const;

  const factor = FULL_PERCENT - discount;
  if (line.basis === 'price') {
    total = quantity !== null && unitPrice !== null ? round(quantity * unitPrice * factor, TO_CENTS * FULL_PERCENT) : null;
  } else if (factor === 0n) {
    if (total !== null && total !== 0n) return { error: 'Com 100% de desconto, o total deve ser zero.' } as const;
  } else {
    unitPrice = quantity !== null && total !== null ? round(total * TO_CENTS * FULL_PERCENT, quantity * factor) : null;
  }
  if (unitPrice !== null && unitPrice > MAX_UNIT) return { error: 'O valor unitário ultrapassa o limite da grade.' } as const;
  if (total !== null && total > MAX_TOTAL) return { error: 'O total do item ultrapassa o limite da grade.' } as const;

  return { line: { ...line, unitPrice: decimal(unitPrice, 6), total: decimal(total, 2) }, cents: total ?? 0n } as const;
}
