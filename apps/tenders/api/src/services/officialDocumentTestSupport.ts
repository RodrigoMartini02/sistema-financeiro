import { writeZip, type ZipEntry } from './zipWriter';

/** Um ZIP na memória, para os testes de leitura e de envio. */
export async function zipFixture(entries: Record<string, string | Uint8Array>): Promise<Buffer> {
  const files = Object.entries(entries).map(([name, content]): ZipEntry => ({ name, bytes: Buffer.from(content) }));
  const chunks: Buffer[] = [];
  for await (const chunk of writeZip(files, new Date('2026-12-28T12:00:00-03:00'))) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** Um PDF de uma página por texto; o texto vazio vira uma página só com desenho. */
export function pdfFixture(...texts: string[]): Buffer {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${texts.map((_text, index) => `${4 + index * 2} 0 R`).join(' ')}] /Count ${texts.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  for (const [index, text] of texts.entries()) {
    const lines = text.split('\n').map((line) => `(${line.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ');
    const stream = text ? `BT /F1 12 Tf 14 TL 40 700 Td ${lines} ET` : '10 10 100 100 re f';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`);
  }
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(pdf + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
