import { SaxesParser, type SaxesTagPlain } from 'saxes';
import type { Archive } from './archiveReader';

/** Texto de Word (DOCX) e ODT, um parágrafo por linha. Só o conteúdo: imagens, cabeçalhos e comentários ficam fora. */

const MAX_XML_BYTES = 40 * 1024 * 1024;
const WORD_BODY = /^word\/document\d*\.xml$/;
const ODT_BODY = 'content.xml';

export function officeKind(names: readonly string[]): 'docx' | 'odt' | null {
  if (names.some((name) => WORD_BODY.test(name))) return 'docx';
  return names.includes(ODT_BODY) && names.includes('mimetype') ? 'odt' : null;
}

interface XmlNode { name: string; attributes: Record<string, string>; children: XmlNode[] }

function parseTree(xml: string): XmlNode {
  const root: XmlNode = { name: '', attributes: {}, children: [] };
  const path = [root];
  const parser = new SaxesParser();
  parser.on('opentag', (tag) => {
    const node: XmlNode = { name: tag.name, attributes: (tag as SaxesTagPlain).attributes, children: [] };
    path.at(-1)!.children.push(node);
    path.push(node);
  });
  parser.on('closetag', () => { path.pop(); });
  parser.write(xml).close();
  return root;
}

const childOf = (node: XmlNode | undefined, name: string) => node?.children.find((child) => child.name === name);
const childrenOf = (node: XmlNode | undefined, name: string) => node?.children.filter((child) => child.name === name) ?? [];
const valueOf = (node: XmlNode | undefined, name: string) => childOf(node, name)?.attributes['w:val'];

