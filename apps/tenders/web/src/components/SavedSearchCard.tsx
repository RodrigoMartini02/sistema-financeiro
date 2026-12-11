import { Copy, Pencil, Trash2 } from 'lucide-react';
import { KebabMenu } from '@ui/components/KebabMenu';
import { ToggleRow } from '@ui/components/form';
import type { DomainLookups } from '../hooks/useDomainLists';
import { usePatchSavedSearch } from '../hooks/useSavedSearchMutations';
import type { SavedSearch } from '../types';
import { criteriaSummary } from '../utils/savedSearchForm';
import { SEARCH_URL_PARAMS } from '../utils/searchFilters';
import { ListCard, ListCardLine } from './ListCard';
import { Pill } from './Pill';

interface SavedSearchCardProps {
  search: SavedSearch;
  lookups: DomainLookups;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/** Busca salva: critérios, abertos agora, interruptores e ações (escopo, seção 9.4). */
export function SavedSearchCard({ search, lookups, onEdit, onDuplicate, onDelete }: SavedSearchCardProps) {
  const patch = usePatchSavedSearch();
  // Enquanto a API grava, o interruptor já mostra a escolha.
  const pending = patch.isPending ? patch.variables?.changes : undefined;
  const active = pending?.active ?? search.active;
  const notify = pending?.notify ?? search.notify;
  const resultsLink = `/buscar?${SEARCH_URL_PARAMS.savedSearch}=${search.id}`;
  const summary = criteriaSummary(search, lookups);

  return (
    <ListCard
      action={{ to: resultsLink, label: `Ver editais de ${search.name}` }}
      muted={!active}
      title={
        <>
          <span className="break-words">{search.name}</span>
          {!active && (
            <span className="ml-2 align-middle">
              <Pill tone="muted">Pausada</Pill>
            </span>
          )}
        </>
      }
      topAction={
        <KebabMenu
          actions={[
            { key: 'edit', label: 'Editar', icon: <Pencil size={15} />, onClick: onEdit },
            { key: 'duplicate', label: 'Duplicar', icon: <Copy size={15} />, onClick: onDuplicate },
            { key: 'delete', label: 'Excluir', icon: <Trash2 size={15} />, onClick: onDelete, tone: 'danger' },
          ]}
        />
      }
      context={summary.map((line) => (
        <ListCardLine key={line} lines="all">
          {line}
        </ListCardLine>
      ))}
      metrics={[{ label: search.openCount === 1 ? 'Edital aberto' : 'Editais abertos', value: search.openCount.toLocaleString('pt-BR') }]}
      footer={
        <div className="grid grid-cols-1 gap-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ToggleRow
              label="Ativa"
              description={active ? 'Conta no Dashboard e nas notificações.' : 'Pausada: fora do Dashboard e sem avisos.'}
              checked={active}
              disabled={patch.isPending}
              onChange={() => patch.mutate({ id: search.id, changes: { active: !active } })}
            />
            <ToggleRow
              label="Notificar"
              description={notify ? 'Avisa no sino quando aparece edital novo.' : 'Sem avisos no sino.'}
              checked={notify}
              disabled={patch.isPending}
              onChange={() => patch.mutate({ id: search.id, changes: { notify: !notify } })}
            />
          </div>
          {patch.error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {patch.error.message}
            </p>
          )}
        </div>
      }
    />
  );
}
