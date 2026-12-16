import { useEffect, type ReactNode } from 'react';
import { Button } from '@ui/components/button';
import { Drawer } from '@ui/components/drawer';
import { useWideScreen } from '@ui/components/FloatingPanel';
import { TENDERS_SEARCH_FORM_ID } from './TenderSearchForm';

export function ResponsiveSearchFilters({ open, onClose, children }: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const wideScreen = useWideScreen();

  useEffect(() => {
    if (wideScreen && open) onClose();
  }, [wideScreen, open, onClose]);

  if (wideScreen) {
    return (
      <aside aria-label="Filtros" className="scrollbar-thin max-h-full w-72 shrink-0 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-3 xl:w-[304px] dark:border-slate-700 dark:bg-slate-800">
        {children}
      </aside>
    );
  }

  return (
    <Drawer open={open} title="Filtros" onClose={onClose} size="sm"
      footer={<Button type="submit" form={TENDERS_SEARCH_FORM_ID} className="w-full">Buscar</Button>}>
      {children}
    </Drawer>
  );
}
