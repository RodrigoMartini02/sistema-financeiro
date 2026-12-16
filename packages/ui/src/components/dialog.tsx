import { type ReactNode, useLayoutEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Z_MODAL } from './zIndex';
import { GUIDE_LAYER_MODAL, useFirstAccessGuideSurface } from '../context/FirstAccessGuideContext';

interface DialogProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  size?: 'xs' | 'sm' | 'md' | 'card' | 'lg' | 'xl' | 'xxl';
  scrollBody?: boolean;
  portal?: boolean;
  /** Altura fixa de 85% da tela, em vez de crescer com o conteúdo (modais de lançamento em grade). */
  fullHeight?: boolean;
  centered?: boolean;
}

// Larguras da especificação: categoria 340 · conta 440 · cartão 600.
const maxWSize: Record<NonNullable<DialogProps['size']>, string> = {
  xs: 'max-w-[340px]',
  sm: 'max-w-[440px]',
  md: 'max-w-lg',
  card: 'max-w-[600px]',
  lg: 'max-w-[780px]',
  xl: 'max-w-[980px]',
  xxl: 'max-w-[1240px]',
};

export function Dialog({ open, title, description, onClose, children, size = 'md', scrollBody = true, fullHeight = false,
  portal = false, centered = false }: DialogProps) {
  useFirstAccessGuideSurface(GUIDE_LAYER_MODAL, open);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const opener = document.activeElement;
    if (!panel.contains(opener)) {
      const initialControl = panel.querySelector<HTMLElement>('[data-dialog-autofocus]');
      (initialControl ?? panel).focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.key !== 'Escape' && event.key !== 'Tab')) return;
      const focused = document.activeElement;
      const activeDialog = focused?.closest('[data-ui-dialog]') ?? [...document.querySelectorAll('[data-ui-dialog]')].at(-1);
      if (activeDialog !== panel) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      const controls = [...panel.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')]
        .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls.at(-1);
      if (!first || !panel.contains(focused) || (event.shiftKey && (focused === first || focused === panel)) || (!event.shiftKey && focused === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (opener instanceof HTMLElement && opener.isConnected && !panel.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const dialog = (
    <div className={['fixed inset-0 flex justify-center p-4', centered ? 'items-center' : 'items-end sm:items-center', Z_MODAL].join(' ')}>
      <div
        className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? `${titleId}-description` : undefined}
        data-ui-dialog=""
        tabIndex={-1}
        className={[
          'dialog-panel relative z-10 w-full flex flex-col',
          fullHeight ? 'h-[85dvh] max-h-[calc(100dvh-2rem)]' : 'max-h-[min(85dvh,calc(100dvh-2rem))]',
          // overflow-hidden recorta o rodapé (que tem fundo próprio) nos cantos
          // arredondados do painel.
          'overflow-hidden rounded-[18px] bg-white shadow-[0_32px_80px_-24px_rgba(13,47,63,0.38),0_0_0_1px_rgba(13,47,63,0.06)]',
          'dark:bg-slate-800 dark:shadow-[0_32px_80px_-24px_rgba(0,0,0,0.55),0_0_0_1px_rgba(255,255,255,0.06)]',
          '[--dialog-px:16px] sm:[--dialog-px:26px]',
          maxWSize[size],
        ].join(' ')}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-6 border-b border-[#eef2f6] px-[var(--dialog-px)] pb-[11px] pt-[12px] dark:border-slate-700">
          <div className="flex flex-col gap-[2px]">
            <p id={titleId} className="text-[13.5px] font-bold tracking-[-0.01em] text-[#0f172a] dark:text-white">{title}</p>
            {description && (
              <p id={`${titleId}-description`} className="text-[11.5px] font-medium text-[#64748b] dark:text-slate-400">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            data-dialog-close
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-0 bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:bg-slate-700 dark:text-slate-400 dark:hover:bg-slate-600 dark:hover:text-slate-100"
          >
            <X size={12} strokeWidth={2.4} />
          </button>
        </div>

        {/* Body */}
        {/* Com scrollBody=false o conteúdo controla o próprio layout (corpo
            rolável + rodapé fixo), então o Dialog não impõe padding. */}
        <div className={
          scrollBody
            ? 'scrollbar-thin overflow-y-auto px-[var(--dialog-px)] pb-3.5 pt-3'
            : 'flex flex-col flex-1 min-h-0 overflow-hidden'
        }>{children}</div>
      </div>
    </div>
  );
  return portal ? createPortal(dialog, document.body) : dialog;
}
