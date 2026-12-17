import { z } from 'zod';
import { RequestInputError } from '../utils/requestInput';

export const SETTINGS_ID = '00000000-0000-4000-8000-000000000001';
export const studioId = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const key = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/)
  .refine((k) => !['constructor', 'prototype'].includes(k));
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
const image = z.string().regex(/^(logo|[a-f0-9]{64})$/);
const margin = z.number().min(8).max(75);
const positive = z.number().int().positive().safe();
const values = z.record(key, z.string().max(4000));
const font = z.enum(['Roboto', 'Noto Serif', 'IBM Plex Mono']);
const marker = z.enum(['alpha', 'decimal', 'roman', 'bullet', 'outline']);
const styleName = z.enum(['normal', 'title', 'recipient', 'subject', 'item', 'date']);
const paragraph = z
  .object({
    family: font,
    size: z.number().int().min(6).max(72),
    leading: z.number().min(1).max(3),
    before: z.number().min(0).max(120),
    after: z.number().min(0).max(120),
    indentLeft: z.number().min(0).max(15),
    indentRight: z.number().min(0).max(15),
    indent: z.enum(['none', 'first', 'hanging']),
    distance: z.number().min(0).max(10),
    alignment: z.enum(['left', 'center', 'right', 'justify']),
    heavy: z.boolean(),
    slanted: z.boolean(),
    caps: z.boolean(),
    marker: marker.nullable(),
    markerBold: z.boolean(),
    keepNext: z.boolean(),
    keepLines: z.boolean(),
    widows: z.boolean(),
    breakBefore: z.boolean(),
  })
  .partial()
  .strict();
const layout = z.object({
  safety: z.number().min(0).max(30).optional(),
  institutional: z.boolean().optional(),
  styles: z.record(styleName, paragraph).optional(),
  signatureSpace: z.number().min(0).max(12).optional(),
  showSigner: z.boolean().optional(),
  repeatHeader: z.boolean().optional(),
  top: margin,
  bottom: margin,
  left: margin,
  right: margin,
  spacing: z.number().min(1).max(2.5),
  after: z.number().min(0).max(40),
});
const piece = z
  .object({
    id: studioId,
    type: z.enum(['text', 'image', 'line']),
    text: z.string().max(800),
    image: image.optional(),
    x: z.number().min(0).max(209),
    y: z.number().min(0).max(296),
    width: z.number().min(1).max(210),
    height: z.number().min(0.2).max(297),
    fontSize: z.number().min(6).max(72),
    color,
    bold: z.boolean(),
    align: z.enum(['left', 'center', 'right']),
    opacity: z.number().min(0.03).max(1),
    zone: z.enum(['auto', 'header', 'footer', 'background']).optional(),
    pages: z.enum(['all', 'first', 'following']),
  })
  .refine((p) => p.x + p.width <= 210.01 && p.y + p.height <= 297.01 && (p.type !== 'image' || !!p.image));
const paper = z.object({ pieces: z.array(piece).max(40), watermark: z.string().max(65), numbers: z.boolean() });

