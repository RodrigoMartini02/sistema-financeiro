import { z } from 'zod';
import { RequestInputError } from '../utils/requestInput';

export const commercialId = z.string().uuid();
export const label = z.string().trim().min(1).max(180);
export const revision = z.number().int().nonnegative().max(2147483646);
export const uniqueIds = z
  .array(commercialId)
  .max(100)
  .refine((ids) => ids.length === new Set(ids).size);
export const pageFilters = z
  .object({
    q: z.string().trim().max(120).default(''),
    page: z.coerce.number().int().min(0).max(100000).default(0),
    archived: z.enum(['true', 'false']).default('false'),
  })
  .strict();
export type PageFilters = z.infer<typeof pageFilters>;
// As versões de preços continuam usando a ficha completa anterior ao catálogo simples.
export type ProductProfile = {
  category: string;
  unit: string;
  billing: 'monthly' | 'once' | 'hour' | 'production';
  service: 'implementation' | 'conversion' | 'training' | 'support' | 'other';
  description: string;
  technical: string;
  features: string[];
  included: boolean;
  relatedIds: string[];
};
export type StoredProductProfile = ProductProfile | { description: string };
export type Product = {
  id: string;
  code: string;
  name: string;
  profile: ProductProfile;
  materialIds: string[];
  archived: boolean;
  revision: number;
};
export const upload = z.object({ name: z.string().min(1).max(300), data: z.string().max(35000000) }).strict();
export type Upload = z.infer<typeof upload>;
export const productInput = z
  .object({
    name: label,
    description: z.string().trim().max(6000).default(''),
    materialIds: uniqueIds.default([]),
    uploads: z.array(upload).max(100).default([]),
    archived: z.boolean().default(false),
    revision,
  })
  .strict()
  .refine(({ materialIds, uploads }) => materialIds.length + uploads.length <= 100);
export type ProductInput = z.infer<typeof productInput>;
export type MaterialKind = 'file' | 'folder' | 'presentation' | 'video' | 'manual';
export type FileInfo = { id: string; name: string; size: number; mime: string };
export type Material = {
  id: string;
  name: string;
  kind: MaterialKind;
  archived: boolean;
  revision: number;
  file: FileInfo;
};

export function parseCommercial<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new RequestInputError('Confira os campos obrigatórios, limites e vínculos comerciais.');
  return result.data;
}
export const unavailable = () => new RequestInputError('Registro comercial indisponível.', 404);
export const conflict = () => new RequestInputError('O registro foi alterado. Reabra antes de continuar.', 409);
export const likeSearch = (term: string) => '%' + term.replace(/[\\%_]/g, '\\$&') + '%';
export function checkRevision(id: string | undefined, version: number) {
  if (!!id !== !!version) throw conflict();
}
export function checkedSelection<T extends { id: string; archived: boolean }>(
  ids: string[],
  rows: T[],
  previous: string[] = [],
): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (new Set(ids).size !== ids.length) throw new RequestInputError('Há itens repetidos na seleção.');
  return ids.map((id) => {
    const row = byId.get(id);
    if (!row || (row.archived && !previous.includes(id)))
      throw new RequestInputError('Confira a seleção. Há itens arquivados ou indisponíveis.');
    return row;
  });
}
