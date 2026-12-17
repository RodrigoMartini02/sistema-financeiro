import { randomUUID } from 'node:crypto';
import { and, count, eq, ilike, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';
import {
  commercialProducts as products,
  commercialMaterials as materials,
  productMaterials as links,
  commercialFiles as files,
} from '../db/schema';
import {
  checkedSelection,
  checkRevision,
  conflict,
  unavailable,
  likeSearch,
  type Product,
  type Material,
  type PageFilters,
  type ProductInput,
} from './commercialInput';
import { readProductFiles, withCommercialFiles } from './commercialFiles';

const productColumns = {
  id: products.id,
  code: products.code,
  name: products.name,
  profile: products.profile,
  revision: products.revision,
  archived: products.archived,
};
const materialColumns = {
  id: materials.id,
  name: materials.name,
  kind: materials.kind,
  revision: materials.revision,
  archived: materials.archived,
  file: { id: files.id, name: files.name, mime: files.mime, size: files.size },
};

async function withLinks(
  db: TendersDb,
  account: number,
  rows: Omit<Product, 'materialIds'>[],
): Promise<Product[]> {
  if (!rows.length) return [];
  const matches = await db
    .select({ product: links.productId, material: links.materialId })
    .from(links)
    .where(
      and(
        eq(links.accountId, account),
        inArray(
          links.productId,
          rows.map((row) => row.id),
        ),
      ),
    )
    .orderBy(links.productId, links.materialId);
  const ids = new Map<string, string[]>();
  for (const link of matches) {
    const list = ids.get(link.product) ?? [];
    list.push(link.material);
    ids.set(link.product, list);
  }
  return rows.map((row) => ({ ...row, materialIds: ids.get(row.id) ?? [] }));
}

// O seletor de preços só aceita os produtos que já têm parâmetros de cobrança.
function configured(row: Omit<typeof products.$inferSelect, 'accountId'>): row is Omit<Product, 'materialIds'> {
  return row.code !== null && 'billing' in row.profile;
}

export async function listProducts(db: TendersDb, account: number, filters: PageFilters) {
  const pattern = likeSearch(filters.q);
  const rows = await db
    .select(productColumns)
    .from(products)
    .where(
      and(
        eq(products.accountId, account),
        isNotNull(products.code),
        eq(products.archived, filters.archived === 'true'),
        filters.q
          ? or(
              ilike(products.name, pattern),
              ilike(products.code, pattern),
              ilike(sql`${products.profile}->>'category'`, pattern),
            )
          : undefined,
      ),
    )
    .orderBy(products.name, products.id)
    .limit(21)
    .offset(filters.page * 20);
  return withLinks(db, account, rows.filter(configured));
}
export async function selectProducts(db: TendersDb, account: number, ids: string[], previous: string[] = []) {
  if (!ids.length) return [];
  const rows = await db
    .select(productColumns)
    .from(products)
    .where(and(eq(products.accountId, account), inArray(products.id, ids)));
  return withLinks(db, account, checkedSelection(ids, rows.filter(configured), previous));
}
function materialQuery(db: TendersDb, account: number) {
  return db
    .select(materialColumns)
    .from(materials)
    .innerJoin(files, and(eq(files.accountId, account), eq(materials.fileId, files.id)));
}
export async function listMaterials(db: TendersDb, account: number, filters: PageFilters): Promise<Material[]> {
  return materialQuery(db, account)
    .where(
      and(
        eq(materials.accountId, account),
        eq(materials.archived, filters.archived === 'true'),
        filters.q
          ? or(ilike(materials.name, likeSearch(filters.q)), ilike(files.name, likeSearch(filters.q)))
          : undefined,
      ),
    )
    .orderBy(materials.name, materials.id)
    .limit(21)
    .offset(filters.page * 20);
}
export async function selectMaterials(
  db: TendersDb,
  account: number,
  ids: string[],
  previous: string[] = [],
): Promise<Material[]> {
  if (!ids.length) return [];
  const rows = await materialQuery(db, account).where(
    and(eq(materials.accountId, account), inArray(materials.id, ids)),
  );
  return checkedSelection(ids, rows, previous);
}

export async function listCatalog(db: TendersDb, account: number, filters: PageFilters) {
  return db
    .select({ id: products.id, name: products.name, materialCount: count(links.materialId) })
    .from(products)
    .leftJoin(links, and(eq(links.accountId, account), eq(links.productId, products.id)))
    .where(
      and(
        eq(products.accountId, account),
        eq(products.archived, filters.archived === 'true'),
        filters.q ? ilike(products.name, likeSearch(filters.q)) : undefined,
      ),
    )
    .groupBy(products.accountId, products.id)
    .orderBy(products.name, products.id)
    .limit(21)
    .offset(filters.page * 20);
}

export async function getProduct(db: TendersDb, account: number, id: string) {
  const [product] = await db
    .select({
      name: products.name,
      description: sql<string>`${products.profile}->>'description'`,
      archived: products.archived,
      revision: products.revision,
    })
    .from(products)
    .where(and(eq(products.accountId, account), eq(products.id, id)));
  if (!product) throw unavailable();
  const attached = await materialQuery(db, account)
    .innerJoin(links, and(eq(links.accountId, account), eq(links.materialId, materials.id)))
    .where(and(eq(materials.accountId, account), eq(links.productId, id)))
    .orderBy(files.name, materials.id);
  return { id, ...product, materials: attached };
}

export async function saveProduct(
  db: TendersDb,
  storage: ObjectStorage | null,
  account: number,
  id: string | undefined,
  input: ProductInput,
) {
  const { materialIds, revision, archived, name, description } = input;
  checkRevision(id, revision);
  const uploads = await readProductFiles(input.uploads);
  return withCommercialFiles(db, storage, account, uploads, async (tx) => {
    const previous = id
      ? await tx
          .select({ materialId: links.materialId })
          .from(links)
          .where(and(eq(links.accountId, account), eq(links.productId, id)))
      : [];
    await selectMaterials(
      tx,
      account,
      materialIds,
      previous.map((row) => row.materialId),
    );
    // A ficha comercial antiga também guarda parâmetros usados em preços e dados técnicos.
    const [saved] = id
      ? await tx
          .update(products)
          .set({
            name,
            archived,
            revision: revision + 1,
            profile: sql`${products.profile} || jsonb_build_object('description', ${description}::text)`,
          })
          .where(and(eq(products.accountId, account), eq(products.id, id), eq(products.revision, revision)))
          .returning({ id: products.id })
      : await tx
          .insert(products)
          .values({ accountId: account, id: randomUUID(), name, archived, profile: { description } })
          .returning({ id: products.id });
    if (!saved) throw conflict();

    const added = uploads.map(({ info }) => ({
      id: randomUUID(),
      accountId: account,
      name: info.name,
      fileId: info.id,
      kind: 'file' as const,
    }));
    if (added.length) await tx.insert(materials).values(added);
    const removed = previous.map((row) => row.materialId).filter((mid) => !materialIds.includes(mid));
    if (removed.length)
      await tx
        .delete(links)
        .where(
          and(eq(links.accountId, account), eq(links.productId, saved.id), inArray(links.materialId, removed)),
        );
    const attach = materialIds.filter((mid) => !previous.some((row) => row.materialId === mid));
    attach.push(...added.map((row) => row.id));
    if (attach.length)
      await tx
        .insert(links)
        .values(attach.map((materialId) => ({ accountId: account, materialId, productId: saved.id })));
    return saved;
  });
}
