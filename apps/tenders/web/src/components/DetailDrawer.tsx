import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Drawer } from '@ui/components/drawer';
import { Button } from '@ui/components/button';

interface DetailDrawerProps<Id extends string | number> {
  id: Id | null;
  ids: Id[];
  title: string;
  onClose: () => void;
  onStep: (id: Id) => void;
  pageFor: (id: Id) => string;
  children: ReactNode;
}

export function DetailDrawer<Id extends string | number>({ id, ids, title, onClose, onStep, pageFor, children }: DetailDrawerProps<Id>) {
  const ordered = [...new Set(ids)];
  const position = id === null ? -1 : ordered.indexOf(id);
  const previous = position > 0 ? ordered[position - 1] : undefined;
  const next = position >= 0 ? ordered[position + 1] : undefined;
  return (
    <Drawer open={id !== null} title={title} onClose={onClose}>
      {id !== null && <>
        <nav aria-label="Navegação pelos detalhes" className="mb-5 flex flex-wrap items-center gap-2" onKeyDown={(event) => {
          const target = event.key === 'ArrowLeft' ? previous : event.key === 'ArrowRight' ? next : undefined;
          if (target === undefined || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
          event.preventDefault();
          onStep(target);
        }}>
          <Button type="button" variant="secondary" size="sm" aria-label="Item anterior" disabled={previous === undefined} onClick={() => { if (previous !== undefined) onStep(previous); }}><ArrowLeft size={16} /></Button>
          <Button type="button" variant="secondary" size="sm" aria-label="Próximo item" disabled={next === undefined} onClick={() => { if (next !== undefined) onStep(next); }}><ArrowRight size={16} /></Button>
          <Link to={pageFor(id)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">
            Abrir em página própria <ExternalLink size={13} aria-hidden="true" />
          </Link>
        </nav>
        {children}
      </>}
    </Drawer>
  );
}
