import type { EditorNode } from './studio';

// Ajusta a saudação municipal na cópia usada pelo editor, sem modificar a árvore de origem.
export function recipientBody(node: EditorNode): EditorNode {
  if (!node.content) return node;
  const children = node.content.map(recipientBody);
  if (node.type === 'paragraph') {
    const index = children.findIndex(
      (child) => child.type === 'documentToken' && child.attrs?.token === 'notice.agency',
    );
    const prefix = children[index - 1];
    if (index > 0 && prefix?.type === 'text' && /^À PREFEITURA MUNICIPAL DE\s*$/i.test(prefix.text ?? '')) {
      const token = children[index];
      children.splice(index - 1, 2, {
        ...token,
        attrs: { ...token.attrs, token: 'customer.recipient', label: 'Destinatário com tratamento' },
      });
    }
  }
  return { ...node, content: children };
}
