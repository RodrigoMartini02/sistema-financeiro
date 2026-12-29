import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { ChevronDown, FilePenLine, Paperclip, Plus, SlidersHorizontal } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { Z_DROPDOWN } from '@ui/components/zIndex';
import { documentGroup, type DocumentGroup } from '../../../../api/src/domains';
import type { ProposalNoticeOption } from '../../../../api/src/services/proposalAnalysisTypes';
import { useDocumentTypes } from '../../hooks/useDocumentTypes';
import { useDocumentWriteAccess } from '../../hooks/useDocumentWriteAccess';
import { useVaultDocuments } from '../../hooks/useVault';
import { qualificationCategories } from '../../utils/vault';

/** As abas com a barra única. A Proposta de preços tem o fluxo próprio dela. */
export type ToolbarGroup = Exclude<DocumentGroup, 'proposta'>;

/** O limite de `q` na API (documentStudio.ts): um texto maior seria recusado. */
const MAX_SEARCH_LENGTH = 150;

/** Os filtros do painel, que só valem para os documentos do editor. */
const EDITOR_FILTERS = ['type', 'status', 'from', 'to'] as const;

// Os painéis abrem logo abaixo da barra, encostados à direita dela, onde ficam os botões. No celular, ocupam a largura toda.
const dropdownPanel = `absolute right-0 top-full mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900 ${Z_DROPDOWN}`;

/** Painel aberto por um botão da barra: fecha ao clicar fora, ao sair com o Tab e com o Esc, que devolve o foco ao botão. */
function useDropdown() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      buttonRef.current?.focus();
      setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const closeOnLeave = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  };
  return { open, setOpen, containerRef, buttonRef, closeOnLeave };
}

/** "012/2026 · Prefeitura de Campinas". */
function noticeName(notice: ProposalNoticeOption): string {
  return [notice.number ?? notice.id, notice.agency].filter(Boolean).join(' · ');
}

export function NoticeSelect({ notices, noticeId, onChange, className }: {
  notices: readonly ProposalNoticeOption[];
  noticeId?: number;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <Select aria-label="Edital" className={className} value={noticeId ?? ''} onChange={(event) => onChange(event.target.value)}>
      <option value="">Todos os editais</option>
      {noticeId && !notices.some(({ id }) => id === noticeId) && <option value={noticeId}>Edital {noticeId}</option>}
      {notices.map((notice) => <option key={notice.id} value={notice.id}>{noticeName(notice)}</option>)}
    </Select>
  );
}

