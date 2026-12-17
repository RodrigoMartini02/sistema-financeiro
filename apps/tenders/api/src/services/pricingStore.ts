import { randomUUID } from 'node:crypto';
import { and, count, eq, ilike, inArray } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { commercialProducts as products, pricingProducts as links, pricingRules as rules } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { checkRevision, conflict, likeSearch, unavailable, type PageFilters } from './commercialInput';
import {
  suggestPrices,
  type RuleDetail,
  type RuleInput,
  type RuleSummary,
  type SuggestionInput,
} from './pricingRules';

const details = {
  id: rules.id,
  name: rules.name,
  version: rules.version,
  active: rules.active,
  criterion: rules.criterion,
};
const current = (account: number) => and(eq(rules.accountId, account), eq(rules.current, true));
const ruleLinks = (account: number) =>
  and(eq(links.accountId, account), eq(links.ruleId, rules.id), eq(links.version, rules.version));

export async function listRules(db: TendersDb, account: number, filters: PageFilters): Promise<RuleSummary[]> {
  return db
    .select({ ...details, productCount: count(links.productId) })
    .from(rules)
    .leftJoin(links, ruleLinks(account))
    .where(
      and(
        current(account),
        eq(rules.active, filters.archived === 'false'),
        filters.q ? ilike(rules.name, likeSearch(filters.q)) : undefined,
      ),
    )
    .groupBy(rules.accountId, rules.id, rules.version)
    .orderBy(rules.name, rules.id)
    .limit(21)
    .offset(filters.page * 20);
}

const option = {
  id: products.id,
  name: products.name,
  archived: products.archived,
  owner: { id: rules.id, version: rules.version, name: rules.name, criterion: rules.criterion },
};
const productLink = (account: number) =>
  and(eq(links.accountId, account), eq(links.productId, products.id), eq(links.live, true));
const linkedRule = (account: number) =>
  and(current(account), eq(rules.active, true), eq(rules.id, links.ruleId), eq(rules.version, links.version));

export function pricingCatalog(db: TendersDb, account: number, filters: PageFilters) {
  return db
    .select(option)
    .from(products)
    .leftJoin(links, productLink(account))
    .leftJoin(rules, linkedRule(account))
    .where(
      and(
        eq(products.accountId, account),
        eq(products.archived, false),
        filters.q ? ilike(products.name, likeSearch(filters.q)) : undefined,
      ),
    )
    .orderBy(products.name, products.id)
    .limit(21)
    .offset(filters.page * 20);
}

export async function getRule(db: TendersDb, account: number, id: string): Promise<RuleDetail> {
  const [rule] = await db
    .select({ ...details, bands: rules.bands })
    .from(rules)
    .where(and(current(account), eq(rules.id, id)));
  if (!rule) throw unavailable();
  const rates = await db
    .select({ productId: links.productId, baseCents: links.baseCents })
    .from(links)
    .where(and(eq(links.accountId, account), eq(links.ruleId, id), eq(links.version, rule.version)));
  if (!rates.length) return { ...rule, products: [] };
  const bases = new Map(rates.map((r) => [r.productId, r.baseCents]));
  const catalog = await db
    .select(option)
    .from(products)
    .leftJoin(links, productLink(account))
    .leftJoin(rules, linkedRule(account))
    .where(and(eq(products.accountId, account), inArray(products.id, [...bases.keys()])))
    .orderBy(products.name, products.id);
  return { ...rule, products: catalog.map((p) => ({ ...p, baseCents: bases.get(p.id)! })) };
}

export async function priceSelection(db: TendersDb, account: number, input: SuggestionInput, lock = false) {
  if (lock) {
    // Mesmo bloqueio e mesma ordem da manutenção das regras até gravar o orçamento.
    await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.accountId, account), inArray(products.id, input.productIds)))
      .orderBy(products.id)
      .for('share');
  }
  const rows = await db
    .select({ ...option, bands: rules.bands, baseCents: links.baseCents })
    .from(products)
    .leftJoin(links, productLink(account))
    .leftJoin(rules, linkedRule(account))
    .where(and(eq(products.accountId, account), inArray(products.id, input.productIds)));
  return suggestPrices(input, rows);
}

