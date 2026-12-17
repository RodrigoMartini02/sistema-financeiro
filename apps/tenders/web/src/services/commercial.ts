import { tendersRequest } from './tendersApi';
import { readFileAsDataUrl } from '../utils/vault';
import type { Product, Material } from '../../../api/src/services/commercialInput';
export type { ProductInput, ProductProfile, Material } from '../../../api/src/services/commercialInput';

export function commercialGet<T>(path: string, signal?: AbortSignal) {
  return tendersRequest<T>('/commercial/' + path, { signal });
}
export function commercialPost<T>(
  path: string,
  body: unknown,
  method: 'POST' | 'PUT' = 'POST',
  signal?: AbortSignal,
) {
  return tendersRequest<T>('/commercial/' + path, { method, body: JSON.stringify(body), signal });
}
type ProductSummary = { id: string; name: string; materialCount: number };
export type ProductDetail = Pick<Product, 'id' | 'name' | 'revision' | 'archived'> & {
  description: string;
  materials: Material[];
};
export type Catalog = { products: Product; materials: Material };
type CatalogPages = Catalog & { 'products/catalog': ProductSummary };
export type Resource = keyof Catalog;
export function commercialData(file: File) {
  const types: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    mp4: 'video/mp4',
  };
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!Object.prototype.hasOwnProperty.call(types, ext)) return readFileAsDataUrl(file);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('Não foi possível ler o arquivo.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file.slice(0, file.size, types[ext]));
  });
}
export function commercialKey(account: number) {
  return ['commercial', account] as const;
}
export function catalogPage<R extends keyof CatalogPages>(
  kind: R,
  q: string,
  page: number,
  archived: boolean,
  signal?: AbortSignal,
) {
  return commercialGet<CatalogPages[R][]>(
    kind + '?' + new URLSearchParams({ q, page: String(page), archived: String(archived) }),
    signal,
  );
}
export function catalogSelection<R extends Resource>(kind: R, ids: string[], signal?: AbortSignal) {
  return commercialPost<Catalog[R][]>(kind + '/selection', { ids }, 'POST', signal);
}
export async function downloadCommercialFile(id: string) {
  const { url, name } = await commercialGet<{ url: string; name: string }>('files/' + encodeURIComponent(id));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.rel = 'noreferrer';
  anchor.click();
}
