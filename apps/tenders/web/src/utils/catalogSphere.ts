export const CATALOG_SPHERES = [
  { value: 'M', label: 'Municipal' },
  { value: 'E', label: 'Estadual' },
  { value: 'F', label: 'Federal' },
] as const;

export type CatalogSphere = (typeof CATALOG_SPHERES)[number]['value'];
export const DEFAULT_CATALOG_SPHERE = CATALOG_SPHERES[0].value;

export function parseCatalogSphere(value: string | null): CatalogSphere | undefined {
  return CATALOG_SPHERES.find(({ value: code }) => code === value?.trim().toUpperCase())?.value;
}

export function catalogSphereFromUrl(params: URLSearchParams): CatalogSphere | undefined {
  const spheres = params.getAll('sphere');
  if (spheres.length === 0) return undefined;
  return (spheres.length === 1 ? parseCatalogSphere(spheres[0] ?? null) : undefined) ?? DEFAULT_CATALOG_SPHERE;
}

export function queryWithCatalogSphere(query: string, sphere: CatalogSphere): string {
  const params = new URLSearchParams(query);
  params.delete('sphere');
  params.set('catalogSphere', sphere);
  return params.toString();
}
