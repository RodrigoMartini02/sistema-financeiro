import { z } from 'zod';
import { RequestInputError, isValidIsoDate } from '../utils/requestInput';
import { priceProposalLine } from './proposalPricing';
import { commercialId, label, revision, type Product } from './commercialInput';

export const day = z.string().refine(isValidIsoDate);
export const cents = z.number().int().min(1).max(99999999999);
export const population = z.number().int().min(0).max(2147483647);
export const duration = z.number().int().min(1).max(1200);
export const quantity = z.string().regex(/^(0|[1-9]\d{0,8})(\.\d{1,6})?$/);
export const percent = z.number().int().min(0).max(10000);
const band = z.object({ min: population, max: population, factor: z.number().int().min(1).max(1000000) }).strict();
const rate = z
  .object({ productId: commercialId, base: cents.nullable(), onsite: cents.nullable(), remote: cents.nullable() })
  .strict();
export const rules = z
  .object({
    bands: z.array(band).min(1).max(100),
    increment: cents,
    markup: z.number().int().min(0).max(100000),
    partial: z.boolean(),
    rates: z.array(rate).min(1).max(100),
  })
  .strict();
export const sheetInput = z
  .object({
    name: label,
    version: revision,
    start: day,
    end: day.nullable(),
    rules,
  })
  .strict();
export type PriceRules = z.infer<typeof rules>;
export type SheetInput = z.infer<typeof sheetInput>;
export type PriceSummary = Omit<SheetInput, 'rules'> & { id: string };
export type PriceSheet = SheetInput & { id: string; products: Product[] };
export const component = z.object({ productId: commercialId, mode: z.enum(['onsite', 'remote']).optional() }).strict();
export const simulationInput = z
  .object({
    version: revision.min(1),
    population: population.nullable(),
    months: duration,
    selections: z
      .array(component.extend({ quantity: quantity.nullable() }))
      .min(1)
      .max(200),
  })
  .strict();
export type SimulationInput = z.infer<typeof simulationInput>;
export type Component = z.infer<typeof component>;
export const componentKey = (c: Component) => c.productId + '-' + (c.mode ?? '');

