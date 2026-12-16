import type { Content, ContentText, Style, TDocumentDefinitions, TableCell, Alignment } from 'pdfmake/interfaces';
import type { EditorNode, StudioWriting, StudioPaper } from './studio';
import { fill, type Resolved } from './variables';
export type PrintJob = { writing: StudioWriting; paper: StudioPaper; context: Resolved; images: Record<string, string> };
const mm = (value: number) => (value * 72) / 25.4;
function style(node: EditorNode) {
  const css: Style = {};
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') css.bold = true;
    if (mark.type === 'italic') css.italics = true;
    if (mark.type === 'strike' || mark.type === 'underline') {
      const previous = Array.isArray(css.decoration) ? css.decoration : [];
      css.decoration = [...previous, mark.type === 'strike' ? 'lineThrough' : 'underline'];
    }
    if (mark.type === 'textStyle') {
      const attrs = mark.attrs;
      if (attrs?.fontFamily) css.font = String(attrs.fontFamily);
      if (attrs?.fontSize) css.fontSize = parseFloat(String(attrs.fontSize));
      if (attrs?.color)
        css.color = String(attrs.color).replace(
          /^rgb\((.+)\)$/,
          (_, rgb: string) =>
            '#' +
            rgb
              .split(',')
              .map((n) => Number(n).toString(16).padStart(2, '0'))
              .join(''),
        );
    }
  }
  return css;
}

function grid(body: TableCell[][], header = true, widths?: string[], dontBreakRows = false): Content {
  return {
    table: { dontBreakRows, headerRows: header ? 1 : 0, widths: widths ?? body[0].map(() => '*'), body },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0.5,
      hLineColor: () => '#b1c2ca',
      vLineColor: () => '#b1c2ca',
      fillColor: (i) => (header && !i ? '#e4f1f3' : null),
    },
    fontSize: 9,
    margin: [0, 5, 0, 10],
  };
}

