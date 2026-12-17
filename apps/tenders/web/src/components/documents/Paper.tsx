import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Copy, ImagePlus, Minus, Trash2, Type } from 'lucide-react';
import {
  addImage,
  defaultLayout,
  imageKey,
  message,
  newPiece,
  readImage,
  type Piece,
  type StudioPaper,
} from './studio';
import { visible, zone, pageArea } from './format';
import { fill, tables, type Resolved } from './variables';

function Picture({ hash, account }: { hash: string; account: number }) {
  const image = useQuery({ queryKey: imageKey(account, hash), queryFn: () => readImage(hash), staleTime: 300000 });
  return image.data ? (
    <img alt="Imagem do timbre" draggable={false} src={image.data} />
  ) : (
    <span>{image.error ? 'Imagem indisponível' : '…'}</span>
  );
}
const rounded = (x: number, max: number) => Math.round(Math.max(0, Math.min(max, x)) * 10) / 10;
type PaperProps = {
  account: number;
  paper: StudioPaper;
  context: Resolved;
  selected?: string;
  following?: boolean;
  page?: number;
  count?: number;
  select?: (id: string) => void;
  move?: (piece: Piece) => void;
  children?: ReactNode;
};
export function Paper({
  account,
  paper,
  context,
  selected,
  following = false,
  page,
  count,
  select,
  move,
  children,
}: PaperProps) {
  const drag = useRef<{ p: Piece; x: number; y: number; scale: number } | null>(null);
  return (
    <div className={'ds-sheet' + (select ? ' ds-design' : '')}>
      {paper.watermark && <div className="ds-watermark">{fill(paper.watermark, context)}</div>}
      {paper.pieces.map((p) => {
        if (!visible(p, !following)) return null;
        const style: CSSProperties = {
          left: p.x + 'mm',
          top: p.y + 'mm',
          width: p.width + 'mm',
          height: p.height + 'mm',
          fontSize: p.fontSize + 'pt',
          color: p.color,
          textAlign: p.align,
          opacity: p.opacity,
          fontWeight: p.bold ? 700 : 400,
          background: p.type === 'line' ? p.color : undefined,
        };
        return (
          <div
            key={p.id}
            data-piece={p.id}
            style={style}
            className={'ds-piece' + (p.id === selected ? ' picked' : '')}
            onPointerDown={(e) => {
              if (!select) return;
              e.preventDefault();
              select(p.id);
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                p,
                x: e.clientX,
                y: e.clientY,
                scale: 210 / e.currentTarget.parentElement!.getBoundingClientRect().width,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d && d.p.id === p.id)
                move?.({
                  ...p,
                  x: rounded(d.p.x + (e.clientX - d.x) * d.scale, 210 - p.width),
                  y: rounded(d.p.y + (e.clientY - d.y) * d.scale, 297 - p.height),
                });
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
          >
            {p.image ? <Picture hash={p.image} account={account} /> : fill(p.text, context)}
          </div>
        );
      })}
      {paper.numbers && (
        <small className="ds-page-num">
          {page ?? (following ? 2 : 1)} / {count ?? (following ? 2 : 1)}
        </small>
      )}
      {children}
    </div>
  );
}
export function Canvas({ children }: { children: ReactNode }) {
  const [zoom, setZoom] = useState(() =>
    Math.max(0.35, Math.min(1, (window.innerWidth - (window.innerWidth > 900 ? 395 : 36)) / 794)),
  );
  return (
    <div className="ds-canvas">
      <div style={{ zoom }}>{children}</div>
      <div className="ds-zoom">
        <button aria-label="Diminuir zoom" title="Diminuir zoom" onClick={() => setZoom(Math.max(0.3, zoom - 0.1))}>
          −
        </button>
        <button title="Tamanho real" onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
        <button aria-label="Aumentar zoom" title="Aumentar zoom" onClick={() => setZoom(Math.min(1.6, zoom + 0.1))}>
          +
        </button>
      </div>
    </div>
  );
}
export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  change,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  change: (n: number) => void;
}) {
  const [typed, type] = useState<string>();
  return (
    <label>
      {label}
      <input
        type="number"
        value={typed ?? value}
        min={min}
        max={max}
        step={step}
        onBlur={() => type(undefined)}
        onChange={(e) => {
          type(e.target.value);
          const n = e.target.valueAsNumber;
          if (n >= min && n <= max) change(n);
        }}
      />
    </label>
  );
}
export function PaperDesigner({
  account,
  paper,
  context,
  update,
  notify,
}: {
  account: number;
  paper: StudioPaper;
  context: Resolved;
  update: (paper: StudioPaper) => void;
  notify: (s: string) => void;
}) {
  const [selected, select] = useState(paper.pieces[0]?.id);
  const [following, setFollowing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const pieces = paper.pieces;
  const index = pieces.findIndex((p) => p.id === selected);
  const piece = pieces[index];
  const layout = defaultLayout;
  const area = pageArea(layout, paper, !following);
  function insert(p: Piece) {
    if (pieces.length >= 40) return notify('O timbrado pode ter até 40 elementos.');
    update({ ...paper, pieces: [...pieces, p] });
    select(p.id);
  }
  function patch(changes: Partial<Piece>, id = selected) {
    update({ ...paper, pieces: pieces.map((p) => (p.id === id ? { ...p, ...changes } : p)) });
  }
  function reorder(delta: number) {
    const next = pieces.slice();
    next.splice(index, 1);
    next.splice(index + delta, 0, piece);
    update({ ...paper, pieces: next });
  }
  return (
    <>
      <div className="ds-tools">
        <button onClick={() => insert(newPiece('text', { text: 'Novo texto', x: 60, y: 50 }))}>
          <Type size={16} />
          Texto
        </button>
        <button onClick={() => input.current?.click()}>
          <ImagePlus size={16} />
          Imagem
        </button>
        <input
          hidden
          type="file"
          ref={input}
          accept="image/png,image/jpeg"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file)
              try {
                insert(newPiece('image', { image: await addImage(file), x: 60, y: 50, width: 50, height: 36 }));
              } catch (error) {
                notify(message(error));
              }
          }}
        />
        <button onClick={() => insert(newPiece('line', { width: 170, height: 0.6, y: 45 }))}>
          <Minus size={16} />
          Linha
        </button>
        <i />
        <button aria-pressed={!following} onClick={() => setFollowing(false)}>
          Primeira página
        </button>
        <button aria-pressed={following} onClick={() => setFollowing(true)}>
          Demais páginas
        </button>
      </div>
      <div className="ds-work">
        <Canvas>
          <Paper {...{ paper, account, context, following, selected, select }} move={(p) => patch(p, p.id)}>
            <div
              className="ds-guide"
              style={{ inset: [area.top, layout.right, 297 - area.end, layout.left].map((v) => v + 'mm').join(' ') }}
            >
              <span>Área de texto sugerida</span>
            </div>
          </Paper>
        </Canvas>
        <aside className="ds-side">
          <h3>Timbrado A4</h3>
          <label>
            Marca-d’água
            <input
              maxLength={65}
              value={paper.watermark}
              onChange={(e) => update({ ...paper, watermark: e.target.value })}
            />
          </label>
          <label className="ds-check">
            <input
              type="checkbox"
              checked={paper.numbers}
              onChange={(e) => update({ ...paper, numbers: e.target.checked })}
            />
            Numerar páginas
          </label>
          <hr />
          <label>
            Elementos · {pieces.length}
            <select value={selected ?? ''} onChange={(e) => select(e.target.value)}>
              {pieces.map((p, i) => (
                <option key={p.id} value={p.id}>
                  {i + 1} ·{' '}
                  {p.type === 'image'
                    ? 'Imagem'
                    : p.type === 'line'
                      ? 'Linha'
                      : fill(p.text, context) || p.text || 'Texto'}
                </option>
              ))}
            </select>
          </label>
          {piece && (
            <div key={piece.id} className="ds-stack">
              <div className="ds-row">
                <button title="Mover para trás" disabled={!index} onClick={() => reorder(-1)}>
                  <ArrowDown size={15} />
                </button>
                <button title="Mover para frente" disabled={index === pieces.length - 1} onClick={() => reorder(1)}>
                  <ArrowUp size={15} />
                </button>
                <button
                  title="Duplicar elemento"
                  onClick={() =>
                    insert({ ...piece, id: crypto.randomUUID(), y: rounded(piece.y + 5, 297 - piece.height) })
                  }
                >
                  <Copy size={15} />
                  Duplicar
                </button>
                <button
                  title="Remover elemento"
                  onClick={() => {
                    const next = pieces.filter((p) => p.id !== selected);
                    update({ ...paper, pieces: next });
                    select(next[0]?.id);
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {piece.type === 'text' && (
                <>
                  <label>
                    Texto
                    <textarea
                      ref={text}
                      rows={3}
                      maxLength={800}
                      value={piece.text}
                      onChange={(e) => patch({ text: e.target.value })}
                    />
                  </label>
                  <select
                    aria-label="Inserir variável no timbrado"
                    value=""
                    onChange={(e) => {
                      const area = text.current!;
                      patch({
                        text:
                          piece.text.slice(0, area.selectionStart) +
                          '{{' +
                          e.target.value +
                          '}}' +
                          piece.text.slice(area.selectionEnd),
                      });
                    }}
                  >
                    <option disabled value="">
                      Inserir variável
                    </option>
                    {context.fields
                      .filter((f) => !tables.includes(f.key))
                      .map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                  </select>
                  <div className="ds-pair">
                    <NumberField
                      label="Fonte (pt)"
                      min={6}
                      max={72}
                      value={piece.fontSize}
                      change={(fontSize) => patch({ fontSize })}
                    />
                    <label>
                      Alinhar
                      <select value={piece.align} onChange={(e) => patch({ align: e.target.value as Piece['align'] })}>
                        <option value="left">Esquerda</option>
                        <option value="center">Centro</option>
                        <option value="right">Direita</option>
                      </select>
                    </label>
                  </div>
                  <label className="ds-check">
                    <input type="checkbox" checked={piece.bold} onChange={(e) => patch({ bold: e.target.checked })} />
                    Negrito
                  </label>
                </>
              )}
              <div className="ds-pair">
                {piece.type !== 'image' && (
                  <label>
                    Cor
                    <input type="color" value={piece.color} onChange={(e) => patch({ color: e.target.value })} />
                  </label>
                )}
                <NumberField
                  label="Opacidade (%)"
                  value={Math.round(piece.opacity * 100)}
                  min={3}
                  max={100}
                  change={(n) => patch({ opacity: n / 100 })}
                />
                <NumberField
                  label="Esquerda (mm)"
                  value={piece.x}
                  min={0}
                  max={210 - piece.width}
                  step={0.1}
                  change={(x) => patch({ x })}
                />
                <NumberField
                  label="Topo (mm)"
                  value={piece.y}
                  min={0}
                  max={297 - piece.height}
                  step={0.1}
                  change={(y) => patch({ y })}
                />
                <NumberField
                  label="Largura (mm)"
                  value={piece.width}
                  min={1}
                  max={210 - piece.x}
                  step={0.1}
                  change={(width) => patch({ width })}
                />
                <NumberField
                  label="Altura (mm)"
                  value={piece.height}
                  min={0.2}
                  max={297 - piece.y}
                  step={0.1}
                  change={(height) => patch({ height })}
                />
              </div>
              <label>
                Função na página
                <select value={piece.zone ?? 'auto'} onChange={(e) => patch({ zone: e.target.value as Piece['zone'] })}>
                  <option value="auto">
                    Automática ·{' '}
                    {{ header: 'cabeçalho', footer: 'rodapé', background: 'fundo' }[zone({ ...piece, zone: 'auto' })]}
                  </option>
                  <option value="header">Cabeçalho</option>
                  <option value="footer">Rodapé</option>
                  <option value="background">Fundo decorativo</option>
                </select>
              </label>
              <label>
                Mostrar em
                <select value={piece.pages} onChange={(e) => patch({ pages: e.target.value as Piece['pages'] })}>
                  <option value="all">Todas as páginas</option>
                  <option value="first">Somente na primeira</option>
                  <option value="following">Exceto na primeira</option>
                </select>
              </label>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
