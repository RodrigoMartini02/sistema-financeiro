import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, lte, isNull, or } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { commercialPrices as prices } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { conflict, checkRevision, unavailable } from './commercialInput';
import { validateSheet, effectiveVersions, type PriceSheet, type SheetInput } from './commercialPricing';
import { selectProducts } from './commercialCatalog';

const summary = { id: prices.id, name: prices.name, version: prices.version, start: prices.start, end: prices.end };
export async function listSheets(db: TendersDb, account: number, date?: string) {
  const rows = await db
    .select(summary)
    .from(prices)
    .where(
      and(
        eq(prices.accountId, account),
        date ? and(lte(prices.start, date), or(isNull(prices.end), gte(prices.end, date))) : undefined,
      ),
    )
    .orderBy(prices.name, prices.id, desc(prices.version));
  return date ? effectiveVersions(rows, date) : rows;
}
export async function getSheet(
  db: TendersDb,
  account: number,
  id: string,
  version: number,
  date?: string,
): Promise<PriceSheet> {
  const [row] = await db
    .select({ ...summary, rules: prices.rules, products: prices.products })
    .from(prices)
    .where(
      and(
        eq(prices.accountId, account),
        eq(prices.id, id),
        date
          ? and(lte(prices.start, date), or(isNull(prices.end), gte(prices.end, date)))
          : eq(prices.version, version),
      ),
    )
    .orderBy(desc(prices.version))
    .limit(1);
  if (!row) throw unavailable();
  if (row.version !== version) throw new RequestInputError('A tabela mudou. Selecione a versão vigente.', 409);
  return row;
}
export async function saveSheet(db: TendersDb, account: number, id: string | undefined, input: SheetInput) {
  checkRevision(id, input.version);
  return db.transaction(async (tx) => {
    if (id) {
      const [last] = await tx
        .select({ version: prices.version })
        .from(prices)
        .where(and(eq(prices.accountId, account), eq(prices.id, id)))
        .orderBy(desc(prices.version))
        .limit(1);
      if (last?.version !== input.version) throw conflict();
    }
    const products = await selectProducts(
      tx,
      account,
      input.rules.rates.map((r) => r.productId),
    );
    validateSheet(input, products);
    const row = { ...input, id: id ?? randomUUID(), version: input.version + 1, products };
    const [created] = await tx
      .insert(prices)
      .values({ ...row, accountId: account })
      .onConflictDoNothing()
      .returning(summary);
    if (!created) throw conflict();
    return row;
  });
}
