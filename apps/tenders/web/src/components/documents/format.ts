import type { EditorNode, Piece, StudioPaper, StudioWriting } from './studio';
import { showRepresentative, type Resolved } from './variables';

export type Layout = StudioWriting['layout'];
export type StyleName = keyof NonNullable<Layout['styles']>;
export type Format = Required<NonNullable<NonNullable<Layout['styles']>[StyleName]>>;
export const names: Record<StyleName, string> = {
  normal: 'Texto normal',
  title: 'Título principal',
  recipient: 'Destinatário',
  subject: 'Objeto',
  item: 'Alíneas e itens',
  date: 'Local e data',
};
export const fonts = ['Noto Serif', 'Roboto', 'IBM Plex Mono'] as const;
export const px = 96 / 25.4;
export const gap = 24;
export const stride = 297 * px + gap;

export function visible(piece: Piece, first: boolean) {
  return first ? piece.pages !== 'following' : piece.pages !== 'first';
}

// Nos timbrados antigos só existem coordenadas. Ilustrações centrais ou de página inteira não reservam espaço.
export function zone(piece: Piece) {
  if (piece.zone && piece.zone !== 'auto') return piece.zone;
  if (piece.y + piece.height <= 99) return 'header';
  if (piece.y >= 198) return 'footer';
  return 'background';
}
export function pageArea(layout: Layout, paper: StudioPaper, first: boolean, heights?: Map<string, number>) {
  const distance = layout.safety ?? 3;
  let top = layout.top;
  let end = 297 - layout.bottom;
  for (const piece of paper.pieces) {
    if (!visible(piece, first) || piece.x >= 210 - layout.right || piece.x + piece.width <= layout.left) continue;
    if (zone(piece) === 'header')
      top = Math.max(top, piece.y + Math.max(piece.height, heights?.get(piece.id) ?? 0) + distance);
    if (zone(piece) === 'footer') end = Math.min(end, piece.y - distance);
  }
  if (paper.numbers) end = Math.min(end, 289 - distance);
  return { top, end, height: end - top, width: 210 - layout.left - layout.right };
}

const presets: Partial<Record<StyleName, Partial<Format>>> = {
  title: { alignment: 'center', heavy: true, caps: true, before: 12, after: 12, keepNext: true, keepLines: true },
  recipient: { alignment: 'left' },
  item: { indent: 'hanging', distance: 0.85, marker: 'alpha', markerBold: true, keepLines: true },
  date: { size: 10, alignment: 'right', slanted: true, keepNext: true, keepLines: true },
};
export function paragraphFormat(layout: Layout, node: Pick<EditorNode, 'type' | 'attrs'>, nested = false): Format {
  const attrs = node.attrs ?? {};
  const name = attrs.styleName as StyleName | undefined;
  const modern = name || layout.institutional;
  const heading = node.type === 'heading' && !name;
  const base: Format = {
    family: modern ? 'Noto Serif' : 'Roboto',
    size: heading ? [18, 15, 13][Number(attrs.level ?? 1) - 1] : modern ? 12 : 11,
    alignment: modern && !heading && !nested ? 'justify' : 'left',
    leading: layout.spacing,
    before: heading ? 6 : 0,
    after: nested ? 0 : layout.after,
    indent: modern && !heading && !nested && (!name || name === 'normal') ? 'first' : 'none',
    indentLeft: 0,
    indentRight: 0,
    distance: 1.25,
    heavy: heading,
    slanted: false,
    caps: false,
    marker: null,
    markerBold: false,
    keepNext: heading,
    keepLines: heading,
    widows: true,
    breakBefore: false,
  };
  const style = name ?? (modern && !heading && !nested ? 'normal' : undefined);
  const result = {
    ...base,
    ...(style && presets[style]),
    ...(style && layout.styles?.[style]),
    ...(attrs.format as Partial<Format>),
  };
  if (attrs.textAlign) result.alignment = attrs.textAlign as Format['alignment'];
  return result;
}
export function indent(f: Format) {
  const hanging = f.indent === 'hanging' ? f.distance : 0;
  return { left: f.indentLeft + hanging, right: f.indentRight, first: f.indent === 'first' ? f.distance : -hanging };
}
export function paragraphCSS(f: Format) {
  const { left, right, first } = indent(f);
  return [
    'font-family:' + f.family,
    'font-size:' + f.size + 'pt',
    'text-align:' + f.alignment,
    'line-height:' + f.leading,
    'padding:' + f.before + 'pt ' + right + 'cm ' + f.after + 'pt ' + left + 'cm',
    'text-indent:' + first + 'cm',
    'text-transform:' + (f.caps ? 'uppercase' : 'none'),
    f.heavy ? 'font-weight:700' : '',
    f.slanted ? 'font-style:italic' : '',
  ].join(';');
}
function roman(value: number) {
  let text = '';
  for (const [unit, letter] of [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ] as const)
    while (value >= unit) {
      text += letter;
      value -= unit;
    }
  return text;
}
export function numbering() {
  let previous: Format['marker'] = null,
    index = 0,
    parent = 1;
  return (marker: Format['marker']) => {
    if (marker !== previous) {
      if (previous === 'decimal' && marker === 'outline') parent = index;
      index = marker === 'decimal' && previous === 'outline' ? parent : 0;
      if (!marker) parent = 1;
      previous = marker;
    }
    if (!marker) return '';
    index++;
    if (marker === 'bullet') return '•';
    if (marker === 'outline') return parent + '.' + index;
    if (marker === 'decimal') return index + '.';
    if (marker === 'roman') return roman(index);
    let label = '';
    for (let n = index; n; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(97 + ((n - 1) % 26)) + label;
    return label + ')';
  };
}
export function signature(layout: Layout, context: Resolved) {
  const values = context.values;
  const lines = layout.institutional
    ? [values['company.name'], values['company.cnpj'] && 'CNPJ nº ' + values['company.cnpj']]
    : [];
  if (showRepresentative(layout, context)) lines.push(values['signer.name'], values['signer.role']);
  return lines.filter(Boolean);
}
