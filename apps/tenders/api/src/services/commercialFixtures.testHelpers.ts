import { randomUUID } from 'node:crypto';
import type { Product } from './commercialInput';
import type { PriceSheet } from './commercialPricing';

export function sampleProduct(
  code: string,
  billing: Product['profile']['billing'] = 'monthly',
  included = false,
): Product {
  return {
    id: randomUUID(),
    revision: 1,
    name: 'Solução ' + code,
    code,
    materialIds: [],
    archived: false,
    profile: {
      category: 'Principal',
      unit: 'un',
      description: 'Exemplo',
      technical: '',
      features: [],
      relatedIds: [],
      included,
      billing,
      service: 'other',
    },
  };
}
export function sampleSheet(): PriceSheet {
  const products = [1700, 2500, 2500, 4200, 650, 400, 300, 800, 800].map((base, index) => ({
    item: sampleProduct('M' + index),
    base: base * 100,
  }));
  const limits = [5000, 10000, 20000, 30000, 50000, 100000, 200000, 300000];
  const factors = [8000, 10000, 13000, 16000, 19000, 25000, 30000, 35000];
  return {
    name: 'Referência simulada',
    id: randomUUID(),
    start: '2026-01-01',
    end: null,
    version: 1,
    products: products.map((p) => p.item),
    rules: {
      bands: limits.map((max, i) => ({ min: i ? limits[i - 1]! + 1 : 0, max, factor: factors[i]! })),
      increment: 5000,
      markup: 5000,
      partial: false,
      rates: products.map(({ item, base }) => ({ productId: item.id, base, onsite: null, remote: null })),
    },
  };
}