function EditorFilters({ group, filters, onFilter, onClear }: {
  group: ToolbarGroup;
  filters: Readonly<Record<string, string>>;
  onFilter: (field: string, value: string) => void;
  onClear: () => void;
}) {
  const types = useDocumentTypes();
  const { open, setOpen, containerRef, buttonRef, closeOnLeave } = useDropdown();
  const firstFieldRef = useRef<HTMLSelectElement>(null);
  const active = EDITOR_FILTERS.filter((field) => filters[field]).length;

  useEffect(() => {
    if (open) firstFieldRef.current?.focus();
  }, [open]);

  return (
    <div ref={containerRef} onBlur={closeOnLeave}>
      <Button ref={buttonRef} type="button" variant="secondary" size="sm" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen((value) => !value)} icon={<SlidersHorizontal size={15} aria-hidden="true" />}>
        Filtros{active > 0 ? ` (${active})` : ''}
      </Button>
      {open && (
        <div role="dialog" aria-label="Filtros dos documentos do editor" className={`${dropdownPanel} grid gap-3 p-4 text-sm sm:w-96`}>
          <p className="text-xs text-slate-500 dark:text-slate-400">Valem só para os documentos do editor.</p>
          <label className="grid gap-1 font-medium">
            Tipo
            <Select ref={firstFieldRef} value={filters.type ?? ''} onChange={(event) => onFilter('type', event.target.value)}>
              <option value="">Todos</option>
              {types?.filter((type) => documentGroup(type) === group && (!type.archived || type.id === filters.type))
                .map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
            </Select>
          </label>
          <label className="grid gap-1 font-medium">
            Situação
            <Select value={filters.status ?? ''} onChange={(event) => onFilter('status', event.target.value)}>
              <option value="">Todas</option>
              <option value="draft">Rascunho</option>
              <option value="final">Finalizado</option>
            </Select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0 font-medium">
              De
              <Input type="date" className="mt-1" value={filters.from ?? ''} onChange={(event) => onFilter('from', event.target.value)} />
            </label>
            <label className="min-w-0 font-medium">
              Até
              <Input type="date" className="mt-1" value={filters.to ?? ''} onChange={(event) => onFilter('to', event.target.value)} />
            </label>
          </div>
          {active > 0 && (
            <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => {
              firstFieldRef.current?.focus();
              onClear();
            }}>
              Limpar filtros
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function AddDeclarationMenu({ attachDisabled, onWrite, onAttach }: {
  attachDisabled: boolean;
  onWrite: () => void;
  onAttach: () => void;
}) {
  const { open, setOpen, containerRef, buttonRef, closeOnLeave } = useDropdown();
  const menuRef = useRef<HTMLDivElement>(null);
  const options = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];

  useEffect(() => {
    if (open) options()[0]?.focus();
  }, [open]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = options();
    const index = items.findIndex((item) => item === document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  }

  /** O foco volta ao botão antes de o diálogo abrir, e é para lá que o diálogo o devolve ao fechar. */
  function choose(action: () => void) {
    buttonRef.current?.focus({ preventScroll: true });
    setOpen(false);
    action();
  }

  const itemClass = 'tenders-menu-item flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-slate-700 transition hover:bg-slate-50 focus-visible:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800';
  return (
    <div ref={containerRef} onBlur={closeOnLeave}>
      <Button ref={buttonRef} type="button" size="sm" aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen((value) => !value)} icon={<Plus size={16} aria-hidden="true" />}>
        Adicionar
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {open && (
        <div ref={menuRef} role="menu" aria-label="Adicionar declaração" onKeyDown={handleKeyDown}
          className={`${dropdownPanel} overflow-hidden py-1 sm:w-56`}>
          <button type="button" role="menuitem" tabIndex={-1} className={itemClass} onClick={() => choose(onWrite)}>
            <FilePenLine size={16} aria-hidden="true" /> Redigir no editor
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className={itemClass} disabled={attachDisabled}
            onClick={() => choose(onAttach)}>
            <Paperclip size={16} aria-hidden="true" /> Anexar arquivo
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * A barra única de Declarações e Habilitação. O edital vale para a aba toda, a busca filtra os documentos do editor e o
 * acervo, o Grupo só o acervo e os Filtros só o editor.
 */
export function DocumentsToolbar({
  show = 'all', group, notices, noticeId, onNotice, filters, onFilter, onClearFilters, category, onCategory, hasEditorDocuments, onWrite, onAttach,
}: {
  /** Com um edital escolhido, ele fica no topo e o resto da barra acompanha os documentos da empresa, mais abaixo. */
  show?: 'all' | 'notice' | 'documents';
  group: ToolbarGroup;
  notices: readonly ProposalNoticeOption[];
  noticeId?: number;
  onNotice: (id: string) => void;
  /** `q` é a busca; os demais são os do painel Filtros. */
  filters: Readonly<Record<string, string>>;
  onFilter: (field: string, value: string) => void;
  onClearFilters: () => void;
  category: string;
  onCategory: (category: string) => void;
  /** Sem documentos do editor na aba, Filtros não teria o que filtrar e não aparece. */
  hasEditorDocuments: boolean;
  onWrite: () => void;
  onAttach: () => void;
}) {
  const types = useDocumentTypes();
  const documents = useVaultDocuments();
  const { canWrite, ownPersonIds } = useDocumentWriteAccess();
  const declarations = group === 'declaracoes';
  // Os documentos da empresa são do titular; na habilitação, o dependente com ficha própria anexa os dele (task F).
  const canAttach = canWrite(null) || (!declarations && ownPersonIds.size > 0);
  const storageAvailable = documents.data?.storageAvailable === true;
  const searchLabel = declarations ? 'Buscar declaração' : 'Buscar documento';
  const notice = notices.find(({ id }) => id === noticeId);

  return (
    <div className="relative flex flex-wrap items-center gap-2">
      {/* O edital encolhe até 13rem antes de a barra quebrar a linha; o nome cortado aparece inteiro na dica. */}
      {show !== 'documents' && (
        <div className={'w-full min-w-0 sm:flex-[1_1_13rem] ' + (show === 'notice' ? 'sm:max-w-xl' : 'sm:max-w-80')}
          title={notice && noticeName(notice)}>
          <NoticeSelect className="text-ellipsis" notices={notices} noticeId={noticeId} onChange={onNotice} />
        </div>
      )}
      {show !== 'notice' && <>
        <div className="min-w-48 flex-[3]">
          <Input type="search" aria-label={searchLabel} placeholder={searchLabel} maxLength={MAX_SEARCH_LENGTH}
            value={filters.q ?? ''} onChange={(event) => onFilter('q', event.target.value)} />
        </div>
        {!declarations && (
          <div className="flex-auto sm:flex-none">
            <Select aria-label="Grupo" className="sm:w-auto" value={category} onChange={(event) => onCategory(event.target.value)}>
              <option value="">Todos os grupos</option>
              {qualificationCategories(documents.data?.items, types).map((name) => <option key={name} value={name}>{name}</option>)}
            </Select>
          </div>
        )}
        <div className="ml-auto flex flex-wrap justify-end gap-2 empty:hidden">
          {hasEditorDocuments && <EditorFilters group={group} filters={filters} onFilter={onFilter} onClear={onClearFilters} />}
          {declarations && canAttach && (
            <AddDeclarationMenu onWrite={onWrite} onAttach={onAttach}
              attachDisabled={!storageAvailable || !types?.some((type) => type.page === 'declaracoes' && !type.archived)} />
          )}
          {declarations && !canAttach && (
            <Button type="button" size="sm" icon={<Plus size={16} aria-hidden="true" />} onClick={onWrite}>Redigir declaração</Button>
          )}
          {!declarations && canAttach && (
            <Button type="button" size="sm" icon={<Plus size={16} aria-hidden="true" />} disabled={!storageAvailable} onClick={onAttach}>
              Adicionar documento
            </Button>
          )}
        </div>
      </>}
    </div>
  );
}
