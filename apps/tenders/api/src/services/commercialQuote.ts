import { quotePricingInput, type Suggestion } from './pricingRules';
import { z } from 'zod';
import { RequestInputError } from '../utils/requestInput';
import { commercialId, label, revision, uniqueIds, upload } from './commercialInput';
import {
  checkedTotal,
  component,
  quantity,
  cents,
  day,
  duration,
  population,
  percent,
  references,
  lineTotal,
  type PriceSheet,
} from './commercialPricing';
import { proposalItemsInput } from './proposalItemsInput';
import { priceProposalLine, type ProposalLine } from './proposalPricing';
import { amountWords } from './commercialMoney';
import type { StudioPaper, StudioWriting } from './documentInput';
import type { Material } from './commercialInput';

const quoteStatus = z.enum(['draft', 'sent', 'negotiation', 'approved', 'rejected']);
export type QuoteStatus = z.infer<typeof quoteStatus>;
export type DisplayStatus = QuoteStatus | 'expired';
const lineInput = z
  .object({
    number: z.string().trim().max(20).optional(),
    components: z.array(component).min(1).max(100),
    description: z.string().trim().max(6000),
    unit: z.string().trim().max(40),
    quantity: quantity.nullable(),
    negotiated: cents.nullable(),
    discount: percent,
    charge: z.enum(['bill', 'included', 'rate']),
  })
  .strict();
export type QuoteLine = z.infer<typeof lineInput>;
const quoteFields = z
  .object({
    template: z
      .object({ id: commercialId, revision: revision.min(1) })
      .strict()
      .optional(),
    customerId: commercialId,
    unitId: commercialId.optional(),
    contactId: commercialId.optional(),
    department: z.string().trim().min(1).max(200).optional(),
    noticeId: z.number().int().positive().safe().optional(),
    population: population.nullable().optional(),
    title: label,
    salesperson: z.string().trim().max(180).default(''),
    date: day,
    validDays: z.number().int().min(1).max(3650),
    months: duration,
    tableId: commercialId.optional(),
    version: revision.min(1).optional(),
    pricing: quotePricingInput.optional(),
    presentation: z.string().trim().max(8000),
    object: z.string().trim().max(8000).default(''),
    payment: z.string().trim().max(4000).default(''),
    conditions: z.string().trim().max(8000),
    items: proposalItemsInput.min(1).optional(),
    lines: z
      .array(lineInput)
      .max(100)
      .refine((lines) => lines.flatMap((l) => l.components).length <= 200),
    materialIds: uniqueIds,
    paperId: z.union([commercialId, z.literal('none'), z.literal('company')]),
  })
  .strict();
// O contrato anterior continua válido para documentos sem modelo e revisões antigas.
export const quoteInput = quoteFields.refine((input) => {
  const legacy = !!input.tableId && !!input.version;
  if (!!input.tableId !== !!input.version) return false;
  if (input.pricing && (legacy || !input.items)) return false;
  if (input.items)
    return !!input.template && !input.lines.length && (legacy || !input.materialIds.length);
  return legacy && !!input.lines.length && (!!input.template || !!(input.object && input.payment && input.salesperson));
});
export type QuoteInput = z.infer<typeof quoteInput>;
const lock = z.object({ revision: revision.min(1), change: revision.min(1) }).strict();
export const editInput = lock.extend({ input: quoteInput });
export const issueInput = lock.extend({ pdf: upload });
export const stateInput = lock.extend({ status: quoteStatus.exclude(['draft']) });
export type QuoteLock = z.infer<typeof lock>;
export const quoteFilters = z
  .object({
    customerId: commercialId.optional(),
    q: z.string().trim().max(120).default(''),
    status: z.union([quoteStatus, z.literal('expired')]).optional(),
    page: z.coerce.number().int().min(0).max(100000).default(0),
  })
  .strict();

export function expiration(date: string, days: number) {
  const current = new Date(date + 'T00:00:00Z');
  current.setUTCDate(current.getUTCDate() + days);
  if (current.getUTCFullYear() > 9999) throw new RequestInputError('Confira a data e a validade.');
  return current.toISOString().slice(0, 10);
}
export function currentStatus(status: QuoteStatus, expires: string, today: string): DisplayStatus {
  return status !== 'approved' && status !== 'rejected' && expires < today ? 'expired' : status;
}