export async function saveRule(db: TendersDb, account: number, id: string | undefined, input: RuleInput) {
  checkRevision(id, input.version);
  const target = id ?? randomUUID();
  return db.transaction(async (tx) => {
    const sources = new Set(
      input.products.flatMap((p) => (input.active && p.transferFrom ? [p.transferFrom.id] : [])),
    );
    if (sources.has(target)) throw conflict();
    const ids = [...sources, ...(id ? [id] : [])];
    // Bloqueie todas as regras afetadas, inclusive as origens de transferências, em ordem estável.
    const prior = ids.length
      ? await tx
          .select({ ...details, bands: rules.bands })
          .from(rules)
          .where(and(current(account), inArray(rules.id, ids)))
          .orderBy(rules.id)
          .for('update')
      : [];
    if (prior.length !== ids.length || (id && prior.find((r) => r.id === id)?.version !== input.version))
      throw conflict();
    const previous = ids.length
      ? await tx
          .select({
            ruleId: links.ruleId,
            productId: links.productId,
            baseCents: links.baseCents,
            live: links.live,
          })
          .from(links)
          .innerJoin(rules, and(current(account), ruleLinks(account)))
          .where(and(eq(links.accountId, account), inArray(links.ruleId, ids)))
      : [];
    const selected = new Set(input.products.map((p) => p.productId));
    const affected = [...new Set([...selected, ...previous.map((p) => p.productId)])];
    const catalog = affected.length
      ? await tx
          .select({ id: products.id, archived: products.archived })
          .from(products)
          .where(and(eq(products.accountId, account), inArray(products.id, affected)))
          .orderBy(products.id)
          .for('update')
      : [];
    if (catalog.length !== affected.length) throw unavailable();
    const owners = affected.length
      ? await tx
          .select({
            productId: links.productId,
            id: links.ruleId,
            version: links.version,
          })
          .from(links)
          .where(and(eq(links.accountId, account), eq(links.live, true), inArray(links.productId, affected)))
      : [];
    for (const item of input.products) {
      const owner = owners.find((o) => o.productId === item.productId);
      const existing = previous.some((p) => p.ruleId === target && p.productId === item.productId);
      if (
        catalog.find((p) => p.id === item.productId)?.archived &&
        (!existing || (input.active && owner?.id !== target))
      )
        throw new RequestInputError('Remova o produto arquivado antes de ativar a regra.');
      if (!input.active) continue;
      const from = owner?.id === target ? undefined : owner;
      if (from?.id !== item.transferFrom?.id || from?.version !== item.transferFrom?.version)
        throw new RequestInputError(
          'O vínculo de um produto mudou. Reabra a regra e confirme a transferência.',
          409,
        );
    }
    // A antiga versão de cada origem preserva até os produtos transferidos.
    const next = [
      ...prior
        .filter((r) => sources.has(r.id))
        .map((r) => ({
          ...r,
          products: previous.filter((p) => p.ruleId === r.id && !selected.has(p.productId)),
        })),
      { ...input, id: target },
    ];
    if (ids.length) {
      await tx
        .update(rules)
        .set({ current: false })
        .where(and(current(account), inArray(rules.id, ids)));
      await tx
        .update(links)
        .set({ live: false })
        .where(and(eq(links.accountId, account), eq(links.live, true), inArray(links.ruleId, ids)));
    }
    const written = await tx
      .insert(rules)
      .values(
        next.map((r) => ({
          accountId: account,
          id: r.id,
          version: r.version + 1,
          current: true,
          active: r.active,
          name: r.name,
          criterion: r.criterion,
          bands: r.bands,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: rules.id });
    if (written.length !== next.length) throw conflict();
    const rates = next.flatMap((r) =>
      r.products.map((p) => ({
        accountId: account,
        ruleId: r.id,
        version: r.version + 1,
        productId: p.productId,
        baseCents: p.baseCents,
        live: r.active,
      })),
    );
    if (rates.length) {
      const inserted = await tx
        .insert(links)
        .values(rates)
        .onConflictDoNothing()
        .returning({ id: links.productId });
      if (inserted.length !== rates.length) throw conflict();
    }
    return { id: target, version: input.version + 1 };
  });
}