export function definition({ writing, paper, context, images }: PrintJob): TDocumentDefinitions {
  const { layout } = writing;
  const innerWidth = mm(210 - layout.left - layout.right);
  const text = (node: EditorNode): ContentText => {
    const key = String(node.attrs?.token);
    const value = node.type === 'hardBreak' ? '\n' : node.type === 'documentToken' ? context.values[key] : node.text;
    return { text: value ?? '', ...style(node) };
  };
  function block(n: EditorNode): Content {
    const children = n.content ?? [];
    const align = (n.attrs?.textAlign ?? 'left') as Alignment;
    switch (n.type) {
      case 'pageBreak':
        return { text: '', pageBreak: 'after' };
      case 'horizontalRule':
        return { canvas: [{ type: 'line', x1: 0, x2: innerWidth, y1: 3, y2: 3, lineWidth: 0.8 }], margin: [0, 0, 0, 10] };
      case 'signatureBlock':
        return {
          stack: [
            { text: '________________________________' },
            { text: context.values['signer.name'], bold: true },
            { text: context.values['signer.role'], fontSize: 10 },
          ],
          unbreakable: true,
          alignment: 'center',
          margin: [0, 28, 0, 10],
        };
      case 'image':
        return {
          image: String(n.attrs?.src),
          fit: [Math.min(innerWidth, Number(n.attrs?.width || 300) * 0.75), mm(125)],
          alignment: 'center',
          margin: [0, 0, 0, layout.after],
        };
      case 'bulletList':
        return { ul: children.map(block) };
      case 'orderedList':
        return { ol: children.map(block), start: Number(n.attrs?.start ?? 1) };
      case 'blockquote':
        return { stack: children.map(block), italics: true, margin: [18, 4, 0, 4] };
      case 'listItem':
        return { stack: children.map(block) };
      case 'table': {
        const rows: TableCell[][] = [];
        for (const [r, row] of children.entries()) {
          const cells = (rows[r] ??= []);
          let c = 0;
          for (const cell of row.content ?? []) {
            while (cells[c]) c++;
            const colSpan = Number(cell.attrs?.colspan ?? 1),
              rowSpan = Number(cell.attrs?.rowspan ?? 1);
            for (let y = r; y < r + rowSpan; y++) {
              const line = (rows[y] ??= []);
              for (let x = c; x < c + colSpan; x++) line[x] = {};
            }
            cells[c] = { stack: (cell.content ?? []).map(block), bold: cell.type === 'tableHeader', colSpan, rowSpan };
          }
        }
        return grid(rows, children[0]?.content?.[0]?.type === 'tableHeader');
      }
      default: {
        const heading = n.type === 'heading';
        const runs: ContentText[] = [];
        const parts: Content[] = [];
        const flush = () => {
          if (!runs.length) return;
          parts.push({
            text: runs.splice(0),
            alignment: align,
            bold: heading,
            fontSize: heading ? [18, 15, 13][Number(n.attrs?.level ?? 1) - 1] : undefined,
            margin: [0, heading ? 6 : 0, 0, layout.after],
          });
        };
        for (const child of children) {
          const key = String(child.attrs?.token);
          const data = context.grids[key];
          if (child.type === 'documentToken' && data?.length) {
            flush();
            parts.push(
              grid(
                data.map((row, i) => row.map((value) => ({ text: value, bold: i === 0, fontSize: 8 }))),
                true,
                key === 'proposal.items' ? ['8%', '29%', '8%', '11%', '16%', '11%', '17%'] : undefined,
                innerWidth > 390 && data.every((row) => row.every((cell) => cell.length <= 220)),
              ),
            );
          } else runs.push(text(child));
        }
        flush();
        return parts.length ? { stack: parts } : { text: ' ', margin: [0, 0, 0, layout.after] };
      }
    }
  }
  function background(page: number): Content {
    const parts: Content[] = [];
    for (const p of paper.pieces) {
      if ((p.pages === 'first' && page !== 1) || (p.pages === 'following' && page === 1)) continue;
      const absolutePosition = { x: mm(p.x), y: mm(p.y) };
      const width = mm(p.width),
        height = mm(p.height);
      if (p.type === 'image') parts.push({ image: p.image!, fit: [width, height], absolutePosition, opacity: p.opacity });
      if (p.type === 'line')
        parts.push({
          canvas: [{ type: 'rect', x: 0, y: 0, w: width, h: height, color: p.color, fillOpacity: p.opacity }],
          absolutePosition,
        });
      if (p.type === 'text')
        parts.push({
          columns: [
            {
              width,
              text: fill(p.text, context),
              color: p.color,
              bold: p.bold,
              fontSize: p.fontSize,
              alignment: p.align,
              opacity: p.opacity,
              lineHeight: 1,
            },
          ],
          absolutePosition,
        });
    }
    return { stack: parts };
  }
  // Não deixe a assinatura sozinha na página seguinte ao local e à data.
  const content: Content[] = [];
  const nodes = writing.body.content ?? [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (
      node.type === 'paragraph' &&
      node.content?.length === 1 &&
      node.content[0].attrs?.token === 'date.place' &&
      nodes[i + 1]?.type === 'signatureBlock'
    ) {
      content.push({ stack: [block(node), block(nodes[++i])], unbreakable: true });
    } else content.push(block(node));
  }
  return {
    pageSize: 'A4',
    pageMargins: [mm(layout.left), mm(layout.top), mm(layout.right), mm(layout.bottom)],
    defaultStyle: { font: 'Roboto', fontSize: 11, lineHeight: layout.spacing, color: '#182a36' },
    images,
    content,
    background,
    footer: paper.numbers
      ? (page, count) => ({
          text: page + ' / ' + count,
          fontSize: 8,
          alignment: 'right',
          color: '#445962',
          margin: [0, mm(layout.bottom) - 18, mm(12), 0],
        })
      : undefined,
    watermark: paper.watermark
      ? { text: fill(paper.watermark, context), opacity: 0.09, color: '#154359', bold: true }
      : undefined,
  };
}
