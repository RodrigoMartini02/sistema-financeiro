import { mergeAttributes, Node, type JSONContent } from '@tiptap/core';
import { PageExtension } from './pageExtension';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import DOMPurify from 'dompurify';
import { addImage, readImage, type EditorNode } from './studio';

// Adaptado do DocumentToken do Portal. Os nomes persistidos são independentes do texto da interface.
const DocumentToken = Node.create({
  name: 'documentToken',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ token: { default: '' }, label: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-document-token]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes, {
      'data-document-token': HTMLAttributes.token,
      class: 'document-token',
    }),
    String(HTMLAttributes.label || HTMLAttributes.token),
  ],
});
function fixedBlock(name: string, label: string) {
  return Node.create({
    name,
    group: 'block',
    atom: true,
    selectable: true,
    parseHTML: () => [{ tag: 'div[data-block="' + name + '"]' }],
    renderHTML: () => ['div', { 'data-block': name, class: name }, label],
  });
}
const PrivateImage = Image.extend({
  parseHTML: () => [
    { tag: 'img[src]', getAttrs: (element) => (/^[a-f0-9]{64}$/.test(element.getAttribute('src') ?? '') ? {} : false) },
  ],
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('img');
      dom.dataset.hash = node.attrs.src;
      dom.width = Number(node.attrs.width || 300);
      dom.alt = 'Carregando imagem…';
      if (/^(logo|[a-f0-9]{64})$/.test(node.attrs.src)) {
        void readImage(node.attrs.src)
          .then((src) => {
            dom.src = src;
            dom.alt = 'Imagem do documento';
          })
          .catch(() => {
            dom.alt = 'Imagem indisponível';
          });
      }
      return { dom };
    };
  },
});
export const extensions = [
  PageExtension,
  StarterKit.configure({
    trailingNode: false,
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    link: false,
  }),
  TextStyle,
  Color,
  FontFamily,
  FontSize,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false, allowTableNodeSelection: true } }),
  PrivateImage,
  DocumentToken,
  fixedBlock('signatureBlock', 'Assinatura do representante'),
  fixedBlock('pageBreak', ''),
];
export function cleanHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'h1',
      'h2',
      'h3',
      'b',
      'strong',
      'i',
      'em',
      'u',
      's',
      'strike',
      'ul',
      'ol',
      'li',
      'br',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'blockquote',
      'hr',
      'img',
      'span',
      'div',
    ],
    ALLOWED_ATTR: ['colspan', 'rowspan', 'src', 'label', 'token', 'data-document-token', 'data-block'],
    ALLOW_DATA_ATTR: false,
  });
}
export function editorBody(json: JSONContent): EditorNode {
  // Os valores padrão do esquema não devem consumir o limite dos modelos antigos.
  function compact(node: JSONContent) {
    if (node.attrs && (node.type === 'paragraph' || node.type === 'heading')) {
      const attrs = { ...node.attrs };
      if (attrs.styleName == null) delete attrs.styleName;
      if (attrs.format == null) delete attrs.format;
      node.attrs = attrs;
    }
    node.content?.forEach(compact);
  }
  compact(json);
  return json as EditorNode;
}
export async function readWord(file: File) {
  if (!/\.docx$/i.test(file.name) || file.size > 8000000) throw Error('Escolha um arquivo .docx de até 8 MB.');
  const { default: mammoth } = await import('mammoth');
  let images = 0;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    {
      externalFileAccess: false,
      includeEmbeddedStyleMap: false,
      convertImage: mammoth.images.imgElement(async (image) => {
        if (++images > 24) throw Error('Limite de imagens excedido.');
        const src = await addImage(new File([await image.readAsArrayBuffer()], 'imagem', { type: image.contentType }));
        return { src };
      }),
    },
  );
  return { html: cleanHtml(result.value), warnings: result.messages.length };
}
