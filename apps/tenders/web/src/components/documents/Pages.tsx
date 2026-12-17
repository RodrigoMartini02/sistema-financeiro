import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { EditorContent, type Editor } from '@tiptap/react';
import { ChevronLeft, ChevronRight, Maximize, MoveHorizontal } from 'lucide-react';
import { gap, px, stride, signature, type Layout } from './format';
import { readyFonts, reflow } from './measure';
import { Paper } from './Paper';
import { message, type StudioPaper } from './studio';
import type { Resolved } from './variables';

type Props = {
  editor: Editor;
  account: number;
  layout: Layout;
  paper: StudioPaper;
  context: Resolved;
  status: string;
  marks: boolean;
  handle: Ref<PagesHandle>;
};
export type PagesHandle = { prepare: () => Promise<{ host: HTMLElement } & ReturnType<typeof reflow>> };
export function Pages({ editor, account, layout, paper, context, status, marks, handle }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, scale] = useState(1);
  const [count, setCount] = useState(1);
  const [current, setCurrent] = useState(1);
  const [words, setWords] = useState(0);
  const [error, fail] = useState('');
  const [loaded, ready] = useState(false);
  const measure = useCallback(() => {
    const result = reflow(editor, layout, paper, context, host.current!);
    fail('');
    setCount(result.count);
    const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, ' ', (node) => {
      if (node.type.name === 'signatureBlock') return signature(layout, context).join(' ');
      if (node.type.name === 'documentToken') {
        const key = node.attrs.token;
        return context.grids[key]?.flat().join(' ') || context.values[key] || '';
      }
      return ' ';
    });
    setWords(text.match(/\S+/gu)?.length ?? 0);
    return result;
  }, [editor, layout, paper, context]);
  useImperativeHandle(
    handle,
    () => ({
      prepare: async () => {
        await readyFonts();
        const page = host.current!;
        await Promise.all(
          Array.from(page.querySelectorAll('img[data-hash]'), async (image) => {
            if (!(image instanceof HTMLImageElement) || !image.src) throw Error('Aguarde o carregamento das imagens.');
            await image.decode();
          }),
        );
        const result = measure();
        await new Promise(requestAnimationFrame);
        return { host: page, ...result };
      },
    }),
    [measure],
  );
  const fit = useCallback((whole: boolean) => {
    const el = viewport.current!;
    scale(
      Math.min(
        2,
        Math.max(0.25, Math.min((el.clientWidth - 44) / (210 * px), whole ? (el.clientHeight - 48) / (297 * px) : 2)),
      ),
    );
  }, []);
  useLayoutEffect(() => {
    scale(Math.min(1, Math.max(0.25, (viewport.current!.clientWidth - 44) / (210 * px))));
    void readyFonts()
      .then(() => ready(true))
      .catch(() => fail('Erro ao carregar as fontes. Reabra o editor.'));
  }, [fit]);
  useLayoutEffect(() => {
    if (!loaded) return;
    let frame = 0;
    const root = editor.view.dom;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed || editor.view.composing) return;
        try {
          measure();
          if (editor.isFocused && editor.state.selection.empty) {
            const caret = editor.view.coordsAtPos(editor.state.selection.head);
            const rect = viewport.current!.getBoundingClientRect();
            if (caret.bottom > rect.bottom || caret.top < rect.top)
              viewport.current!.scrollTop += caret.top - rect.top - rect.height * 0.4;
          }
        } catch (e) {
          fail(message(e));
        }
      });
    };
    refresh();
    root.addEventListener('load', refresh, true);
    root.addEventListener('compositionend', refresh);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('load', refresh, true);
      root.removeEventListener('compositionend', refresh);
    };
  }, [editor, loaded, measure, count]);
  useEffect(() => {
    const track = () => {
      const rect = host.current!.getBoundingClientRect();
      const y = (editor.view.coordsAtPos(editor.state.selection.head).top - rect.top) / zoom;
      setCurrent(Math.max(1, Math.min(count, Math.floor(y / stride) + 1)));
    };
    editor.on('selectionUpdate', track);
    return () => {
      editor.off('selectionUpdate', track);
    };
  }, [editor, zoom, count]);
  const height = count * stride - gap;
  function go(page: number) {
    viewport.current!.scrollTo({ top: (page - 1) * stride * zoom });
    setCurrent(page);
  }
  function changeZoom(next: number) {
    const y = viewport.current!.scrollTop / zoom;
    scale(next);
    requestAnimationFrame(() => {
      if (viewport.current) viewport.current.scrollTop = y * next;
    });
  }
  return (
    <div className="ds-pages">
      {error && (
        <div className="ds-alert" role="alert">
          {error}
        </div>
      )}
      <div
        className={'ds-viewport' + (error ? ' ds-layout-error' : '')}
        ref={viewport}
        onScroll={(e) => {
          const el = e.currentTarget;
          const y = el.scrollTop + Math.min(stride * zoom, el.clientHeight) * 0.45;
          setCurrent(Math.min(count, Math.floor(y / (stride * zoom)) + 1));
        }}
      >
        <div className="ds-scaled" style={{ width: 210 * px * zoom, height: height * zoom }}>
          <div
            className={'ds-stack-pages' + (marks ? ' ds-marks' : '')}
            ref={host}
            onMouseDown={(event) => {
              if (event.target !== event.currentTarget) return;
              const pos = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
              editor.commands.focus(pos?.pos ?? 'end');
            }}
            style={{ transform: 'scale(' + zoom + ')', height, visibility: loaded || error ? 'visible' : 'hidden' }}
          >
            <div className="ds-backs" aria-hidden>
              {Array.from({ length: count }, (_, i) => (
                <div key={i} className="ds-leaf" style={{ top: i * stride }}>
                  <Paper {...{ account, paper, context, count }} page={i + 1} following={i !== 0} />
                  <div className="ds-counter">
                    Página {i + 1} de {count}
                  </div>
                </div>
              ))}
            </div>
            <div
              className="ds-text"
              style={{
                left: layout.left + 'mm',
                right: layout.right + 'mm',
                top: 'var(--ds-top,' + layout.top + 'mm)',
              }}
            >
              <EditorContent editor={editor} />
            </div>
          </div>
        </div>
      </div>
      <div className="ds-status" role="group" aria-label="Status do documento">
        <button aria-label="Página anterior" title="Página anterior" disabled={current <= 1} onClick={() => go(current - 1)}>
          <ChevronLeft size={15} />
        </button>
        <span>
          Página {Math.min(current, count)} de {count}
        </span>
        <button aria-label="Próxima página" title="Próxima página" disabled={current >= count} onClick={() => go(current + 1)}>
          <ChevronRight size={15} />
        </button>
        <span>
          {words.toLocaleString('pt-BR')} {words === 1 ? 'palavra' : 'palavras'}
        </span>
        <span>A4</span>
        <span className="ds-dirty">{status === 'Alterado' ? 'Alterações não salvas' : status}</span>
        <div className="ds-zoom-controls flex items-center gap-1">
          <button title="Tamanho real" onClick={() => changeZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button aria-label="Diminuir zoom" title="Diminuir zoom" onClick={() => changeZoom(Math.max(0.25, zoom - 0.1))}>
            −
          </button>
          <input
            aria-label="Zoom"
            type="range"
            min="25"
            max="200"
            value={Math.round(zoom * 100)}
            onChange={(e) => changeZoom(+e.target.value / 100)}
          />
          <button aria-label="Aumentar zoom" title="Aumentar zoom" onClick={() => changeZoom(Math.min(2, zoom + 0.1))}>
            +
          </button>
          <button title="Ajustar à largura" aria-label="Ajustar à largura" onClick={() => fit(false)}>
            <MoveHorizontal size={15} />
          </button>
          <button title="Ajustar à página" aria-label="Ajustar à página" onClick={() => fit(true)}>
            <Maximize size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
