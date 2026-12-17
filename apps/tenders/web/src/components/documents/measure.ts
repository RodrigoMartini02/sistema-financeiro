import type { Editor } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { pageKey, updatePages } from './pageExtension';
import { signature, px, type Layout } from './format';
import { pageSizes, paginate, type Unit, type Cut } from './pagination';
import type { StudioPaper } from './studio';
import type { Resolved } from './variables';

export async function readyFonts() {
  await Promise.all(
    ['Roboto', 'Noto Serif', 'IBM Plex Mono'].flatMap((family) =>
      ['400', '700', 'italic 400', 'italic 700'].map((weight) =>
        document.fonts.load(weight + ' 12pt "' + family + '"'),
      ),
    ),
  );
  await document.fonts.ready;
}

function renderFields(root: HTMLElement, layout: Layout, context: Resolved) {
  for (const token of root.querySelectorAll<HTMLElement>('.document-token')) {
    const key = token.dataset.documentToken!;
    const grid = context.grids[key];
    const value = context.values[key] ?? '';
    token.title = token.getAttribute('label') || key;
    if (!grid?.length) {
      if (token.textContent !== value || token.querySelector('table')) token.textContent = value;
      continue;
    }
    const table = document.createElement('table');
    if (key === 'proposal.items' || key === 'quote.recurring' || key === 'quote.services') {
      for (const width of key === 'proposal.items' ? [8, 29, 8, 11, 16, 11, 17] : [8, 32, 10, 12, 18, 20]) {
        const column = document.createElement('col');
        column.style.width = width + '%';
        table.append(column);
      }
    }
    for (const [index, row] of grid.entries()) {
      const tr = table.insertRow();
      for (const value of row) {
        const cell = document.createElement(index ? 'td' : 'th');
        cell.textContent = value;
        tr.append(cell);
      }
    }
    token.replaceChildren(table);
  }
  for (const block of root.querySelectorAll<HTMLElement>('.signatureBlock')) {
    const lines = signature(layout, context);
    const space = (layout.signatureSpace ?? (layout.institutional ? 3 : 1)) + 'cm';
    block.style.paddingTop = space;
    if (block.textContent !== lines.join('') || block.childElementCount !== lines.length)
      block.replaceChildren(
        ...lines.map((text, i) => {
          const div = document.createElement(i ? 'div' : 'strong');
          div.textContent = text;
          return div;
        }),
      );
  }
}

export type Fragment = { node: Text; start: number; end: number; rect: DOMRect };
export function fragments(node: Text) {
  const parts: Fragment[] = [];
  const range = document.createRange();
  function measure(start: number, end: number) {
    range.setStart(node, start);
    range.setEnd(node, end);
    return range.getBoundingClientRect();
  }
  for (let start = 0; start < node.length;) {
    const first = measure(start, start + 1);
    let end = node.length;
    if (Math.abs(measure(end - 1, end).top - first.top) > 1) {
      let low = start + 1;
      while (low < end) {
        const mid = (low + end) >>> 1;
        if (Math.abs(measure(mid, mid + 1).top - first.top) < 1) low = mid + 1;
        else end = mid;
      }
    }
    parts.push({ node, start, end, rect: measure(start, end) });
    start = end;
  }
  return parts;
}
export function textNodes(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.nodeValue) texts.push(node as Text);
  return texts;
}

type Anchor = { node: Node; start: number };
function lineBoxes(element: HTMLElement, top: number, bottom: number, scale: number, origin: number) {
  const boxes: { top: number; bottom: number; anchor: Anchor }[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  function add(rect: DOMRect, anchor: Anchor) {
    if (!rect.height) return;
    const middle = ((rect.top + rect.bottom) / 2 - origin) / scale;
    const previous = boxes[boxes.length - 1];
    if (previous && middle < previous.bottom - 1) return;
    const parent = anchor.node.parentElement!;
    const leading = Math.max(
      parseFloat(getComputedStyle(parent).lineHeight),
      parseFloat(getComputedStyle(element).lineHeight),
    );
    const y = Math.max(top, middle - leading / 2);
    if (previous) previous.bottom = y;
    boxes.push({ top: previous ? y : top, bottom: middle + leading / 2, anchor });
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('.ds-flow-gap, .ds-marker')) continue;
    if (node instanceof Text) {
      for (const part of fragments(node)) add(part.rect, part);
    } else if (node instanceof HTMLBRElement && !node.classList.contains('ProseMirror-trailingBreak'))
      add(node.getBoundingClientRect(), {
        node: node.parentNode!,
        start: Array.prototype.indexOf.call(node.parentNode!.childNodes, node),
      });
  }
  if (!boxes.length) return [{ top, bottom, anchor: { node: element, start: 0 } }];
  boxes[boxes.length - 1].bottom = bottom;
  return boxes;
}