const nodes = new Set([
  'doc',
  'text',
  'paragraph',
  'heading',
  'hardBreak',
  'horizontalRule',
  'orderedList',
  'bulletList',
  'listItem',
  'blockquote',
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  'documentToken',
  'signatureBlock',
  'pageBreak',
  'image',
]);
const marks = new Set(['bold', 'italic', 'strike', 'underline', 'textStyle']);
const attrs = z
  .object({
    styleName: styleName.nullable(),
    format: paragraph.nullable(),
    token: key,
    label: z.string().max(120),
    src: image,
    alt: z.string().max(120).nullable(),
    title: z.string().max(120).nullable(),
    width: z.number().min(1).max(1200).nullable(),
    height: z.number().min(1).max(1800).nullable(),
    textAlign: z.enum(['left', 'right', 'justify', 'center']).nullable(),
    level: z.number().int().min(1).max(3),
    color: z
      .string()
      .regex(/^(#[a-f0-9]{6}|rgb\(\d{1,3}, ?\d{1,3}, ?\d{1,3}\))$/i)
      .nullable(),
    fontFamily: font.nullable(),
    fontSize: z
      .string()
      .regex(/^([6-9]|[1-6]\d|7[0-2])pt$/)
      .nullable(),
    start: positive,
    type: z.string().max(8).nullable(),
    colspan: z.number().int().min(1).max(30),
    rowspan: z.number().int().min(1).max(200),
    colwidth: z.array(positive).max(30).nullable(),
    align: z.enum(['left', 'center', 'right', 'justify']).nullable(),
  })
  .partial()
  .strict();

export interface EditorNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: EditorNode[];
}
const nodeShape = z
  .object({
    type: z.string(),
    text: z.string().max(100000).optional(),
    attrs: attrs.optional(),
    marks: z
      .array(z.object({ type: z.string().refine((v) => marks.has(v)), attrs: attrs.optional() }).strict())
      .max(8)
      .optional(),
    content: z.array(z.unknown()).max(6000).optional(),
  })
  .strict();

export function validBody(value: unknown): value is EditorNode {
  let count = 0;
  let images = 0;
  function visit(item: unknown, depth: number): boolean {
    if (depth > 20 || ++count > 10000) return false;
    const parsed = nodeShape.safeParse(item);
    if (!parsed.success) return false;
    const { type, attrs, content, text } = parsed.data;
    if (!nodes.has(type) || (depth === 0) !== (type === 'doc')) return false;
    if (
      content &&
      ['image', 'documentToken', 'pageBreak', 'signatureBlock', 'hardBreak', 'horizontalRule'].includes(type)
    )
      return false;
    if (type === 'text') return !!text && !content;
    if (type === 'image') return !!attrs?.src && ++images <= 24;
    if (type === 'documentToken') return !!attrs?.token && !!attrs.label;
    return !content || content.every((child) => visit(child, depth + 1));
  }
  return visit(value, 0);
}

const fields = z.object({
  key,
  label: z.string().trim().min(1).max(80),
  required: z.boolean(),
  value: z.string().max(4000),
});
const writing = {
  anonymous: z.boolean().optional(),
  officialModel: z.string().max(180).optional(),
  customType: z.string().trim().min(1).max(100).optional(),
  documentType: z.string().min(1).max(30).optional(),
  templateId: studioId.optional(),
  templateRevision: positive.optional(),
  requirementId: studioId.optional(),
  proposalRevision: positive.optional(),
  body: z.custom<EditorNode>(validBody),
  layout,
  letterheadId: z.union([studioId, z.literal('company'), z.literal('none')]),
  values,
  representativeId: positive.nullable(),
  partnerId: positive.nullable(),
  customerId: studioId.optional(),
  customerRevision: positive.optional(),
  contactId: studioId.optional(),
  department: z.string().trim().max(200).optional(),
  noticeId: positive.nullable(),
  proposalId: studioId.nullable(),
};
export const studioPayload = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('letterhead'), paper }).strict(),
  z
    .object({
      kind: z.literal('settings'),
      fields: z.array(fields).max(150),
      defaultId: z.union([studioId, z.literal('company')]),
    })
    .strict(),
  z.object({ kind: z.literal('template'), ...writing }).strict(),
  z.object({ kind: z.literal('document'), ...writing }).strict(),
]);
export type StudioPayload = z.infer<typeof studioPayload>;
export type StudioPaper = z.infer<typeof paper>;
export type StudioWriting = Extract<StudioPayload, { kind: 'document' | 'template' }>;
export type StudioSettings = Extract<StudioPayload, { kind: 'settings' }>;

const request = z
  .object({
    revision: z.number().int().min(0).max(2147483646),
    title: z.string().trim().min(1).max(150),
    payload: studioPayload,
    pdf: z.string().max(14000000).optional(),
  })
  .strict();

export function readStudioInput(id: string, body: unknown) {
  const parsed = request.safeParse(body);
  if (!parsed.success) throw new RequestInputError('Confira os campos, as imagens e os limites do documento.');
  const { payload, pdf } = parsed.data;
  if ((payload.kind === 'settings') !== (id === SETTINGS_ID) || (pdf !== undefined && payload.kind !== 'document')) {
    throw new RequestInputError('Tipo de documento inválido.');
  }
  if (payload.kind === 'settings' && new Set(payload.fields.map((field) => field.key)).size !== payload.fields.length) {
    throw new RequestInputError('Cada variável precisa ter uma chave própria.');
  }
  const json = JSON.stringify(payload);
  if (Buffer.byteLength(json) > 750000 || /data:[^"\s]{0,100};base64,/i.test(json)) {
    throw new RequestInputError('Conteúdo muito grande ou imagem incorporada inválida.');
  }
  if (pdf !== undefined && !pdf.startsWith('data:application/pdf;base64,JVBERi0')) {
    throw new RequestInputError('Envie um PDF válido de até 10 MB.');
  }
  return parsed.data;
}
