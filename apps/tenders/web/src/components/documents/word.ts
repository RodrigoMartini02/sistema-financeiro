import {
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Tab,
  Table,
  TableCell,
  TableRow,
  TextRun,
  type IRunOptions,
} from 'docx';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { indent, numbering, paragraphFormat, px, signature, type Format } from './format';
import type { EditorNode } from './studio';
import type { PrintJob } from './pdfDefinition';
import { createPdf, download } from './print';

const twips = (mm: number) => Math.round((mm * 1440) / 25.4);
const line = { style: BorderStyle.SINGLE, color: '546D7B', size: 5 };
const gap = { before: 0, after: 0 };
const emptyPage = () => ({ text: [], boxes: [], images: [] });

// Apenas o timbrado é composto como imagem ancorada atrás do texto. O corpo continua editável.
async function headers(job: PrintJob) {
  if (!job.paper.pieces.length && !job.paper.watermark && !job.draft) return {};
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const blob = await createPdf({
    ...job,
    paper: { ...job.paper, numbers: false },
    pages: [0, 1].map((index) => ({ ...emptyPage(), labels: job.pages[index]?.labels })),
  });
  const task = getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false });
  try {
    const doc = await task.promise;
    async function header(index: number) {
      const page = await doc.getPage(index);
      const canvas = document.createElement('canvas');
      const viewport = page.getViewport({ scale: 3 });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const data = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((value) => (value ? resolve(value) : reject(Error('Erro ao compor o timbrado.')))),
      );
      const picture = new ImageRun({
        type: 'png',
        data: await data.arrayBuffer(),
        transformation: { width: 210 * px, height: 297 * px },
        floating: {
          behindDocument: true,
          allowOverlap: true,
          horizontalPosition: { relative: 'page', offset: 0 },
          verticalPosition: { relative: 'page', offset: 0 },
        },
      });
      return new Header({ children: [new Paragraph({ children: [picture], spacing: gap })] });
    }
    return { first: await header(1), default: await header(2) };
  } finally {
    await task.destroy();
  }
}

