import { stride, px, type Layout, pageArea } from './format';
import type { StudioPaper } from './studio';

export type Unit = {
  top: number;
  bottom: number;
  manual?: boolean;
  breakBefore?: boolean;
  keep?: boolean;
  whole?: boolean;
  widows?: boolean;
  header?: number;
  lines?: () => { top: number; bottom: number }[];
};
export type Cut = { index: number; line: number; space: number; header: number };
export function pageSizes(layout: Layout, paper: StudioPaper, heights?: Map<string, number>) {
  return [true, false].map((first) => pageArea(layout, paper, first, heights));
}

// Coordenadas no fluxo sem intervalos. Nenhuma quebra calculada é gravada no documento.
export type Prefix = { until: number; cuts: Cut[] };
export function paginate(units: Unit[], areas: ReturnType<typeof pageSizes>, prefix?: Prefix) {
  let first = prefix?.until ?? 0;
  while (first > 0 && units[first - 1].keep) first--;
  const cuts = prefix?.cuts.filter((cut) => cut.index < first) ?? [];
  let page = cuts.length;
  let offset = cuts.reduce((sum, cut) => sum + cut.space + cut.header, 0);
  let start = page * stride + (areas[Math.min(page, 1)].top - areas[0].top) * px - offset;
  const area = (index: number) => areas[Math.min(index, 1)];
  const tolerance = 0.05; // arredondamento subpixel do navegador, em px
  const height = () => area(page).height * px;
  const limit = () => start + height() + tolerance;
  function advance(index: number, line: number, y: number, header = 0) {
    page++;
    const next = page * stride + (area(page).top - areas[0].top) * px;
    const space = next - y - offset;
    cuts.push({ index, line, space, header });
    offset += space + header;
    start = y - header;
  }
  for (let i = first; i < units.length; i++) {
    const unit = units[i];
    const { top, bottom } = unit;
    if (unit.manual) {
      advance(i, 0, top);
      continue;
    }
    if (unit.breakBefore && top > start + 0.1) advance(i, 0, top);
    let end = i;
    while (units[end]?.keep && units[end + 1] && !units[end + 1].manual && !units[end + 1].breakBefore) end++;
    if (end > i && top > start + 0.1) {
      const last = units[end];
      let required = last.bottom;
      if (required - top > area(page + 1).height * px + tolerance && last.lines) {
        const lines = last.lines();
        required = (lines[last.widows ? 1 : 0] ?? lines[0])?.bottom ?? required;
      }
      if (required > limit() && required - top <= area(page + 1).height * px + tolerance) advance(i, 0, top);
    }
    if (bottom <= limit()) continue;
    const header = unit.header ?? 0;
    if (
      (!unit.lines || unit.whole) &&
      bottom - top + header <= area(page + 1).height * px + tolerance &&
      top > start + 0.1
    ) {
      advance(i, 0, top, header);
      continue;
    }
    const lines = unit.lines?.() ?? [{ top, bottom }];
    let from = 0;
    while (from < lines.length) {
      let stop = from;
      while (stop < lines.length && lines[stop].bottom <= limit()) stop++;
      if (stop === lines.length) break;
      if (unit.widows && lines.length - stop === 1 && stop - from > 1) stop--;
      if (unit.widows && stop - from < 2 && from === 0 && top > start + 0.1) stop = from;
      if (stop === from && lines[from].top <= start + 0.1) {
        if (lines[from].bottom > limit())
          throw Error('Um bloco não cabe na página. Reduza a imagem, a linha da tabela, o espaçamento ou as margens.');
        stop++;
      }
      if (stop >= lines.length) break;
      if (stop === from && lines[stop].bottom - lines[stop].top + header > area(page + 1).height * px + tolerance)
        throw Error('Uma linha ou bloco excede a área útil. Reduza as margens ou divida o conteúdo.');
      advance(i, stop, lines[stop].top, header);
      from = stop;
    }
  }
  return { count: page + 1, cuts };
}
