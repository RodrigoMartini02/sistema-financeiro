import type { LucideIcon } from 'lucide-react';
import { Button } from '@ui/components/button';

export function DocumentIconButton({ label, ariaLabel, icon: Icon, tone, disabled, onClick }: {
  label: string;
  ariaLabel?: string;
  icon: LucideIcon;
  tone: 'preview' | 'edit' | 'delete' | 'neutral';
  disabled?: boolean;
  onClick: () => void;
}) {
  return <span className="group/document-action relative inline-flex">
    <Button type="button" variant="ghost" size="icon" aria-label={ariaLabel ?? label}
      icon={<Icon size={22} strokeWidth={1.5} aria-hidden="true" />}
      className="tenders-document-action" data-document-tone={tone} disabled={disabled} onClick={onClick} />
    {!disabled && <span aria-hidden="true"
      className="pointer-events-none invisible absolute bottom-full right-0 z-20 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-xs text-white group-hover/document-action:visible group-focus-within/document-action:visible">
      {label}
    </span>}
  </span>;
}