function runStyle(node: EditorNode, format: Format): IRunOptions {
  const marks = node.marks ?? [];
  const has = (key: string) => marks.some((mark) => mark.type === key);
  const attrs = marks.find((mark) => mark.type === 'textStyle')?.attrs;
  const color = String(attrs?.color ?? '#182a36')
    .replace(/^rgb\((.+)\)$/, (_, channels: string) =>
      channels
        .split(',')
        .map((channel) => Number(channel).toString(16).padStart(2, '0'))
        .join(''),
    )
    .replace('#', '');
  return {
    font: String(attrs?.fontFamily ?? format.family),
    size: 2 * parseFloat(String(attrs?.fontSize ?? format.size)),
    bold: format.heavy || has('bold'),
    italics: format.slanted || has('italic'),
    strike: has('strike'),
    underline: has('underline') ? {} : undefined,
    allCaps: format.caps,
    color,
  };
}
type Block = Paragraph | Table;
export function wordBody({ writing, context, images, pages }: PrintJob) {
  const { layout } = writing;
  const marker = numbering();
  const pictures = pages.flatMap((page) => page.images);
  const width = twips(210 - layout.left - layout.right);
  function table(rows: EditorNode[]) {
    const columns = rows[0].content!.reduce((n, c) => n + Number(c.attrs?.colspan ?? 1), 0);
    return new Table({
      width: { size: width, type: 'dxa' },
      columnWidths: Array(columns).fill(Math.floor(width / columns)),
      rows: rows.map(
        (row, index) =>
          new TableRow({
            cantSplit: true,
            tableHeader: layout.repeatHeader !== false && !index && row.content?.[0].type === 'tableHeader',
            children: (row.content ?? []).map(
              (cell) =>
                new TableCell({
                  columnSpan: Number(cell.attrs?.colspan ?? 1),
                  rowSpan: Number(cell.attrs?.rowspan ?? 1),
                  shading: cell.type === 'tableHeader' ? { fill: 'E4F1F3' } : undefined,
                  children: (cell.content ?? []).flatMap((child) => block(child, true)),
                }),
            ),
          }),
      ),
    });
  }
  function block(node: EditorNode, nested = false, prefix = ''): Block[] {
    const children = node.content ?? [];
    switch (node.type) {
      case 'horizontalRule':
        return [new Paragraph({ border: { bottom: line }, spacing: gap })];
      case 'pageBreak':
        return [new Paragraph({ children: [new PageBreak()], spacing: { ...gap, line: 1, lineRule: 'exact' } })];
      case 'signatureBlock': {
        const lines = signature(layout, context);
        return lines.map(
          (text, index) =>
            new Paragraph({
              alignment: 'center',
              keepLines: true,
              keepNext: index < lines.length - 1,
              spacing: {
                before: index ? 0 : twips(10 * (layout.signatureSpace ?? (layout.institutional ? 3 : 1))),
                after: 0,
              },
              indent: { left: width / 8, right: width / 8 },
              border: index ? undefined : { top: line },
              children: [new TextRun({ text, font: 'Noto Serif', size: 20, bold: !index })],
            }),
        );
      }
      case 'image': {
        const hash = String(node.attrs?.src);
        const box = pictures.find((picture) => picture.hash === hash);
        if (box) pictures.splice(pictures.indexOf(box), 1);
        const src = images[hash];
        if (!box || !src) throw Error('Imagem indisponível para o Word.');
        return [
          new Paragraph({
            alignment: 'center',
            children: [
              new ImageRun({
                type: src.includes('image/png') ? 'png' : 'jpg',
                data: Uint8Array.from(atob(src.split(',')[1]), (char) => char.charCodeAt(0)),
                transformation: { width: box.w / 0.75, height: box.h / 0.75 },
              }),
            ],
          }),
        ];
      }
      case 'table':
        return [table(children)];
      case 'bulletList':
      case 'orderedList':
        return children.flatMap((item, index) =>
          block(item, true, node.type === 'bulletList' ? '•' : Number(node.attrs?.start ?? 1) + index + '.'),
        );
      case 'listItem':
      case 'blockquote':
        return children.flatMap((child, index) => block(child, true, index ? '' : prefix));
    }
    const format = paragraphFormat(layout, node, nested);
    const label = prefix || marker(format.marker);
    const { left, right, first } = indent(format);
    const offset = prefix ? twips(6) : twips(left * 10);
    const result: Block[] = [];
    const runs: TextRun[] = [];
    if (label)
      runs.push(
        new TextRun({
          children: [label, new Tab()],
          bold: format.markerBold,
          font: format.family,
          size: format.size * 2,
        }),
      );
    function flush() {
      if (!runs.length && children.length) return;
      result.push(
        new Paragraph({
          alignment: format.alignment === 'justify' ? 'both' : format.alignment,
          keepNext: format.keepNext || children[0]?.attrs?.token === 'date.place',
          keepLines: format.keepLines || !!prefix,
          widowControl: format.widows,
          pageBreakBefore: format.breakBefore,
          tabStops: label ? [{ type: 'left', position: offset }] : undefined,
          indent: {
            left: offset,
            right: twips(right * 10),
            ...(prefix || first < 0
              ? { hanging: prefix ? offset : twips(-first * 10) }
              : { firstLine: twips(first * 10) }),
          },
          spacing: {
            before: format.before * 20,
            after: format.after * 20,
            line: Math.round(format.leading * format.size * 20),
            lineRule: 'exact',
          },
          children: runs.splice(0),
        }),
      );
    }
    children.forEach((child, index) => {
      const key = String(child.attrs?.token);
      const rows = context.grids[key];
      if (child.type === 'documentToken' && rows?.length) {
        flush();
        result.push(
          table(
            rows.map((row, r) => ({
              type: 'tableRow',
              content: row.map((text) => ({
                type: r ? 'tableCell' : 'tableHeader',
                content: [
                  { type: 'paragraph', attrs: { format: { size: 9, heavy: !r } }, content: [{ type: 'text', text }] },
                ],
              })),
            })),
          ),
        );
        return;
      }
      const style = runStyle(child, format);
      const value = child.type === 'documentToken' ? (context.values[key] ?? '') : (child.text ?? '');
      if (child.type === 'hardBreak') runs.push(new TextRun({ break: 1 }));
      else
        value.split(/\r?\n/).forEach((text, i) => {
          if (i) runs.push(new TextRun({ break: 1 }));
          const subject =
            !index && !i && node.attrs?.styleName === 'subject' ? text.match(/^\s*objeto\s*:?/i)?.[0] : '';
          if (subject) runs.push(new TextRun({ ...style, text: subject, bold: true }));
          runs.push(new TextRun({ ...style, text: text.slice(subject?.length ?? 0) }));
        });
    });
    flush();
    return result;
  }
  return (writing.body.content ?? []).flatMap((node) => block(node));
}

export async function createWord(job: PrintJob) {
  const { layout } = job.writing;
  const footer = () =>
    new Footer({
      children: [
        new Paragraph({
          alignment: 'right',
          spacing: gap,
          children: [new TextRun({ size: 16, children: [PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES] })],
        }),
      ],
    });
  // O Word aplica uma margem por seção. Use o limite seguro das duas variantes do timbrado.
  const doc = new Document({
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: twips(210), height: twips(297) },
            margin: {
              left: twips(layout.left),
              right: twips(layout.right),
              header: 0,
              footer: twips(3),
              top: twips(Math.max(...job.areas.map((area) => area.top))),
              bottom: twips(297 - Math.min(...job.areas.map((area) => area.end))),
            },
          },
        },
        headers: await headers(job),
        footers: job.paper.numbers ? { first: footer(), default: footer() } : undefined,
        children: wordBody(job),
      },
    ],
  });
  return Packer.toBlob(doc);
}

export async function downloadWord(job: PrintJob, title: string) {
  download(await createWord(job), title + (job.draft ? ' - Rascunho' : ''), 'docx');
}
