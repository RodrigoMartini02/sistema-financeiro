import { randomUUID } from 'node:crypto';
import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import type { ObjectStorage } from '../objectStorage';
import {
  commercialProducts as products,
  commercialMaterials as materials,
  productMaterials as links,
  commercialFiles as files,
} from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import {
  checkedSelection,
  checkRevision,
  conflict,
  unavailable,
  likeSearch,
  type Product,
  type Material,
  type PageFilters,
  type MaterialInput,
  type ProductInput,
} from './commercialInput';
import { readCommercialFile, withCommercialFiles } from './commercialFiles';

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

async function withLinks(db: TendersDb, account: number, rows: Omit<Product, 'materialIds'>[]): Promise<Product[]> {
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

export async function listProducts(db: TendersDb, account: number, filters: PageFilters) {
  const pattern = likeSearch(filters.q);
  const rows = await db
    .select(productColumns)
    .from(products)
    .where(
      and(
        eq(products.accountId, account),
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
  return withLinks(db, account, rows);
}
export async function selectProducts(db: TendersDb, account: number, ids: string[], previous: string[] = []) {
  if (!ids.length) return [];
  const rows = await db
    .select(productColumns)
    .from(products)
    .where(and(eq(products.accountId, account), inArray(products.id, ids)));
  return withLinks(db, account, checkedSelection(ids, rows, previous));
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
        filters.q ? ilike(materials.name, likeSearch(filters.q)) : undefined,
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

export async function saveProduct(db: TendersDb, account: number, id: string | undefined, input: ProductInput) {
  checkRevision(id, input.revision);
  const { materialIds, revision, ...data } = input;
  if (id && data.profile.relatedIds.includes(id))
    throw new RequestInputError('Escolha outros produtos como relacionados.');
  try {
    return await db.transaction(async (tx) => {
      const [before] = id ? await selectProducts(tx, account, [id], [id]) : [];
      if (id && before?.revision !== revision) throw conflict();
      await selectProducts(tx, account, data.profile.relatedIds, before?.profile.relatedIds);
      await selectMaterials(tx, account, materialIds, before?.materialIds);
      const [saved] = id
        ? await tx
            .update(products)
            .set({ ...data, revision: revision + 1 })
            .where(and(eq(products.accountId, account), eq(products.id, id), eq(products.revision, revision)))
            .returning(productColumns)
        : await tx
            .insert(products)
            .values({ ...data, id: randomUUID(), accountId: account })
            .returning(productColumns);
      if (!saved) throw conflict();
      if (id) await tx.delete(links).where(and(eq(links.accountId, account), eq(links.productId, id)));
      if (materialIds.length)
        await tx
          .insert(links)
          .values(materialIds.map((materialId) => ({ accountId: account, materialId, productId: saved.id })));
      return { ...saved, materialIds };
    });
  } catch (error) {
    if (error instanceof Error && error.cause instanceof Error && 'code' in error.cause && error.cause.code === '23505')
      throw new RequestInputError('Código já cadastrado. Confira os produtos arquivados.', 409);
    throw error;
  }
}
export async function saveMaterial(
  db: TendersDb,
  storage: ObjectStorage | null,
  account: number,
  id: string | undefined,
  input: MaterialInput,
) {
  checkRevision(id, input.revision);
  const { file, revision, ...data } = input;
  const [previous] = id ? await selectMaterials(db, account, [id], [id]) : [];
  if (id && previous?.revision !== revision) throw conflict();
  if (!file && previous?.kind !== input.kind)
    throw new RequestInputError('Informe o arquivo para este tipo de material.');
  const upload = file ? await readCommercialFile(file, data.kind) : undefined;
  const info = upload?.info ?? previous?.file;
  if (!info) throw unavailable();
  return withCommercialFiles(db, storage, account, upload ? [upload] : [], async (tx) => {
    const fields = { ...data, fileId: info.id };
    const [saved] = id
      ? await tx
          .update(materials)
          .set({ ...fields, revision: revision + 1 })
          .where(and(eq(materials.accountId, account), eq(materials.id, id), eq(materials.revision, revision)))
          .returning({ id: materials.id })
      : await tx
          .insert(materials)
          .values({ ...fields, id: randomUUID(), accountId: account })
          .returning({ id: materials.id });
    if (!saved) throw conflict();
    return { ...data, id: saved.id, revision: revision + 1, file: info };
  });
}
