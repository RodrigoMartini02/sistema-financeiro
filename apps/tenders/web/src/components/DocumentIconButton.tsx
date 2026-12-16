import type { ReactNode } from 'react';
import { Button } from '@ui/components/button';

const colors = {
  preview: 'text-teal-700 dark:text-teal-300',
  edit: 'text-sky-700 dark:text-sky-300',
  delete: 'text-red-700 dark:text-red-300',
};

export function DocumentIconButton({ label, ariaLabel, icon, tone, disabled, onClick }: {
  label: string;
  ariaLabel?: string;
  icon: ReactNode;
  tone: keyof typeof colors;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <span className="group/document-action relative inline-flex">
    <Button type="button" variant="ghost" size="icon" aria-label={ariaLabel ?? label} icon={icon}
      className={colors[tone]} disabled={disabled} onClick={onClick} />
    {!disabled && <span aria-hidden="true"
      className="pointer-events-none invisible absolute bottom-full right-0 z-20 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-xs text-white group-hover/document-action:visible group-focus-within/document-action:visible">
      {label}
    </span>}
  </span>;
}
