import { useRef, useState } from 'react';
import { type Editor, useEditorState } from '@tiptap/react';
import {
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
import { readWord } from './extensions';

export function Toolbar({ editor, notify }: { editor: Editor; notify: (text: string) => void }) {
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
    }),
  });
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
      <Icon size={16} />
      {caption}
    </button>
  );
  async function importFile(file: File | undefined, isWord: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      if (isWord) {
        const result = await readWord(file);
        chain().insertContent(result.html).run();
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
        value={state.level ?? 0}
        onChange={(e) => {
          const level = Number(e.target.value);
          if (level)
            chain()
              .setHeading({ level: level as 1 | 2 | 3 })
              .run();
          else chain().setParagraph().run();
        }}
      >
        <option value={0}>Corpo</option>
        {[1, 2, 3].map((i) => (
          <option key={i} value={i}>
            Título {i}
          </option>
        ))}
      </select>
      <select
        aria-label="Fonte"
        value={state.marks.fontFamily ?? 'Roboto'}
        onChange={(e) => chain().setFontFamily(e.target.value).run()}
      >
        {['Roboto', 'Noto Serif', 'IBM Plex Mono'].map((f) => (
          <option key={f}>{f}</option>
        ))}
      </select>
      <select
        aria-label="Tamanho da fonte"
        value={state.marks.fontSize ?? '11pt'}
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
      {button('Quebra de página', BetweenHorizontalStart, () => chain().insertContent({ type: 'pageBreak' }).run())}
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
