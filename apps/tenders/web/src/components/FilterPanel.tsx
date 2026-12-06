import type { ReactNode } from 'react';

export function FilterPanel({ children, advanced }: { children: ReactNode; advanced: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-5">
      {children}
      <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700 dark:text-slate-200">Mais filtros</summary>
        <div className="mt-4 grid gap-5">{advanced}</div>
      </details>
    </div>
  );
}
