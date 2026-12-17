import { useEditorState, type Editor } from '@tiptap/react';
import { NumberField } from './Paper';
import { fonts, names, paragraphFormat, type Layout, type Format, type StyleName } from './format';

export function applyStyle(editor: Editor, styleName: StyleName) {
  editor
    .chain()
    .focus()
    .setParagraph()
    .updateAttributes('paragraph', { styleName, format: null, textAlign: null })
    .run();
}
export function ParagraphPanel({
  editor,
  layout,
  showSigner,
  update,
}: {
  editor: Editor;
  layout: Layout;
  showSigner: boolean;
  update: (layout: Layout) => void;
}) {
  const node = useEditorState({
    editor,
    selector: ({ editor }) => ({
      attrs: editor.state.selection.$from.parent.attrs,
      type: editor.state.selection.$from.parent.type.name,
      nested: editor.state.selection.$from.depth > 1,
    }),
  });
  const f = paragraphFormat(layout, node, node.nested);
  const name = (node.attrs.styleName ?? 'normal') as StyleName;
  function patch(change: Partial<Format>) {
    const { state, view } = editor;
    const { from, to } = state.selection;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (block, pos) => {
      if (block.isTextblock)
        tr.setNodeMarkup(pos, undefined, {
          ...block.attrs,
          ...(change.alignment && { textAlign: null }),
          format: { ...block.attrs.format, ...change },
        });
    });
    view.dispatch(tr);
  }
  const number = (
    key: 'size' | 'leading' | 'distance' | 'indentLeft' | 'indentRight' | 'before' | 'after',
    label: string,
    max: number,
    step = 1,
    min = 0,
  ) => <NumberField label={label} min={min} max={max} step={step} value={f[key]} change={(v) => patch({ [key]: v })} />;
  const flag = (
    key: 'keepNext' | 'keepLines' | 'widows' | 'breakBefore' | 'markerBold' | 'heavy' | 'slanted' | 'caps',
    label: string,
  ) => (
    <label className="ds-check">
      <input type="checkbox" checked={f[key]} onChange={(e) => patch({ [key]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <>
      <h3>Parágrafo</h3>
      <label>
        Estilo do parágrafo
        <select value={node.attrs.styleName ?? ''} onChange={(e) => applyStyle(editor, e.target.value as StyleName)}>
          <option disabled value="">
            Padrão do documento
          </option>
          {Object.entries(names).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <div className="ds-pair">
        <label>
          Fonte
          <select value={f.family} onChange={(e) => patch({ family: e.target.value as Format['family'] })}>
            {fonts.map((font) => (
              <option key={font}>{font}</option>
            ))}
          </select>
        </label>
        {number('size', 'Tamanho (pt)', 72, 1, 6)}
        <label>
          Alinhamento
          <select value={f.alignment} onChange={(e) => patch({ alignment: e.target.value as Format['alignment'] })}>
            <option value="justify">Justificado</option>
            <option value="left">Esquerda</option>
            <option value="center">Centro</option>
            <option value="right">Direita</option>
          </select>
        </label>
        {number('leading', 'Entrelinhas', 3, 0.1, 1)}
        {number('before', 'Antes (pt)', 120)}
        {number('after', 'Depois (pt)', 120)}
        {number('indentLeft', 'Esquerda (cm)', 15, 0.1)}
        {number('indentRight', 'Direita (cm)', 15, 0.1)}
        <label>
          Recuo especial
          <select value={f.indent} onChange={(e) => patch({ indent: e.target.value as Format['indent'] })}>
            <option value="none">Nenhum</option>
            <option value="first">Primeira linha</option>
            <option value="hanging">Suspenso</option>
          </select>
        </label>
        {number('distance', 'Por (cm)', 10, 0.05)}
        {flag('heavy', 'Negrito')}
        {flag('slanted', 'Itálico')}
        {flag('caps', 'Caixa alta')}
      </div>
      <label>
        Marcador automático
        <select
          value={f.marker ?? ''}
          onChange={(e) =>
            patch({
              marker: (e.target.value as Format['marker']) || null,
              ...(e.target.value && { indent: 'hanging' as const }),
            })
          }
        >
          <option value="">Nenhum</option>
          <option value="alpha">a) b) c)</option>
          <option value="decimal">1. 2. 3.</option>
          <option value="roman">I, II, III</option>
          <option value="bullet">• Simples</option>
          <option value="outline">1.1, 1.2, 1.3</option>
        </select>
      </label>
      {f.marker && flag('markerBold', 'Marcador em negrito')}
      <h3>Paginação</h3>
      {flag('keepNext', 'Manter com o próximo')}
      {flag('keepLines', 'Manter linhas juntas')}
      {flag('widows', 'Evitar linhas órfãs e viúvas')}
      {flag('breakBefore', 'Quebrar página antes')}
      <button
        className="accent"
        onClick={() => {
          update({ ...layout, styles: { ...layout.styles, [name]: f } });
          applyStyle(editor, name);
        }}
      >
        Atualizar estilo “{names[name]}” neste documento
      </button>
      <hr />
      <h3>Assinatura</h3>
      <NumberField
        label="Espaço reservado (cm)"
        min={0}
        max={12}
        step={0.5}
        value={layout.signatureSpace ?? (layout.institutional ? 3 : 1)}
        change={(signatureSpace) => update({ ...layout, signatureSpace })}
      />
      <label className="ds-check">
        <input
          type="checkbox"
          checked={showSigner}
          disabled={!layout.institutional}
          onChange={(e) => update({ ...layout, showSigner: e.target.checked })}
        />
        Nome e cargo do representante
      </label>
    </>
  );
}