export function quotePrices(table: PriceSheet, people: number | null, months: number, lines: QuoteLine[]) {
  const reference = references(
    table,
    people,
    lines.flatMap((l) => l.components),
  );
  let index = 0;
  const items = lines.map((line) => {
    const components = reference.items.slice(index, index + line.components.length);
    index += line.components.length;
    const first = components[0]!;
    const product = table.products.find((p) => p.id === first.productId)!;
    const { billing } = first;
    if (components.length > 1 && components.some((item) => item.billing !== 'monthly'))
      throw new RequestInputError('Agrupe apenas módulos mensais. Separe serviços e horas por modalidade.');
    const included = components.every((item) => item.included);
    if (included && line.charge !== 'included')
      throw new RequestInputError('Um item já rateado não pode ser cobrado novamente.');
    if (line.charge === 'rate' && (billing !== 'hour' || line.quantity === null || Number(line.quantity) !== 0))
      throw new RequestInputError('Use apenas cotado para horas com quantidade zero.');
    if ((line.charge !== 'bill' && line.discount) || (line.charge === 'included' && line.negotiated !== null))
      throw new RequestInputError('Retire a negociação ou desconto incompatível com a cobrança.');
    if (line.discount === 10000)
      throw new RequestInputError('Marque a linha como inclusa para oferecer sem custo.');
    const suggested = components.some((item) => item.suggested === null)
      ? null
      : checkedTotal(components.reduce((sum, item) => sum + (item.suggested ?? 0), 0));
    const unitCents = line.charge === 'included' ? 0 : (line.negotiated ?? suggested);
    const count = line.quantity;
    const missing = line.charge === 'bill' && (!count || Number(count) === 0);
    const subtotal =
      missing || unitCents === null
        ? null
        : line.charge === 'bill'
          ? lineTotal(unitCents, count!, line.discount)
          : 0;
    if (subtotal === 0 && line.charge === 'bill')
      throw new RequestInputError('O valor da linha deve alcançar pelo menos um centavo.');
    const total = subtotal === null ? null : checkedTotal(subtotal * (billing === 'monthly' ? months : 1));
    const pending = missing
      ? billing === 'production'
        ? 'Informe a produção mínima contratada.'
        : 'Informe a quantidade.'
      : unitCents === null
        ? 'Preço sob consulta. Informe a tarifa ou o valor negociado.'
        : null;
    const service = billing === 'monthly' ? 'monthly' : billing === 'once' ? product.profile.service : billing;
    const mode = first.mode === 'onsite' ? ' · presencial' : first.mode === 'remote' ? ' · remota' : '';
    const description = line.description || components.map((c) => c.name).join(' + ') + mode;
    return {
      ...line,
      components,
      description,
      unit: line.unit || product.profile.unit,
      billing,
      service,
      suggested,
      unitCents,
      subtotal,
      total,
      pending,
    };
  });
  function sum(rows: typeof items, field: 'subtotal' | 'total') {
    return rows.some((item) => item[field] === null)
      ? null
      : checkedTotal(rows.reduce((sum, item) => sum + (item[field] ?? 0), 0));
  }
  const recurring = items.filter((item) => item.billing === 'monthly');
  const services = items.filter((item) => item.billing !== 'monthly');
  const total = sum(items, 'total');
  return {
    items,
    range: reference.range,
    bundle: reference.bundle,
    monthly: sum(recurring, 'subtotal'),
    period: sum(recurring, 'total'),
    services: sum(services, 'total'),
    total,
    words: total === null ? null : amountWords(BigInt(total)),
  };
}
export const quoteCalculation = quoteFields
  .pick({
    months: true,
    lines: true,
    population: true,
  })
  .extend({ tableId: commercialId, version: revision.min(1) })
  .refine((input) => input.lines.length > 0);
export type QuotePrices = ReturnType<typeof quotePrices>;
// A proposta digitada usa exatamente as regras de precisão e arredondamento do edital.
export function calculateProposal(items: ProposalLine[]) {
  const priced = items.map((item, index) => {
    const result = priceProposalLine(item);
    if ('error' in result) throw new RequestInputError('Item ' + (index + 1) + '. ' + result.error);
    const { line } = result;
    if (!line.description.trim() || !line.quantity || !line.unitPrice || !line.total)
      throw new RequestInputError('Item ' + (index + 1) + '. Informe descrição, quantidade e valor.');
    return result;
  });
  const total = checkedTotal(Number(priced.reduce((sum, result) => sum + result.cents, 0n)));
  const prices: QuotePrices = {
    total,
    words: amountWords(BigInt(total)),
    monthly: 0,
    period: 0,
    services: total,
    range: null,
    bundle: false,
    items: priced.map(({ line, cents }) => ({
      number: line.number,
      description: line.description,
      unit: line.unit,
      quantity: line.quantity,
      components: [],
      billing: 'once',
      service: 'other',
      charge: cents === 0n ? 'included' : 'bill',
      negotiated: null,
      discount: Math.round(Number(line.discount) * 100),
      suggested: null,
      unitCents: checkedTotal(Math.round(Number(line.unitPrice) * 100)),
      subtotal: Number(cents),
      total: Number(cents),
      pending: null,
    })),
  };
  return { items: priced.map((result) => result.line), prices };
}

export type QuoteSnapshot = {
  model: 1;
  template?: {
    title: string;
    writing: StudioWriting;
    grids: Record<string, string[][]>;
    hasRepresentative: boolean;
    missing: string[];
  };
  input: QuoteInput;
  prices: QuotePrices;
  materials: Material[];
  tableName: string;
  pricing?: Suggestion & { manual: boolean };
  paper: StudioPaper | null;
  values: Record<string, string>;
  solutions: { id: string; name: string; description: string; features: string[] }[];
};
export type QuoteSummary = {
  id: string;
  year: number;
  number: number;
  revision: number;
  title: string;
  customerName: string;
  date: string;
  expires: string;
  total: number | null;
  status: DisplayStatus;
  pdfId: string | null;
  wordId: string | null;
};
export type QuoteDetail = QuoteSummary & {
  change: number;
  current: number;
  snapshot: QuoteSnapshot;
  history: (Pick<QuoteSummary, 'revision' | 'date' | 'status' | 'total'> & { pdfId: string })[];
  events: { change: number; revision: number; at: string; action: QuoteStatus | 'issued' }[];
};
export function checkIssue(prices: QuotePrices, stored: QuotePrices) {
  if (prices.total === null || prices.words === null)
    throw new RequestInputError('Resolva as pendências de preço antes de emitir.');
  if (
    prices.total !== stored.total ||
    prices.monthly !== stored.monthly ||
    prices.services !== stored.services ||
    prices.period !== stored.period ||
    prices.words !== stored.words ||
    prices.items.length !== stored.items.length ||
    prices.items.some(
      (item, i) =>
        item.total !== stored.items[i]?.total ||
        item.unitCents !== stored.items[i]?.unitCents ||
        item.subtotal !== stored.items[i]?.subtotal ||
        item.suggested !== stored.items[i]?.suggested,
    )
  )
    throw new RequestInputError('A composição diverge da revisão. Crie uma nova revisão.', 409);
}
