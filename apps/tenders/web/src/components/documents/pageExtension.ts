import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection, NodeSelection, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ModelNode } from '@tiptap/pm/model';
import { numbering, paragraphCSS, paragraphFormat, type Layout } from './format';

type PageState = { layout?: Layout; styles: DecorationSet; gaps: DecorationSet };
export const pageKey = new PluginKey<PageState>('writing-pages');

function styleDocument(doc: ModelNode, layout: Layout) {
  const decorations: Decoration[] = [];
  const nextMarker = numbering();
  doc.descendants((node, pos, parent, index) => {
    if (!node.isTextblock) return;
    const nested = parent?.type.name !== 'doc';
    const format = paragraphFormat(layout, { type: node.type.name, attrs: node.attrs }, nested);
    const marker = nextMarker(format.marker);
    decorations.push(
      Decoration.node(pos, pos + node.nodeSize, {
        style: paragraphCSS(format),
        'data-keep': format.keepNext || node.firstChild?.attrs.token === 'date.place' ? 'yes' : 'no',
        'data-whole': format.keepLines || parent?.type.name === 'listItem' ? 'yes' : 'no',
        'data-widows': format.widows ? 'yes' : 'no',
        'data-break': format.breakBefore ? 'yes' : 'no',
      }),
    );
    if (node.attrs.styleName === 'subject') {
      const prefix = node.firstChild?.text?.match(/^\s*objeto\s*:?/i)?.[0];
      if (prefix) decorations.push(Decoration.inline(pos + 1, pos + 1 + prefix.length, { class: 'ds-subject' }));
    }
    if (marker || (parent?.type.name === 'listItem' && !index)) {
      let label = marker;
      if (!marker) {
        const resolved = doc.resolve(pos);
        const list = resolved.node(-1);
        label = list.type.name === 'orderedList' ? String(resolved.index(-1) + (list.attrs.start ?? 1)) + '.' : '•';
      }
      const width = marker && format.indent === 'hanging' ? format.distance + 'cm' : '22px';
      decorations.push(
        Decoration.widget(
          pos + 1,
          () => {
            const span = document.createElement('span');
            span.className = 'ds-marker';
            span.style.width = width;
            span.style.fontWeight = format.markerBold ? '700' : '400';
            span.textContent = label;
            return span;
          },
          { side: -1, key: label + width + format.markerBold, marks: [] },
        ),
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decorations);
}
function removeBreak(editor: Editor, backward: boolean) {
  const { state, view } = editor;
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset !== (backward ? 0 : $from.parent.content.size))
    return false;
  const pos = backward ? $from.before() - 1 : $from.after();
  if (pos < 0 || state.doc.nodeAt(pos)?.type.name !== 'pageBreak') return false;
  const tr = state.tr.delete(pos, pos + 1);
  const boundary = tr.doc.resolve(pos);
  if (boundary.nodeBefore?.isTextblock && boundary.nodeAfter?.isTextblock) tr.join(pos);
  view.dispatch(tr.scrollIntoView());
  return true;
}
export function insertBreak(editor: Editor) {
  return editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      if (editor.isActive('table')) return false;
      const selectedBlock = tr.selection instanceof NodeSelection && tr.selection.node.isBlock;
      const { $from } = selectedBlock ? tr.selection : tr.deleteSelection().selection;
      const pageBreak = state.schema.nodes.pageBreak.create();
      let pos = selectedBlock ? tr.selection.to : $from.pos;
      if ($from.parent.isTextblock) {
        tr.split(pos);
        pos++;
      }
      tr.insert(pos, pageBreak);
      if (!tr.doc.nodeAt(pos + 1)?.isTextblock) tr.insert(pos + 1, state.schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView();
      return true;
    })
    .run();
}

export const PageExtension = Extension.create({
  name: 'writingPages',
  priority: 1100,
  addGlobalAttributes() {
    return [
      {
        types: ['heading', 'paragraph'],
        attributes: {
          styleName: { default: null, rendered: false },
          format: { default: null, rendered: false },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => insertBreak(this.editor),
      Backspace: () => removeBreak(this.editor, true),
      Delete: () => removeBreak(this.editor, false),
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin<PageState>({
        key: pageKey,
        state: {
          init: () => ({ styles: DecorationSet.empty, gaps: DecorationSet.empty }),
          apply(tr, prev) {
            const meta = tr.getMeta(pageKey) as Partial<PageState> | undefined;
            if (!tr.docChanged && !meta) return prev;
            const layout = meta?.layout ?? prev.layout;
            return {
              layout,
              styles: layout && (tr.docChanged || meta?.layout) ? styleDocument(tr.doc, layout) : prev.styles,
              gaps: meta?.gaps ?? prev.gaps.map(tr.mapping, tr.doc),
            };
          },
        },
        props: {
          decorations(state: EditorState) {
            const pages = pageKey.getState(state)!;
            return pages.styles.add(state.doc, pages.gaps.find());
          },
        },
      }),
    ];
  },
});
export function updatePages(editor: Editor, data: Partial<PageState>) {
  editor.view.dispatch(editor.state.tr.setMeta(pageKey, data).setMeta('addToHistory', false));
}
