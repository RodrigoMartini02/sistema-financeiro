import { useState, type ReactNode } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { Pencil, Plus, X } from 'lucide-react';
import { DocumentIconButton } from '../DocumentIconButton';
import { customerControl } from '../CustomerPicker';
import {
  catalogPage,
  catalogSelection,
  commercialKey,
  commercialPost,
  type Catalog,
  type Resource,
  type ProductProfile,
  type MaterialKind,
} from '../../services/commercial';
import { actionableRow, card, Feedback, Heading, muted, Pager, row, Search, useSearch } from './Kit';

export const billingNames: Record<ProductProfile['billing'], string> = {
  monthly: 'Mensalidade',
  once: 'Serviço único',
  hour: 'Hora técnica',
  production: 'Produção',
};
export const serviceNames: Record<ProductProfile['service'], string> = {
  implementation: 'Implantação',
  conversion: 'Conversão',
  training: 'Treinamento',
  support: 'Apoio',
  other: 'Outros serviços',
};
export const materialNames: Record<MaterialKind, string> = {
  folder: 'Folder',
  presentation: 'Apresentação',
  video: 'Vídeo',
  manual: 'Manual',
};

export function useSelection<R extends Resource>(account: number, kind: R, ids: string[]) {
  return useQuery({
    queryKey: [...commercialKey(account), kind, 'selection', ids],
    queryFn: ({ signal }) => catalogSelection(kind, ids, signal),
    enabled: ids.length > 0,
  });
}
function useList<R extends Resource>(account: number, kind: R, state: ReturnType<typeof useSearch>) {
  const { q, page, archived } = state;
  return useQuery({
    queryKey: [...commercialKey(account), kind, q, page, archived],
    queryFn: ({ signal }) => catalogPage(kind, q, page, archived, signal),
  });
}

export function Picker<R extends Resource>({
  account,
  kind,
  label,
  ids,
  exclude = [],
  onChange,
  max = 100,
}: {
  account: number;
  kind: R;
  label: string;
  ids: string[];
  exclude?: string[];
  onChange: (ids: string[]) => void;
  max?: number;
}) {
  const state = useSearch();
  const list = useList(account, kind, state);
  const selected = useSelection(account, kind, ids);
  const name = (item: Catalog[Resource]) => ('code' in item ? item.code + ' · ' : '') + item.name;
  return (
    <fieldset className="min-w-0 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-600">
      <legend className="px-2 font-semibold">
        {label} ({ids.length})
      </legend>
      <div className={row}>
        {selected.data?.map((item) => (
          <button
            type="button"
            className="inline-flex min-h-[var(--action-compact)] max-w-full items-center gap-2 rounded-lg bg-cyan-50 px-2 py-1.5 text-left text-sm text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200"
            aria-label={'Remover ' + name(item)}
            key={item.id}
            onClick={() => onChange(ids.filter((id) => id !== item.id))}
          >
            <span className="break-words">
              {name(item)}
              {item.archived ? ' · arquivado' : ''}
            </span>
            <X size={15} className="shrink-0" />
          </button>
        ))}
      </div>
      <Feedback error={selected.error} pending={selected.isLoading} />
      {selected.error && (
        <Button type="button" variant="secondary" onClick={() => onChange([])}>
          Limpar vínculos
        </Button>
      )}
      <Search state={state} label={'Buscar em ' + label.toLowerCase()} />
      <Feedback
        pending={list.isLoading}
        error={list.error}
        empty={list.data?.length === 0 ? 'Nenhum registro ativo.' : undefined}
      />
      <select
        className={customerControl}
        value=""
        aria-label={'Adicionar em ' + label}
        disabled={ids.length >= max}
        onChange={(e) => {
          if (e.target.value) onChange([...ids, e.target.value]);
        }}
      >
        <option value="">Selecione para adicionar</option>
        {list.data
          ?.slice(0, 20)
          .filter((item) => !ids.includes(item.id) && !exclude.includes(item.id))
          .map((item) => (
            <option key={item.id} value={item.id}>
              {name(item)}
            </option>
          ))}
      </select>
      <Pager state={state} more={(list.data?.length ?? 0) > 20} />
    </fieldset>
  );
}

export function useCatalogSave<R extends Resource>(
  account: number,
  kind: R,
  id: string | undefined,
  close: () => void,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: unknown) => commercialPost<Catalog[R]>(kind + (id ? '/' + id : ''), input, id ? 'PUT' : 'POST'),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [...commercialKey(account), kind] });
      close();
    },
  });
}
export function CatalogList<R extends Resource>({
  kind,
  title,
  action,
  account,
  form,
  summary,
}: {
  kind: R;
  title: string;
  action: string;
  account: number;
  form: (item: Catalog[R] | undefined, close: () => void) => ReactNode;
  summary: (item: Catalog[R]) => ReactNode;
}) {
  const state = useSearch(account + ':' + kind);
  const [editing, edit] = useState<Catalog[R] | 'new'>();
  const list = useList(account, kind, state);
  const [message, notify] = useState('');
  const open = (item: Catalog[R] | 'new') => {
    notify('');
    edit(item);
  };
  if (editing)
    return (
      <>
        <Heading title={editing === 'new' ? action : editing.name}>
          <Button variant="secondary" onClick={() => edit(undefined)}>
            Voltar à lista
          </Button>
        </Heading>
        {form(editing === 'new' ? undefined : editing, () => {
          edit(undefined);
          notify('Alterações salvas.');
        })}
      </>
    );
  return (
    <>
      <Heading title={title}>
        <Button icon={<Plus size={16} />} onClick={() => open('new')}>
          {action}
        </Button>
      </Heading>
      <div className={card}>
        <Search state={state} label={'Buscar em ' + title.toLowerCase()} archive />
        {message && (
          <p role="status" className={muted}>
            {message}
          </p>
        )}
        <Feedback
          error={list.error}
          pending={list.isLoading}
          empty={list.data?.length === 0 ? 'Nenhum registro encontrado.' : undefined}
        />
        {list.data?.slice(0, 20).map((item) => (
          <div key={item.id} {...actionableRow('Abrir ' + item.name, () => open(item))}>
            <div className="min-w-0 flex-1 basis-64 break-words">
              <strong>{item.name}</strong>
              {summary(item)}
            </div>
            {item.archived ? (
              <Button variant="secondary" size="sm" onClick={() => open(item)}>Ver e reativar</Button>
            ) : (
              <DocumentIconButton label="Editar" ariaLabel={'Editar ' + item.name} icon={Pencil} tone="edit" onClick={() => open(item)} />
            )}
          </div>
        ))}
        <Pager state={state} more={(list.data?.length ?? 0) > 20} />
      </div>
    </>
  );
}

export function SaveBar({
  archived,
  busy,
  onArchive,
  error,
}: {
  archived?: boolean;
  busy: boolean;
  onArchive?: () => void;
  error: Error | null;
}) {
  return (
    <>
      <Feedback error={error} />
      <div className={row}>
        {!archived && (
          <Button type="submit" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        )}
        {onArchive && (
          <Button
            type="button"
            disabled={busy}
            variant="secondary"
            onClick={() => {
              if (archived || window.confirm('Arquivar e manter o histórico?')) onArchive();
            }}
          >
            {archived ? 'Reativar' : 'Arquivar'}
          </Button>
        )}
      </div>
    </>
  );
}
