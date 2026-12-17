import { useRef, useState } from 'react';
import { type Editor, useEditorState } from '@tiptap/react';
import {
  Pilcrow,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  FileInput,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Minus,
  Redo2,
  Signature,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  BetweenHorizontalStart,
  type LucideIcon,
} from 'lucide-react';
import { addImage, message } from './studio';
import { insertBreak } from './pageExtension';
import { applyStyle } from './ParagraphPanel';
import { names, paragraphFormat, type Layout, type StyleName } from './format';
import { readWord } from './extensions';

export function Toolbar({
  editor,
  notify,
  layout,
  marks,
  toggleMarks,
  update,
}: {
  layout: Layout;
  marks: boolean;
  toggleMarks: () => void;
  update: (l: Layout) => void;
  editor: Editor;
  notify: (text: string) => void;
}) {
  const word = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: e.getAttributes('textStyle'),
      table: e.isActive('table'),
      image: e.isActive('image'),
      index: e.state.selection.from,
      end: e.state.selection.to,
      active: ['bold', 'italic', 'underline', 'strike', 'bulletList', 'orderedList'].filter((key) => e.isActive(key)),
      level: e.getAttributes('heading').level,
      attrs: e.state.selection.$from.parent.attrs,
    }),
  });
  const base = paragraphFormat(layout, { type: state.level ? 'heading' : 'paragraph', attrs: state.attrs });
  const chain = () => editor.chain().focus();
  const button = (label: string, Icon: LucideIcon, run: () => unknown, active?: string, caption?: string) => (
    <button
      type="button"
      key={label}
      title={label}
      aria-label={label}
      aria-pressed={active ? state.active.includes(active) : undefined}
      disabled={busy}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      <Icon size={18} aria-hidden="true" />
      {caption}
    </button>
  );
  async function importFile(file: File | undefined, isWord: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      if (isWord) {
        const result = await readWord(file);
        chain()
          .insertContent(result.html, { parseOptions: { preserveWhitespace: true } })
          .run();
        notify(
          result.warnings
            ? 'Word importado com avisos. Confira imagens, tabelas e estilos.'
            : 'Word inserido. Revise a formatação antes de emitir.',
        );
      } else {
        const src = await addImage(file);
        chain().setImage({ src, width: 240 }).run();
      }
    } catch (e) {
      notify(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ds-tools" role="toolbar" aria-label="Formatação do documento">
      {button('Desfazer', Undo2, () => chain().undo().run())}
      {button('Refazer', Redo2, () => chain().redo().run())}
      <i />
      <select
        aria-label="Estilo"
        value={state.attrs.styleName ?? state.level ?? 0}
        onChange={(e) => {
          if (e.target.value in names) return applyStyle(editor, e.target.value as StyleName);
          const level = Number(e.target.value);
          if (level)
            chain()
              .updateAttributes('paragraph', { styleName: null, format: null })
              .setHeading({ level: level as 1 | 2 | 3 })
              .run();
          else
            chain()
              .setParagraph()
              .updateAttributes('paragraph', { styleName: null, format: null, textAlign: null })
              .run();
        }}
      >
        <option value={0}>Corpo</option>
        {Object.entries(names).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
        {[1, 2, 3].map((i) => (
          <option key={i} value={i}>
            Título {i}
          </option>
        ))}
      </select>
      <select
        aria-label="Fonte"
        value={state.marks.fontFamily ?? base.family}
        onChange={(e) => chain().setFontFamily(e.target.value).run()}
      >
        {['Roboto', 'Noto Serif', 'IBM Plex Mono'].map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
      <select
        aria-label="Tamanho da fonte"
        value={state.marks.fontSize ?? base.size + 'pt'}
        onChange={(e) => chain().setFontSize(e.target.value).run()}
      >
        {[8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 60, 72].map((n) => (
          <option key={n} value={n + 'pt'}>
            {n}
          </option>
        ))}
      </select>
      {button('Negrito', Bold, () => chain().toggleBold().run(), 'bold')}
      {button('Itálico', Italic, () => chain().toggleItalic().run(), 'italic')}
      {button('Sublinhado', Underline, () => chain().toggleUnderline().run(), 'underline')}
      {button('Riscado', Strikethrough, () => chain().toggleStrike().run(), 'strike')}
      <input
        type="color"
        aria-label="Cor do texto"
        title="Cor do texto"
        value={state.marks.color?.startsWith('#') ? state.marks.color : '#182a36'}
        onChange={(e) => chain().setColor(e.target.value).run()}
      />
      <i />
      {button('Alinhar à esquerda', AlignLeft, () => chain().setTextAlign('left').run())}
      {button('Centralizar', AlignCenter, () => chain().setTextAlign('center').run())}
      {button('Alinhar à direita', AlignRight, () => chain().setTextAlign('right').run())}
      {button('Justificar', AlignJustify, () => chain().setTextAlign('justify').run())}
      {button('Lista', List, () => chain().toggleBulletList().run(), 'bulletList')}
      {button('Lista numerada', ListOrdered, () => chain().toggleOrderedList().run(), 'orderedList')}
      <i />
      {button('Linha horizontal', Minus, () => chain().setHorizontalRule().run())}
      {button('Quebra de página', BetweenHorizontalStart, () =>
        state.table ? notify('Insira a quebra fora da tabela.') : insertBreak(editor),
      )}
      <button
        type="button"
        title="Marcas de formatação"
        aria-label="Marcas de formatação"
        aria-pressed={marks}
        onClick={toggleMarks}
      >
        <Pilcrow size={16} />
      </button>
      {button('Inserir tabela', Table2, () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}
      {button('Inserir imagem', ImagePlus, () => photo.current?.click())}
      {button(
        'Inserir assinatura',
        Signature,
        () => chain().insertContent({ type: 'signatureBlock' }).run(),
        undefined,
        'Assinatura',
      )}
      {button('Importar Word', FileInput, () => word.current?.click(), undefined, busy ? 'Lendo…' : 'Word')}
      <input
        hidden
        type="file"
        ref={photo}
        accept="image/png,image/jpeg"
        onChange={(e) => {
          void importFile(e.target.files?.[0], false);
          e.target.value = '';
        }}
      />
      <input
        hidden
        type="file"
        ref={word}
        accept=".docx"
        onChange={(e) => {
          void importFile(e.target.files?.[0], true);
          e.target.value = '';
        }}
      />
      {state.table && (
        <div className="ds-more">
          <strong>Tabela</strong>
          <label className="ds-check">
            <input
              type="checkbox"
              checked={layout.repeatHeader !== false}
              onChange={(e) => update({ ...layout, repeatHeader: e.target.checked })}
            />
            Repetir cabeçalho
          </label>
          <button onClick={() => chain().addRowAfter().run()}>+ Linha</button>
          <button onClick={() => chain().addColumnAfter().run()}>+ Coluna</button>
          <button onClick={() => chain().toggleHeaderRow().run()}>Cabeçalho</button>
          <button onClick={() => chain().mergeOrSplit().run()}>Mesclar ou separar</button>
          <button onClick={() => chain().deleteRow().run()}>Excluir linha</button>
          <button onClick={() => chain().deleteColumn().run()}>Excluir coluna</button>
          <button onClick={() => chain().deleteTable().run()}>Excluir tabela</button>
        </div>
      )}
      {state.image && (
        <div className="ds-more">
          Largura da imagem
          {[100, 200, 300, 400, 500].map((width) => (
            <button key={width} onClick={() => chain().updateAttributes('image', { width }).run()}>
              {width} px
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