function romanNumeral(value: number): string {
  const symbols: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'],
    [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let rest = value;
  let text = '';
  for (const [amount, symbol] of symbols) {
    while (rest >= amount) {
      text += symbol;
      rest -= amount;
    }
  }
  return text;
}

function formatCounter(value: number, format: string): string {
  switch (format) {
    case 'lowerLetter': return String.fromCharCode(97 + (value - 1) % 26).repeat(Math.ceil(value / 26));
    case 'upperLetter': return formatCounter(value, 'lowerLetter').toUpperCase();
    case 'lowerRoman': return romanNumeral(value);
    case 'upperRoman': return romanNumeral(value).toUpperCase();
    case 'decimalZero': return String(value).padStart(2, '0');
    default: return String(value);
  }
}

interface ListLevel { start: number; format: string; text: string; style?: string }
interface ParagraphNumbering { style?: string; list?: string; level?: number }

/**
 * A numeração automática do Word não vem no texto do parágrafo: sem refazê-la, o edital ficaria sem o número dos itens.
 * Devolve a função que dá o número do próximo parágrafo, na ordem do documento.
 */
function wordNumbering(numberingXml: string | null, stylesXml: string | null) {
  const numbering = numberingXml ? childOf(parseTree(numberingXml), 'w:numbering') : undefined;
  const definitions = new Map(childrenOf(numbering, 'w:abstractNum').map((node) => [node.attributes['w:abstractNumId'],
    new Map(childrenOf(node, 'w:lvl').map((level): [number, ListLevel] => [Number(level.attributes['w:ilvl']), {
      start: Number(valueOf(level, 'w:start') ?? 1), format: valueOf(level, 'w:numFmt') ?? 'decimal',
      text: valueOf(level, 'w:lvlText') ?? '', style: valueOf(level, 'w:pStyle'),
    }]))]));
  const lists = new Map(childrenOf(numbering, 'w:num').map((node) => [node.attributes['w:numId'], {
    definition: valueOf(node, 'w:abstractNumId'),
    restarts: new Map(childrenOf(node, 'w:lvlOverride').flatMap((level): [number, number][] => {
      const start = valueOf(level, 'w:startOverride');
      return start === undefined ? [] : [[Number(level.attributes['w:ilvl']), Number(start)]];
    })),
  }]));
  const styles = new Map(childrenOf(stylesXml ? childOf(parseTree(stylesXml), 'w:styles') : undefined, 'w:style').map((node) => {
    const own = childOf(childOf(node, 'w:pPr'), 'w:numPr');
    const level = valueOf(own, 'w:ilvl');
    return [node.attributes['w:styleId'], {
      parent: valueOf(node, 'w:basedOn'), list: valueOf(own, 'w:numId'), level: level === undefined ? undefined : Number(level),
    }];
  }));
  const counters = new Map<string, number[]>();
  const restarted = new Set<string>();

  function fromStyle(style: string | undefined): { list?: string; level?: number } {
    let list: string | undefined;
    let level: number | undefined;
    for (let id = style, depth = 0; id && depth < 12 && (list === undefined || level === undefined); depth += 1) {
      const entry = styles.get(id);
      list ??= entry?.list;
      level ??= entry?.level;
      id = entry?.parent;
    }
    return { list, level };
  }

  return (paragraph: ParagraphNumbering): string => {
    const inherited = fromStyle(paragraph.style);
    const list = paragraph.list ?? inherited.list;
    const { definition, restarts } = (list && lists.get(list)) || {};
    const levels = definition === undefined ? undefined : definitions.get(definition);
    if (!list || definition === undefined || !levels) return '';
    const styled = [...levels].find(([, entry]) => entry.style !== undefined && entry.style === paragraph.style)?.[0];
    const level = paragraph.level ?? styled ?? inherited.level ?? 0;
    const current = levels.get(level);
    if (!current) return '';
    const count = counters.get(definition) ?? [];
    const restart = restarted.has(list + ':' + level) ? undefined : restarts?.get(level);
    restarted.add(list + ':' + level);
    for (let above = 0; above < level; above += 1) count[above] ??= levels.get(above)?.start ?? 1;
    count[level] = restart ?? (count[level] === undefined ? current.start : count[level] + 1);
    count.length = level + 1;
    counters.set(definition, count);
    if (current.format === 'bullet' || current.format === 'none') return '';
    const label = current.text.replace(/%(\d)/g, (_match, digit: string) => {
      const index = Number(digit) - 1;
      return formatCounter(count[index] ?? 1, levels.get(index)?.format ?? 'decimal');
    });
    return label && label + ' ';
  };
}

function wordText(xml: string, numberOf: (paragraph: ParagraphNumbering) => string): string {
  const output: string[] = [];
  const properties: ParagraphNumbering[] = [];
  // Texto repetido ou apagado: a cópia de compatibilidade das caixas, o trecho movido e a formatação anterior.
  let skipping = 0;
  let reading = false;
  const skipped = new Set(['mc:Fallback', 'w:moveFrom', 'w:pPrChange']);
  const parser = new SaxesParser();
  parser.on('opentag', ({ name, attributes }) => {
    if (skipping || skipped.has(name)) {
      skipping += 1;
      return;
    }
    const value = (attributes as Record<string, string>)['w:val'];
    const paragraph = properties.at(-1);
    if (name === 'w:t') reading = true;
    else if (name === 'w:tab' && !paragraph) output.push('\t');
    else if (name === 'w:br' || name === 'w:cr') output.push('\n');
    else if (name === 'w:noBreakHyphen') output.push('-');
    else if (name === 'w:pPr') properties.push({});
    else if (paragraph && name === 'w:pStyle') paragraph.style = value;
    else if (paragraph && name === 'w:numId') paragraph.list = value;
    else if (paragraph && name === 'w:ilvl') paragraph.level = Number(value);
  });
  parser.on('text', (value) => { if (reading && !skipping) output.push(value); });
  parser.on('closetag', ({ name }) => {
    if (skipping) {
      skipping -= 1;
      return;
    }
    if (name === 'w:t') reading = false;
    else if (name === 'w:pPr') output.push(numberOf(properties.pop() ?? {}));
    else if (name === 'w:p') output.push('\n');
  });
  parser.write(xml).close();
  return output.join('');
}

function openDocumentText(xml: string): string {
  const output: string[] = [];
  const skipped = new Set(['text:tracked-changes', 'office:annotation']);
  let skipping = 0;
  let paragraphs = 0;
  const parser = new SaxesParser();
  parser.on('opentag', ({ name, attributes }) => {
    if (skipping || skipped.has(name)) {
      skipping += 1;
      return;
    }
    if (name === 'text:p' || name === 'text:h') paragraphs += 1;
    else if (name === 'text:tab') output.push('\t');
    else if (name === 'text:line-break') output.push('\n');
    else if (name === 'text:s') output.push(' '.repeat(Math.min(Number((attributes as Record<string, string>)['text:c'] ?? 1) || 1, 50)));
  });
  parser.on('text', (value) => { if (paragraphs && !skipping) output.push(value); });
  parser.on('closetag', ({ name }) => {
    if (skipping) {
      skipping -= 1;
      return;
    }
    if (name === 'text:p' || name === 'text:h') {
      paragraphs -= 1;
      output.push('\n');
    }
  });
  parser.write(xml).close();
  return output.join('');
}

/** O texto do Word ou do ODT; nulo quando o conteúdo principal não pode ser lido. */
export async function readOfficeText(archive: Archive, kind: 'docx' | 'odt'): Promise<string | null> {
  const read = async (name: string | undefined) => {
    const bytes = name === undefined ? null : await archive.read(name, MAX_XML_BYTES);
    return bytes && bytes.toString('utf8');
  };
  const body = await read(kind === 'odt' ? ODT_BODY : archive.names.find((name) => WORD_BODY.test(name)));
  if (!body) return null;
  if (kind === 'odt') return openDocumentText(body).trim();
  return wordText(body, wordNumbering(await read('word/numbering.xml'), await read('word/styles.xml'))).trim();
}
