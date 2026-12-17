import { bandProblem } from './pricingBands';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { commercialId, label, revision, uniqueIds } from './commercialInput';
import { count, revenueCents } from './customerInput';
import { RequestInputError } from '../utils/requestInput';

const criterion = z.enum(['population', 'revenueCents', 'fleetSize', 'employees']);
export type Criterion = z.infer<typeof criterion>;
const band = z
  .object({
    min: revenueCents,
    max: revenueCents.nullable(),
    // 1,3000 = 13000. Não usar ponto flutuante para os fatores.
    factor: z.number().int().min(1).max(1000000),
  })
  .strict();
export type PriceBand = z.infer<typeof band>;
const owner = z.object({ id: commercialId, version: revision.min(1) }).strict();
const rate = z
  .object({
    productId: commercialId,
    baseCents: z.number().int().positive().max(99999999999),
    transferFrom: owner.optional(),
  })
  .strict();

export const ruleInput = z
  .object({
    name: label,
    criterion,
    version: revision,
    active: z.boolean(),
    bands: z.array(band).min(1).max(100),
    products: z
      .array(rate)
      .max(100)
      .refine((rows) => new Set(rows.map((row) => row.productId)).size === rows.length),
  })
  .strict()
  .refine(
    (rule) =>
      !bandProblem(rule.bands) &&
      rule.bands.every(
        (item) =>
          rule.criterion === 'revenueCents' || (item.min <= 2147483647 && (item.max ?? 0) <= 2147483647),
      ),
  );
export type RuleInput = z.infer<typeof ruleInput>;
export type RuleSummary = Pick<RuleInput, 'name' | 'criterion' | 'active' | 'version'> & {
  id: string;
  productCount: number;
};
export type ProductOption = {
  id: string;
  name: string;
  archived: boolean;
  owner: { id: string; name: string; version: number; criterion: Criterion } | null;
};
export type RuleDetail = Omit<RuleInput, 'products'> & {
  id: string;
  products: (ProductOption & { baseCents: number })[];
};

export const suggestionInput = z
  .object({
    productIds: uniqueIds.refine((ids) => ids.length > 0),
    measures: z
      .object({
        population: count,
        revenueCents,
        fleetSize: count,
        employees: count,
      })
      .partial()
      .strict(),
  })
  .strict();
export const quotePricingInput = suggestionInput.extend({
  reference: z.string().regex(/^[a-f0-9]{64}$/),
  manual: z.boolean(),
});
export type SuggestionInput = z.infer<typeof suggestionInput>;
export type Measures = SuggestionInput['measures'];
export type ProductRate = ProductOption & { bands: PriceBand[] | null; baseCents: number | null };

export function suggestPrices(input: SuggestionInput, rates: ProductRate[]) {
  const lookup = new Map(rates.map((row) => [row.id, row]));
  const measures: Measures = {};
  const products = input.productIds.map((id) => {
    const row = lookup.get(id);
    if (!row) throw new RequestInputError('Produto indisponível nesta conta.');
    const { owner, name, archived, baseCents } = row;
    const value = owner ? input.measures[owner.criterion] : undefined;
    if (owner && value !== undefined) measures[owner.criterion] = value;
    const range =
      value === undefined
        ? null
        : (row.bands?.find((b) => value >= b.min && (b.max === null || value <= b.max)) ?? null);
    const problem = archived
      ? 'Produto arquivado.'
      : !owner
        ? 'Sem regra ativa.'
        : !baseCents
          ? 'Sem preço base.'
          : value === undefined
            ? 'Informe o dado para cálculo.'
            : !range
              ? 'Nenhuma faixa cobre o valor informado.'
              : null;
    const cents =
      !problem && range && baseCents
        ? Number((BigInt(baseCents) * BigInt(range.factor) + 5000n) / 10000n)
        : null;
    return { id, name, archived, owner, baseCents, range, cents, problem };
  });
  const unitCents = products.some((p) => p.cents === null)
    ? null
    : products.reduce((sum, p) => sum + p.cents!, 0);
  if (unitCents !== null && unitCents > 99999999999999)
    throw new RequestInputError('A soma ultrapassa o limite da proposta.');
  const reference = createHash('sha256').update(JSON.stringify({ products, measures })).digest('hex');
  return { products, measures, unitCents, reference };
}
export type Suggestion = ReturnType<typeof suggestPrices>;