type Block = Omit<Unit, 'lines'> & {
  element: HTMLElement;
  heading?: HTMLTableRowElement;
  lines?: () => ReturnType<typeof lineBoxes>;
};
function collect(editor: Editor, layout: Layout, origin: number, scale: number) {
  const root = editor.view.dom;
  const blocks: Block[] = [];
  let remainingRows = 0;
  const targets = root.querySelectorAll<HTMLElement>('p,h1,h2,h3,hr,img[data-hash],.signatureBlock,.pageBreak,tr');
  for (const element of targets) {
    if (element.closest('.ds-flow-gap') || element.parentElement?.closest('tr')) continue;
    if (element.matches('p,h1,h2,h3') && element.querySelector('table')) continue;
    const rect = element.getBoundingClientRect();
    if (element.matches('p,h1,h2,h3') && element.style.paddingLeft) {
      const css = getComputedStyle(element);
      const inner = rect.width / scale - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      if (inner - Math.max(0, parseFloat(css.textIndent)) < 8)
        throw Error('Os recuos ultrapassam a largura disponível. Reduza os recuos ou as margens laterais.');
    }
    const top = (rect.top - origin) / scale,
      bottom = (rect.bottom - origin) / scale;
    const flags = element.dataset;
    const block: Block = {
      element,
      top,
      bottom,
      manual: element.matches('.pageBreak'),
      keep: flags.keep === 'yes',
      whole: flags.whole === 'yes',
      widows: flags.widows === 'yes',
      breakBefore: flags.break === 'yes',
    };
    if (element instanceof HTMLTableRowElement) {
      const table = element.closest('table')!;
      const first = table.rows[0];
      if (first.querySelector('th')) {
        if (first === element) block.keep = true;
        else if (layout.repeatHeader !== false) {
          block.heading = first;
          block.header = first.getBoundingClientRect().height / scale;
        }
      }
      // Considere somente linhas originais, sem os intervalos e cabeçalhos repetidos.
      if (element === first) remainingRows = 0;
      const continuation = remainingRows > 0;
      remainingRows = Math.max(remainingRows, ...Array.from(element.cells, (cell) => cell.rowSpan)) - 1;
      if (continuation) {
        blocks[blocks.length - 1].bottom = bottom;
        continue;
      }
    } else if (element.matches('p,h1,h2,h3')) {
      let lines: ReturnType<typeof lineBoxes> | undefined;
      block.lines = () => (lines ??= lineBoxes(element, top, bottom, scale, origin));
    }
    blocks.push(block);
  }
  return blocks;
}

function gapNode(row: boolean, space: number, heading?: HTMLTableRowElement) {
  const node = document.createElement(row ? 'tr' : 'span');
  node.className = 'ds-flow-gap';
  node.style.height = space + 'px';
  node.setAttribute('aria-hidden', 'true');
  if (row) {
    const cell = document.createElement('td');
    cell.style.height = space + 'px';
    node.append(cell);
  }
  if (heading) {
    const clone = heading.cloneNode(true) as HTMLTableRowElement;
    clone.className = 'ds-flow-gap ds-repeat';
    return clone;
  }
  return node;
}

