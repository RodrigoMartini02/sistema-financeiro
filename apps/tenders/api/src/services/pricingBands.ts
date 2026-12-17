import type { PriceBand } from './pricingRules';

export function bandProblem(bands: PriceBand[]) {
  for (const [index, item] of bands.entries()) {
    if (item.max !== null && item.max < item.min) return 'O fim da faixa deve ser maior ou igual ao início.';
    const last = bands[index - 1];
    if (last && (last.max === null || item.min <= last.max))
      return 'Ordene as faixas sem sobreposição. Só a última pode ficar sem limite.';
  }
  return '';
}
