import type { KeyboardEvent, MouseEvent } from 'react';

const controls =
  'a, button, input, select, textarea, label, details, [contenteditable="true"], [role="button"], [role="menuitem"], [role="link"], [role="checkbox"]';
function selecting(row: HTMLElement) {
  const selection = window.getSelection();
  return !!selection && !selection.isCollapsed && row.contains(selection.anchorNode);
}

export const focusRow =
  'tenders-row cursor-pointer hover:bg-slate-50 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-brand-600 dark:hover:bg-slate-700/50';

export function rowActionProps<E extends HTMLElement>(label: string, open: (row: E) => void) {
  return {
    tabIndex: 0,
    'aria-label': label,
    onClick(event: MouseEvent<E>) {
      if (event.defaultPrevented || selecting(event.currentTarget)) return;
      if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target)) return;
      const control = event.target.closest(controls);
      if (control && control !== event.currentTarget && event.currentTarget.contains(control)) return;
      open(event.currentTarget);
    },
    onKeyDown(event: KeyboardEvent<E>) {
      if (event.target !== event.currentTarget || event.defaultPrevented || event.repeat) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open(event.currentTarget);
    },
  };
}

// O link nativo já trata Enter, clique com modificadores e abertura em nova aba.
export const linkRowProps = {
  onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (selecting(event.currentTarget)) event.preventDefault();
  },
  onKeyDown(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== ' ' || event.defaultPrevented || event.repeat) return;
    event.preventDefault();
    event.currentTarget.click();
  },
};
