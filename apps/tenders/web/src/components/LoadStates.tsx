import { AlertCircle, DatabaseZap, RefreshCw } from 'lucide-react';
import { Button } from '@ui/components/button';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useEffect } from 'react';

export function useFirstContentMark(ready: boolean) {
  useEffect(() => {
    if (ready && performance.getEntriesByName('tenders-first-content').length === 0) performance.mark('tenders-first-content');
  }, [ready]);
}

// Carregando e erro dentro das telas do módulo. O LoadingState de packages/ui (components/states)
// ocupa a tela inteira e o ErrorState não tem o tema escuro nem "tentar de novo".

export function LoadingBlock({ label = 'Carregando…', layout = 'list' }: { label?: string; layout?: 'list' | 'dashboard' | 'detail' }) {
  return (
    <div role="status" aria-label={label} className="grid gap-4">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={`grid gap-3 motion-safe:animate-pulse ${layout === 'list' ? '' : 'grid-cols-2 lg:grid-cols-4'}`}>
        {Array.from({ length: layout === 'list' ? 3 : 4 }, (_, index) => (
          <div key={index} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
            <div className="h-3 w-2/5 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-5 w-3/5 rounded bg-slate-100 dark:bg-slate-700/65" />
          </div>
        ))}
        {layout !== 'list' && <div className="col-span-full h-44 rounded-xl bg-slate-100 dark:bg-slate-800" />}
      </div>
    </div>
  );
}

/**
 * Os contratos estão sendo atualizados (o servidor acabou de subir ou trocou os
 * arquivos): não é uma falha, e a tela tenta de novo sozinha. A mensagem vem da
 * API, que também guarda o código CONTRACT_STORE_UPDATING.
 */
export function ContractsUpdating({
  message = 'Os contratos estão sendo atualizados. Tente de novo em instantes.',
  onRetry,
  retrying = false,
}: {
  message?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-5 text-center dark:border-brand-500/30 dark:bg-brand-500/10"
    >
      <DatabaseZap size={22} className="text-brand-600 dark:text-brand-300" aria-hidden="true" />
      <p className="text-sm font-semibold text-brand-800 dark:text-brand-200">Atualizando os contratos</p>
      <p className="text-xs text-brand-700 dark:text-brand-200/90">{message}</p>
      {onRetry && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onRetry}
          disabled={retrying}
          className="mt-1"
          icon={<RefreshCw size={14} className={retrying ? 'animate-spin' : ''} aria-hidden="true" />}
        >
          Tentar de novo
        </Button>
      )}
    </div>
  );
}

interface LoadErrorProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}

export function RetainedListNotice({ message, onRetry, retrying }: Required<Pick<LoadErrorProps, 'message' | 'onRetry' | 'retrying'>>) {
  return (
    <div role="status">
      <InfoBanner variant="warn">
        {message}
        <Button type="button" size="sm" variant="secondary" disabled={retrying} onClick={onRetry}>
          {retrying ? 'Atualizando…' : 'Tentar de novo'}
        </Button>
      </InfoBanner>
    </div>
  );
}

export function LoadError({ title = 'Não foi possível carregar', message, onRetry, retrying = false }: LoadErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-5 text-center dark:border-red-500/30 dark:bg-red-500/10"
    >
      <AlertCircle size={22} className="text-red-500 dark:text-red-400" aria-hidden="true" />
      <p className="text-sm font-semibold text-red-700 dark:text-red-300">{title}</p>
      <p className="max-w-full text-xs text-red-700 [overflow-wrap:anywhere] dark:text-red-300">{message}</p>
      {onRetry && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={onRetry}
          disabled={retrying}
          className="mt-1"
          icon={<RefreshCw size={14} className={retrying ? 'animate-spin' : ''} aria-hidden="true" />}
        >
          Tentar de novo
        </Button>
      )}
    </div>
  );
}
