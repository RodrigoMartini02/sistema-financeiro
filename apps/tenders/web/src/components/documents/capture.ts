import { fragments, textNodes } from './measure';
import { px, stride } from './format';
import type { pageSizes } from './pagination';
import type { PrintedPage } from './pdfDefinition';

// O PDF recebe as coordenadas das linhas já compostas, em pontos. O zoom é uma transformação externa.
export function capture(host: HTMLElement, count: number, areas?: ReturnType<typeof pageSizes>) {
  const pages: PrintedPage[] = Array.from({ length: count }, () => ({ text: [], boxes: [], images: [] }));
  const origin = host.getBoundingClientRect();
  const scale = origin.width / (210 * px);
  const root = host.querySelector('.tiptap')!;
  function position(rect: DOMRect) {
    const y = (rect.top - origin.top) / scale;
    const index = Math.max(0, Math.floor((y + rect.height / scale / 2) / stride));
    const page = pages[index];
    if (!page) throw Error('A paginação mudou durante a geração. Tente novamente.');
    const area = areas?.[Math.min(index, 1)];
    const middle = y + rect.height / scale / 2 - index * stride;
    if (area && (middle < area.top * px - 1 || middle > area.end * px + 1))
      throw Error('O conteúdo ultrapassa a área útil. Confira os recuos e a altura da tabela antes de exportar.');
    return {
      page,
      x: ((rect.left - origin.left) * 0.75) / scale,
      y: (y - index * stride) * 0.75,
      w: (rect.width * 0.75) / scale,
      h: (rect.height * 0.75) / scale,
    };
  }
  for (const el of root.querySelectorAll<HTMLElement>('td,th,hr,.signatureBlock strong,img[data-hash]')) {
    if (el.closest('tr.ds-flow-gap:not(.ds-repeat)')) continue;
    const { page, x, y, w, h } = position(el.getBoundingClientRect());
    if (el instanceof HTMLImageElement && el.dataset.hash) {
      // O navegador centraliza a imagem ao aplicar object-fit: contain.
      const fit = Math.min(w / el.naturalWidth, h / el.naturalHeight);
      const width = el.naturalWidth * fit;
      const height = el.naturalHeight * fit;
      page.images.push({ x: x + (w - width) / 2, y: y + (h - height) / 2, w: width, h: height, hash: el.dataset.hash });
    } else if (el.matches('td,th')) page.boxes.push({ x, y, w, h, header: el.matches('th') });
    else page.boxes.push({ x, y, w, h: 0 });
  }
  for (const text of textNodes(root)) {
    const parent = text.parentElement!;
    if (parent.closest('.pageBreak,tr.ds-flow-gap:not(.ds-repeat)')) continue;
    const css = getComputedStyle(parent);
    const decoration = [parent, ...ancestors(parent, root)].map((el) => getComputedStyle(el).textDecorationLine);
    const format = {
      font: css.fontFamily.split(',')[0].replace(/["']/g, ''),
      size: parseFloat(css.fontSize) * 0.75,
      bold: Number(css.fontWeight) >= 600,
      italic: css.fontStyle === 'italic',
      underline: decoration.some((d) => d.includes('underline')),
      strike: decoration.some((d) => d.includes('line-through')),
      color:
        '#' +
        (css.color.match(/\d+/g) ?? [])
          .slice(0, 3)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join(''),
    };
    for (const { start, end, rect } of fragments(text)) {
      const line = text.data.slice(start, end);
      if (!line.trim()) continue;
      const runs = css.textAlign === 'justify' ? [...line.matchAll(/\S+[^\S\n]*/g)] : [{ index: 0, 0: line }];
      for (const run of runs) {
        const range = document.createRange();
        range.setStart(text, start + run.index!);
        range.setEnd(text, start + run.index! + run[0].length);
        const { page, x, y } = position(runs.length === 1 && !run.index ? rect : range.getBoundingClientRect());
        const value = run[0].replace(/[\r\n]+/g, '');
        page.text.push({
          x,
          y,
          ...format,
          value: css.textTransform === 'uppercase' ? value.toLocaleUpperCase('pt-BR') : value,
        });
      }
    }
  }
  // O timbrado pode variar entre a primeira página e as demais.
  for (const [index, sheet] of host.querySelectorAll('.ds-sheet').entries()) {
    if (!pages[index]) continue;
    const base = sheet.getBoundingClientRect();
    const labels: NonNullable<PrintedPage['labels']> = {};
    for (const item of sheet.querySelectorAll<HTMLElement>('[data-piece]')) {
      const lines = textNodes(item).flatMap(fragments);
      if (!lines.length) continue;
      labels[item.dataset.piece!] = lines.map(({ rect, node, start, end }) => ({
        value: node.data.slice(start, end).replace(/[\r\n]/g, ''),
        x: ((rect.x - base.x) * 0.75) / scale,
        y: ((rect.y - base.y) * 0.75) / scale,
      }));
    }
    pages[index].labels = labels;
  }
  return pages;
}
function ancestors(el: Element, root: Element) {
  const result: Element[] = [];
  for (let node = el.parentElement; node && node !== root; node = node.parentElement) result.push(node);
  return result;
}