function applyCuts(editor: Editor, blocks: Block[], cuts: ReturnType<typeof paginate>['cuts']) {
  const { view, state } = editor;
  const gaps: Decoration[] = [];
  // Ordem inversa preserva os offsets de texto dentro de variáveis atômicas extensas.
  for (const { index, line, space, header } of cuts.slice().reverse()) {
    const block = blocks[index];
    const element = block.element;
    const row = element instanceof HTMLTableRowElement;
    const point = line
      ? block.lines!()[line].anchor
      : { node: element.parentNode!, start: Array.prototype.indexOf.call(element.parentNode!.childNodes, element) };
    const atom =
      point.node.parentElement?.closest('.document-token') ??
      (point.node instanceof Element && point.node.closest('.document-token'));
    if (atom) {
      const range = document.createRange();
      range.setStart(point.node, point.start);
      range.collapse(true);
      if (header) range.insertNode(gapNode(true, 0, block.heading));
      range.insertNode(gapNode(row, space));
      continue;
    }
    const pos = view.posAtDOM(point.node, point.start);
    const key = (row ? 'row' : 'gap') + space.toFixed(3);
    gaps.push(Decoration.widget(pos, () => gapNode(row, space), { key, side: -2, marks: [], ignoreSelection: true }));
    if (header)
      gaps.push(
        Decoration.widget(pos, () => gapNode(true, 0, block.heading), { side: -1, marks: [], ignoreSelection: true }),
      );
  }
  const next = DecorationSet.create(state.doc, gaps);
  const current = pageKey.getState(state)!.gaps.find();
  if (
    current.length !== gaps.length ||
    next.find().some((gap, i) => !gap.spec.key || current[i].from !== gap.from || current[i].spec.key !== gap.spec.key)
  )
    updatePages(editor, { gaps: next });
}

// O ProseMirror compartilha os nós imutáveis entre edições. Comece no bloco modificado
// e recue por grupos "manter com o próximo". Fontes, campos, imagens e margens invalidam o prefixo.
type Snapshot = { doc: Editor['state']['doc']; layout: Layout; inputs: string; cuts: Cut[] };
const lastLayout = new WeakMap<Editor, Snapshot>();

export function reflow(editor: Editor, layout: Layout, paper: StudioPaper, context: Resolved, host: HTMLElement) {
  if (pageKey.getState(editor.state)?.layout !== layout) updatePages(editor, { layout });
  const root = editor.view.dom;
  const scale = host.getBoundingClientRect().width / (210 * px);
  const heights = new Map<string, number>();
  for (const piece of host.querySelectorAll<HTMLElement>('[data-piece]'))
    heights.set(piece.dataset.piece!, piece.scrollHeight / px);
  const areas = pageSizes(layout, paper, heights);
  if (areas.some((area) => area.height < 10))
    throw Error(
      'Área útil insuficiente. Reduza as margens ou a distância do timbrado e confira a função dos elementos.',
    );
  host.style.setProperty('--ds-top', areas[0].top + 'mm');
  host.style.setProperty('--ds-max-image', Math.min(...areas.map((area) => area.height)) + 'mm');
  host.classList.add('ds-measuring');
  try {
    for (const item of root.querySelectorAll('.document-token .ds-flow-gap')) {
      const parent = item.parentNode!;
      item.remove();
      parent.normalize();
    }
    renderFields(root, layout, context);
    const origin = root.getBoundingClientRect().top;
    const blocks = collect(editor, layout, origin, scale);
    const inputs = JSON.stringify([
      areas,
      context.values,
      context.grids,
      Array.from(root.querySelectorAll('img'), (image) => [image.naturalWidth, image.naturalHeight]),
    ]);
    const old = lastLayout.get(editor);
    const doc = editor.state.doc;
    let until = 0;
    if (old?.layout === layout && old.inputs === inputs) {
      const changed = old.doc.content.findDiffStart(doc.content);
      if (changed === null) until = blocks.length;
      else if (changed > 0) {
        const pos = doc.resolve(changed);
        const boundary = pos.depth ? pos.before(1) : changed;
        const element = editor.view.nodeDOM(boundary);
        if (element)
          until = Math.max(
            0,
            blocks.findIndex((block) => element === block.element || element.contains(block.element)) - 1,
          );
      }
    }
    const result = paginate(blocks, areas, old && until ? { until, cuts: old.cuts } : undefined);
    applyCuts(editor, blocks, result.cuts);
    lastLayout.set(editor, { doc, layout, inputs, cuts: result.cuts });
    return { count: result.count, areas };
  } finally {
    host.classList.remove('ds-measuring');
  }
}