export function validateSheet(input: SheetInput, products: Product[]) {
  if (input.end && input.end < input.start) throw new RequestInputError('A vigência final deve vir após o início.');
  const ranges = [...input.rules.bands].sort((a, b) => a.min - b.min);
  let previous = -1;
  for (const range of ranges) {
    if (range.min > range.max || range.min <= previous)
      throw new RequestInputError('Confira os limites das faixas. Não pode haver sobreposição.');
    previous = range.max;
  }
  const ids = new Set(input.rules.rates.map((entry) => entry.productId));
  if (
    ids.size !== input.rules.rates.length ||
    ids.size !== products.length ||
    products.some((item) => !ids.has(item.id) || item.archived)
  )
    throw new RequestInputError('Use apenas produtos ativos e sem repetição.');
  const catalog = new Map(products.map((product) => [product.id, product]));
  for (const entry of input.rules.rates) {
    const product = catalog.get(entry.productId)!;
    if (product.profile.included) continue;
    if (product.profile.billing === 'hour') {
      if (entry.base !== null)
        throw new RequestInputError('Informe as tarifas de hora presencial e remota separadamente.');
    } else if (entry.onsite !== null || entry.remote !== null)
      throw new RequestInputError('Apenas horas técnicas admitem tarifas por modalidade.');
    if (product.profile.billing === 'monthly' && entry.base !== null) {
      for (const range of ranges) monthlyPrices(entry.base, range.factor, input.rules);
    }
  }
}
export function isEffective(table: PriceSummary, date: string) {
  return table.start <= date && (!table.end || table.end >= date);
}
export function effectiveVersions(rows: PriceSummary[], date: string) {
  const selected = new Map<string, PriceSummary>();
  for (const row of rows) {
    if (isEffective(row, date) && row.version > (selected.get(row.id)?.version ?? 0)) selected.set(row.id, row);
  }
  return [...selected.values()];
}
const maxCents = 99999999999999;
export function checkedTotal(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maxCents)
    throw new RequestInputError('O valor ultrapassa o limite comercial.');
  return value;
}
function round(value: bigint, denominator: bigint) {
  return (value + denominator / 2n) / denominator;
}
// Fatores e percentuais usam quatro casas (1,3 = 13000; 50% = 5000). Os preços usam centavos.
export function monthlyPrices(base: number, factor: number, config: Pick<PriceRules, 'increment' | 'markup'>) {
  const step = BigInt(config.increment);
  const scaled = round(BigInt(base) * BigInt(factor), 10000n * step) * step;
  if (!scaled)
    throw new RequestInputError('O arredondamento zeraria uma mensalidade. Reduza o múltiplo ou ajuste a base.');
  return {
    packageCents: checkedTotal(Number(scaled)),
    standaloneCents: checkedTotal(Number(round(scaled * (10000n + BigInt(config.markup)), 10000n))),
  };
}
export function lineTotal(unitCents: number, count: string, discount: number) {
  const priced = priceProposalLine({
    number: '',
    description: '',
    unit: '',
    quantity: count,
    unitPrice: (BigInt(unitCents) / 100n).toString() + '.' + String(unitCents % 100).padStart(2, '0'),
    discount: Math.floor(discount / 100) + '.' + String(discount % 100).padStart(2, '0'),
    total: null,
    basis: 'price',
  });
  if ('error' in priced) throw new RequestInputError(priced.error);
  return checkedTotal(Number(priced.cents));
}
export function references(table: PriceSheet, people: number | null, selections: Component[]) {
  const { rates, bands, partial } = table.rules;
  const range = people === null ? undefined : bands.find((item) => people >= item.min && people <= item.max);
  const selected = new Set(selections.map(componentKey));
  if (selected.size !== selections.length) throw new RequestInputError('Retire os módulos ou modalidades repetidos.');
  const monthly = table.products.filter((item) => item.profile.billing === 'monthly' && !item.profile.included);
  const bundle =
    monthly.length > 0 && (partial || monthly.every((item) => selected.has(componentKey({ productId: item.id }))));
  const items = selections.map((selection) => {
    const product = table.products.find((item) => item.id === selection.productId);
    const rate = rates.find((item) => item.productId === selection.productId);
    if (!product || !rate) throw new RequestInputError('O produto não pertence à versão escolhida.');
    const { billing, included } = product.profile;
    if ((billing === 'hour') !== !!selection.mode)
      throw new RequestInputError('Selecione a modalidade das horas técnicas.');
    const scaled = billing === 'monthly';
    const prices =
      !included && scaled && range && rate.base !== null ? monthlyPrices(rate.base, range.factor, table.rules) : null;
    const suggested = included
      ? 0
      : scaled
        ? prices
          ? bundle
            ? prices.packageCents
            : prices.standaloneCents
          : null
        : selection.mode
          ? rate[selection.mode]
          : rate.base;
    return {
      productId: product.id,
      mode: selection.mode,
      name: product.name,
      code: product.code,
      billing,
      included,
      packageCents: prices?.packageCents ?? null,
      standaloneCents: prices?.standaloneCents ?? null,
      suggested,
      reason: included
        ? 'Incluso'
        : scaled && !range
          ? 'Sob consulta'
          : suggested === null
            ? 'Tarifa pendente'
            : scaled
              ? bundle
                ? 'Pacote'
                : 'Avulso'
              : 'Tarifa',
    };
  });
  return { range: range ?? null, bundle, items };
}
export function simulate(table: PriceSheet, input: SimulationInput) {
  const prices = references(table, input.population, input.selections);
  const items = prices.items.map((item, index) => {
    const count = input.selections[index]!.quantity;
    if (item.included) return { ...item, total: 0 };
    // Só o zero explícito nas horas representa uma tarifa apenas cotada.
    const rateOnly = item.billing === 'hour' && count !== null && Number(count) === 0;
    if (count === null || (!rateOnly && Number(count) === 0)) {
      const reason = item.billing === 'production' ? 'Produção mínima pendente' : 'Quantidade pendente';
      return { ...item, total: null, reason };
    }
    if (item.suggested === null) return { ...item, total: null };
    const total = rateOnly ? 0 : lineTotal(item.suggested, count, 0);
    return { ...item, total, reason: rateOnly ? 'Apenas cotado' : item.reason };
  });
  const subtotal = (recurring: boolean) => {
    const rows = items.filter((i) => (i.billing === 'monthly') === recurring);
    return rows.some((row) => row.total === null)
      ? null
      : checkedTotal(rows.reduce((sum, row) => sum + (row.total ?? 0), 0));
  };
  const monthly = subtotal(true),
    services = subtotal(false);
  return {
    tableId: table.id,
    version: table.version,
    months: input.months,
    range: prices.range,
    bundle: prices.bundle,
    items,
    monthly,
    services,
    total: monthly === null || services === null ? null : checkedTotal(monthly * input.months + services),
  };
}
export type Simulation = ReturnType<typeof simulate>;
