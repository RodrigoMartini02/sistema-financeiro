import type { ReactNode } from 'react';

interface DashboardCardProps {
  title: string;
  /** Linha pequena sob o título: o que o bloco conta e o período. */
  subtitle?: string;
  children: ReactNode;
  className?: string;
}

export function DashboardCard({ title, subtitle, children, className = '' }: DashboardCardProps) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 ${className}`}>
      <div className="mb-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}
