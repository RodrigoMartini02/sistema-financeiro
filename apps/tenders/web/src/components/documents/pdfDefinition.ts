import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { StudioWriting, StudioPaper } from './studio';
import { fill, type Resolved } from './variables';
import { visible } from './format';
import type { pageSizes } from './pagination';

type Position = { x: number; y: number };
type Box = Position & { w: number; h: number };
export type PrintedPage = {
  labels?: Record<string, (Position & { value: string })[]>;
  text: (Position & {
    value: string;
    font: string;
    size: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    color: string;
  })[];
  boxes: (Box & { header?: boolean })[];
  images: (Box & { hash: string })[];
};
export type PrintJob = {
  writing: StudioWriting;
  paper: StudioPaper;
  context: Resolved;
  images: Record<string, string>;
  pages: PrintedPage[];
  areas: ReturnType<typeof pageSizes>;
  draft: boolean;
};
export type ProposalPreviewJob = {
  kind: 'proposal-preview';
  notice: string;
  adapted: boolean;
  rows: string[][];
  total: string;
};

// Conferência da tabela salva. A emissão oficial usa o editor e as exigências da preparação.
export function proposalPreviewDefinition(job: ProposalPreviewJob): TDocumentDefinitions {
  return {
    pageSize: 'A4',
    pageMargins: [32, 44, 32, 48],
    defaultStyle: { font: 'Roboto', fontSize: 9, color: '#102d41' },
    footer: (page, count) => ({
      text: 'Rascunho   ·   ' + page + ' / ' + count,
      alignment: 'right', margin: [32, 12], color: '#526879',
    }),
    content: [
      { text: job.adapted ? 'Proposta de preços readequada' : 'Proposta de preços', bold: true, fontSize: 16 },
      { text: job.notice, margin: [0, 6, 0, 18], fontSize: 10 },
      {
        table: {
          headerRows: 1,
          widths: [28, '*', 38, 45, 69, 42, 72],
          body: job.rows.map((row, i) => row.map((text, j) => ({
            text, bold: !i, alignment: j > 2 ? 'right' : 'left', fillColor: !i ? '#dceff2' : undefined,
          }))),
        },
        layout: 'lightHorizontalLines',
      },
      { text: 'Total da proposta   ' + job.total, bold: true, alignment: 'right', margin: [0, 14, 0, 0], fontSize: 11 },
    ],
  };
}

const mm = (value: number) => (value * 72) / 25.4;

export function definition({ paper, context, images, pages, draft }: PrintJob): TDocumentDefinitions {
  function background(page: number): Content {
    const parts: Content[] = [];
    for (const p of paper.pieces) {
      if (!visible(p, page === 1)) continue;
      const absolutePosition = { x: mm(p.x), y: mm(p.y) };
      const width = mm(p.width),
        height = mm(p.height);
      if (p.type === 'image')
        parts.push({ image: p.image!, fit: [width, height], absolutePosition, opacity: p.opacity });
      if (p.type === 'line')
        parts.push({
          canvas: [{ type: 'rect', x: 0, y: 0, w: width, h: height, color: p.color, fillOpacity: p.opacity }],
          absolutePosition,
        });
      const lines = pages[page - 1]?.labels?.[p.id];
      if (p.type === 'text' && Array.isArray(lines)) {
        for (const { value, x, y } of lines)
          parts.push({
            text: value,
            absolutePosition: { x, y },
            noWrap: true,
            preserveLeadingSpaces: true,
            color: p.color,
            bold: p.bold,
            fontSize: p.fontSize,
            opacity: p.opacity,
          });
      } else if (p.type === 'text')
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
              lineHeight: 1.02,
              preserveLeadingSpaces: true,
            },
          ],
          absolutePosition,
        });
    }
    if (paper.numbers)
      parts.push({
        text: page + ' / ' + pages.length,
        alignment: 'right',
        fontSize: 8,
        color: '#445962',
        background: '#ffffff',
        absolutePosition: { x: -mm(12), y: mm(289) },
      });
    if (draft)
      parts.push({
        text: 'RASCUNHO',
        bold: true,
        color: '#9a4e12',
        background: '#fff2db',
        fontSize: 9,
        absolutePosition: { x: mm(10), y: mm(289) },
      });
    return { stack: parts };
  }
  const content: Content[] = [];
  for (const [i, page] of pages.entries()) {
    // Inclusive páginas vazias explícitas. Os elementos absolutos não avançam o fluxo do pdfmake.
    content.push({ text: ' ', fontSize: 1, ...(i ? { pageBreak: 'before' as const } : {}) });
    for (const { x, y, w, h, header } of page.boxes) {
      content.push({
        absolutePosition: { x, y },
        canvas: [
          h
            ? {
                type: 'rect',
                x: 0,
                y: 0,
                w,
                h,
                lineColor: '#a3b8c1',
                lineWidth: 0.5,
                color: header ? '#e4f1f3' : undefined,
              }
            : { type: 'line', x1: 0, x2: w, y1: 0, y2: 0, lineColor: '#546d7b', lineWidth: 0.75 },
        ],
      });
    }
    for (const { hash, x, y, w, h } of page.images)
      content.push({ image: hash, fit: [w, h], absolutePosition: { x, y } });
    for (const run of page.text) {
      content.push({
        text: run.value,
        absolutePosition: { x: run.x, y: run.y },
        font: run.font,
        fontSize: run.size,
        bold: run.bold,
        italics: run.italic,
        color: run.color,
        noWrap: true,
        preserveLeadingSpaces: true,
        decoration: [...(run.underline ? ['underline' as const] : []), ...(run.strike ? ['lineThrough' as const] : [])],
      });
    }
  }
  return {
    pageSize: { width: mm(210), height: mm(297) },
    pageMargins: 0,
    defaultStyle: { font: 'Roboto', fontSize: 11, color: '#182a36' },
    content,
    images,
    background,
    watermark: paper.watermark
      ? { text: fill(paper.watermark, context), opacity: 0.09, color: '#154359', bold: true }
      : undefined,
  };
}
