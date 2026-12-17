import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultLayout, newPiece, newWriting, noPaper, type StudioPaper } from './studio';
import { pageArea, paragraphFormat, indent, numbering, px, stride } from './format';
import { pageSizes, paginate, type Unit } from './pagination';
import { definition, type PrintedPage } from './pdfDefinition';
import { inspect, previewContext, resolveFields } from './variables';
import { token } from './models';
import { emptySettings } from './studio';
import type { CompanyProfile } from '../../types';

const sizes = pageSizes(defaultLayout, noPaper);
const usable = sizes[0].height * px;
const lines = (top: number, length: number, height = 24): Unit => ({
  top,
  bottom: top + length * height,
  widows: true,
  lines: () => Array.from({ length }, (_, i) => ({ top: top + i * height, bottom: top + (i + 1) * height })),
});

test('A4 com margens institucionais e intervalo de 24 pixels', () => {
  assert.deepEqual(sizes[0], { top: 30, end: 277, height: 247, width: 160 });
  assert.equal(stride, 297 * px + 24);
  for (const count of [1, 2, 3, 10]) {
    const blocks = Array.from({ length: count }, (_, i) => ({ top: i * usable, bottom: (i + 1) * usable }));
    assert.equal(paginate(blocks, sizes).count, count);
    assert.equal(
      paginate(
        blocks.slice(1).map((_, i) => blocks[i]),
        sizes,
      ).count,
      Math.max(1, count - 1),
    );
  }
});
test('cabeçalho, rodapé, segurança, primeira página e fundo decorativo', () => {
  const paper: StudioPaper = {
    numbers: false,
    watermark: 'Teste',
    pieces: [
      newPiece('line', { pages: 'first', y: 35, height: 2 }),
      newPiece('text', { pages: 'following', y: 250, height: 20 }),
      newPiece('line', { zone: 'background', y: 49, height: 50 }),
      newPiece('image', { image: 'logo', x: 0, y: 0, width: 210, height: 297 }),
    ],
  };
  const [first, other] = pageSizes({ ...defaultLayout, safety: 5 }, paper);
  assert.equal(first.top, 42);
  assert.equal(first.end, 277);
  assert.equal(other.top, 30);
  assert.equal(other.end, 245);
  assert.equal(pageArea(defaultLayout, paper, true, new Map([[paper.pieces[0].id, 19]])).top, 57);
  const flow = paginate(
    [
      { top: 0, bottom: 102 },
      { top: 102, bottom: 102, manual: true },
    ],
    [first, other],
  );
  assert.equal(flow.cuts[0].space + 102, stride - 12 * px);
});
test('quebras consecutivas e no final são intencionais e persistem no PDF', () => {
  const manual = { top: 0, bottom: 0, manual: true };
  const flow = paginate([manual, manual], sizes);
  assert.equal(flow.count, 3);
  const pages = Array.from({ length: flow.count }, (): PrintedPage => ({ text: [], images: [], boxes: [] }));
  const context = resolveFields(emptySettings, {} as CompanyProfile, []);
  const doc = definition({
    paper: noPaper,
    writing: newWriting('document', 'none'),
    context,
    pages,
    images: {},
    draft: false,
    areas: sizes,
  });
  assert.ok(Array.isArray(doc.content));
  assert.equal(doc.content.filter((item) => typeof item === 'object' && 'pageBreak' in item).length, 2);
  assert.equal(paginate([], sizes).count, 1);
});
test('linhas órfãs e viúvas e blocos muito maiores que uma página', () => {
  assert.equal(paginate([lines(usable - 25, 4)], sizes).cuts[0].line, 0);
  assert.equal(paginate([lines(usable - 75, 4)], sizes).cuts[0].line, 2);
  assert.equal(paginate([{ ...lines(usable - 75, 4), widows: false }], sizes).cuts[0].line, 3);
  assert.equal(paginate([{ ...lines(usable - 75, 4), whole: true }], sizes).cuts[0].line, 0);
  const { cuts } = paginate([{ ...lines(0, 385), whole: true }], sizes);
  assert.equal(cuts.length, 10);
  assert.ok(cuts.every((c) => c.space > 0));
  assert.throws(() => paginate([{ top: 0, bottom: usable * 2 }], sizes), /não cabe/);
});
test('mantém título com o próximo, trata quebra antes e repete cabeçalho da tabela', () => {
  const short = lines(usable - 50, 1);
  const next = lines(short.bottom, 2);
  assert.equal(paginate([{ ...short, keep: true }, next], sizes).cuts[0].index, 0);
  assert.equal(paginate([{ ...lines(100, 2), breakBefore: true }], sizes).count, 2);
  const table = paginate([{ top: usable - 15, bottom: usable + 5, header: 22 }], sizes);
  assert.equal(table.cuts[0].header, 22);
});
test('formatação institucional e modelos antigos preservam seus próprios padrões', () => {
  const node = { type: 'paragraph' };
  assert.deepEqual(indent(paragraphFormat(defaultLayout, node)), { left: 0, right: 0, first: 1.25 });
  const old = paragraphFormat({ ...defaultLayout, institutional: undefined, after: 8 }, node);
  assert.equal(old.family, 'Roboto');
  assert.equal(old.size, 11);
  assert.equal(old.indent, 'none');
  const item = paragraphFormat(
    { ...defaultLayout, styles: { item: { distance: 1.2 } } },
    { ...node, attrs: { styleName: 'item' } },
  );
  assert.deepEqual(indent(item), { left: 1.2, right: 0, first: -1.2 });
  const marker = numbering();
  assert.deepEqual(
    [
      marker('alpha'),
      marker('alpha'),
      marker('roman'),
      marker('decimal'),
      marker('outline'),
      marker('outline'),
      marker('decimal'),
    ],
    ['a)', 'b)', 'I', '1.', '1.1', '1.2', '2.'],
  );
});
test('a prévia com exemplos não resolve campos pendentes para a emissão', () => {
  const source = resolveFields(emptySettings, {} as CompanyProfile, []);
  const variable = token('notice.agency');
  const { missing } = inspect(variable, noPaper, source);
  assert.equal(previewContext(source, missing, false).values['notice.agency'], '[ÓRGÃO]');
  assert.match(previewContext(source, missing, true).values['notice.agency'], /Exemplo/);
  assert.deepEqual(inspect(variable, noPaper, source).missing, ['notice.agency']);
  assert.equal(source.values['notice.agency'], '');
});
test('repaginação incremental mantém as folhas anteriores e recalcula o bloco editado', () => {
  const rows = Array.from({ length: 90 }, (_, i) => lines(i * 32, 1, 32));
  const previous = paginate(rows, sizes);
  const shortened = rows.slice(0, 78);
  const partial = paginate(shortened, sizes, { until: 77, cuts: previous.cuts });
  assert.deepEqual(partial, paginate(shortened, sizes));
  assert.equal(partial.count, 3);
});
test('um timbrado central não bloqueia o texto e um rodapé alto limita as linhas', () => {
  const paper = {
    ...noPaper,
    pieces: [newPiece('image', { image: 'logo', y: 115, height: 50 }), newPiece('line', { zone: 'footer', y: 40 })],
  };
  const area = pageArea(defaultLayout, paper, true);
  assert.equal(area.top, 30);
  assert.equal(area.height, 7);
});
