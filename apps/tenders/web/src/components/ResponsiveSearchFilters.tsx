import { useEffect, type ReactNode } from 'react';
import { Button } from '@ui/components/button';
import { Drawer } from '@ui/components/drawer';
import { useWideScreen } from '@ui/components/FloatingPanel';

export function ResponsiveSearchFilters({ open, onClose, subtitle, action, children }: {
  open: boolean;
  onClose: () => void;
  subtitle?: string;
  action: string;
  children: ReactNode;
}) {
  const wideScreen = useWideScreen();

  useEffect(() => {
    if (wideScreen && open) onClose();
  }, [wideScreen, open, onClose]);

  if (wideScreen) {
    return (
      <aside aria-label="Filtros" className="scrollbar-thin max-h-full w-64 shrink-0 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
        {children}
      </aside>
    );
  }

  return (
    <Drawer open={open} title="Filtros" subtitle={subtitle} onClose={onClose} size="sm"
      footer={<Button type="button" className="w-full" onClick={onClose}>{action}</Button>}>
      {children}
    </Drawer>
  );
}
