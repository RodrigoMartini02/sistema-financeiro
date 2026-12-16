import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, LayoutGrid, Table2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Tabs } from './Tabs';

export function useListMode(screen: string, defaultMode: 'cards' | 'table' = 'cards') {
  const key = `fin-gerence:list-view:${screen}`;
  const [mode, setMode] = useState<'cards' | 'table'>(() => {
    const stored = localStorage.getItem(key);
    return stored === 'cards' || stored === 'table' ? stored : defaultMode;
  });
  return { mode, setMode: (next: 'cards' | 'table') => { localStorage.setItem(key, next); setMode(next); } };
}

interface RowAction<Item> {
  enabled?: (item: Item) => boolean;
  label: (item: Item) => string;
  run: (item: Item, row: HTMLTableRowElement) => void;
}

interface ListColumn<Item> {
  key: string;
  label: string;
  render: (item: Item) => ReactNode;
  onSort?: () => void;
  sort?: 'ascending' | 'descending';
  className?: string;
}

export function ListScrollArea({ label, resetKey, className = '', children }: {
  label: string;
  resetKey?: string;
  className?: string;
  children: ReactNode;
}) {
  const scrollArea = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (resetKey !== undefined && scrollArea.current) scrollArea.current.scrollTop = 0;
  }, [resetKey]);

  return (
    <div ref={scrollArea} role="region" aria-label={'Rolagem de ' + label.toLowerCase()} tabIndex={0}
      className={`scrollbar-thin min-h-0 min-w-0 max-w-full overflow-auto overscroll-contain focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 ${className}`}>
      {children}
    </div>
  );
}

export function CompactTable<Item>({ items, getKey, columns, label, rowAction, scrollRows = false, resetKey }: {
  items: readonly Item[];
  getKey: (item: Item) => string | number;
  columns: Array<ListColumn<Item>>;
  label: string;
  rowAction?: RowAction<Item>;
  scrollRows?: boolean;
  resetKey?: string;
}) {
  const tableFrame = 'max-w-full rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800';
  const table = (
    <table aria-label={label} className="w-full border-collapse text-left text-sm text-slate-700 dark:text-slate-200">
      <thead className={`bg-slate-50 dark:bg-slate-900${scrollRows ? ' sticky top-0 z-10' : ''}`}>
        <tr>{columns.map((column) => <th key={column.key} scope="col" aria-sort={column.sort} className={`whitespace-nowrap px-3 py-2 text-xs font-semibold ${column.className ?? ''}`}>
          {column.onSort ? <Button type="button" variant="ghost" size="sm" onClick={column.onSort}
            className="tenders-table-sort whitespace-nowrap">
            {column.label}
            {column.sort === 'ascending' ? <ArrowUp size={13} aria-hidden="true" />
              : column.sort === 'descending' ? <ArrowDown size={13} aria-hidden="true" />
                : <ArrowDownUp size={13} aria-hidden="true" />}
          </Button> : column.label}
        </th>)}</tr>
      </thead>
      <tbody>{items.map((item) => {
        const action = rowAction?.enabled?.(item) === false ? undefined : rowAction;
        return <tr key={getKey(item)}
          className={`border-t border-slate-100 dark:border-slate-700${action ? ' cursor-pointer hover:bg-slate-50 focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-brand-600 dark:hover:bg-slate-700/50' : ''}`}
          tabIndex={action ? 0 : undefined}
          aria-label={action?.label(item)}
          onClick={action && ((event) => {
            if (event.target instanceof Element && event.target.closest('a, button, input, select, textarea, details')) return;
            action.run(item, event.currentTarget);
          })}
          onKeyDown={action && ((event) => {
            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            action.run(item, event.currentTarget);
          })}>
          {columns.map((column) => <td key={column.key} className="px-3 py-2 align-top">{column.render(item)}</td>)}
        </tr>;
      })}</tbody>
    </table>
  );
  return scrollRows
    ? <ListScrollArea label={label} resetKey={resetKey} className={tableFrame}>{table}</ListScrollArea>
    : <div className={`overflow-x-auto ${tableFrame}`}>{table}</div>;
}

export function ListView<Item>({ screen, cards, items, getKey, columns, label, toolbar, rowAction, cardLabel = 'Cards', scrollRows = false, resetKey }: {
  screen: string;
  cards: ReactNode;
  items: Item[];
  getKey: (item: Item) => string | number;
  columns: Array<ListColumn<Item>>;
  label: string;
  cardLabel?: string;
  toolbar?: ReactNode;
  rowAction?: RowAction<Item>;
  scrollRows?: boolean;
  resetKey?: string;
}) {
  const { mode, setMode } = useListMode(screen);
  const content = mode === 'cards'
    ? (scrollRows ? <ListScrollArea label={label} resetKey={resetKey}>{cards}</ListScrollArea> : cards)
    : <CompactTable items={items} getKey={getKey} columns={columns} label={label} rowAction={rowAction} scrollRows={scrollRows} resetKey={resetKey} />;
  return (
    <div className={scrollRows ? 'flex min-h-0 min-w-0 flex-col gap-3 [&>[role=tablist]]:shrink-0' : 'grid min-w-0 gap-3'}>
      {toolbar ? (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {toolbar}
          <div className="flex gap-1" role="group" aria-label="Visualização">
            <Button type="button" size="sm" variant={mode === 'cards' ? 'primary' : 'secondary'} aria-label={cardLabel} title={cardLabel}
              aria-pressed={mode === 'cards'} onClick={() => setMode('cards')} icon={<LayoutGrid size={16} aria-hidden="true" />} />
            <Button type="button" size="sm" variant={mode === 'table' ? 'primary' : 'secondary'} aria-label="Tabela" title="Tabela"
              aria-pressed={mode === 'table'} onClick={() => setMode('table')} icon={<Table2 size={16} aria-hidden="true" />} />
          </div>
        </div>
      ) : <Tabs idPrefix={`${screen}-mode`} label="Visualização" tabs={[{ id: 'cards', label: cardLabel }, { id: 'table', label: 'Tabela' }]} active={mode} onChange={setMode} />}
      <div role={toolbar ? undefined : 'tabpanel'} id={`${screen}-mode-panel-${mode}`}
        className={scrollRows ? 'flex min-h-0 min-w-0 flex-col' : 'min-w-0'}>
        {content}
      </div>
    </div>
  );
}
