import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Ban, CircleCheck, CircleX, FilePenLine, FileSearch, Paperclip, Pencil, RefreshCw, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import { Button } from '@ui/components/button';
import { KebabMenu, type KebabMenuAction } from '@ui/components/KebabMenu';
import { findDocumentType, isDeclaration, isPersonalDocument } from '../../../../api/src/domains';
import type { ProposalEvidence, ProposalSource } from '../../../../api/src/services/proposalAnalysisTypes';
import { useDocumentWriteAccess } from '../../hooks/useDocumentWriteAccess';
import type { DocumentTypeInfo, VaultPerson } from '../../types';
import { Pill } from '../Pill';
import {
  fileDetail, filesOf, requirementDetails, reviewText, writeDeclarationLink,
  type RequirementCommand, type RequirementFile, type RequirementRow,
} from './requirementRows';

export const textAction = 'text-left font-medium text-brand-700 hover:underline [@media(pointer:coarse)]:py-2 dark:text-brand-300';
/** No meio de uma frase, a área de toque maior não afasta as linhas. */
export const inlineAction = textAction + ' whitespace-nowrap [@media(pointer:coarse)]:-my-2';
const quiet = 'text-xs text-slate-500 dark:text-slate-400';

/** Os arquivos que cabem na linha; os outros aparecem em "Escolher arquivo". */
const SHOWN_FILES = 3;

export const SIGNALS: Readonly<Record<RequirementRow['signal'], { label: string; icon: LucideIcon; tone: string }>> = {
  ok: { label: 'Em ordem', icon: CircleCheck, tone: 'text-emerald-700 dark:text-emerald-300' },
  check: { label: 'Conferir', icon: TriangleAlert, tone: 'text-amber-700 dark:text-amber-300' },
  missing: { label: 'Falta', icon: CircleX, tone: 'text-red-700 dark:text-red-300' },
};

/** O que a tabela pede ao painel. */
export interface RequirementHandlers {
  openEvidence: (evidence: ProposalEvidence) => void;
  previewFile: (file: RequirementFile) => void;
  chooseFiles: (row: RequirementRow) => void;
  /** Com um arquivo, troca ele; sem, anexa um novo. */
  attach: (row: RequirementRow, replaced?: RequirementFile) => void;
  sign: (row: RequirementRow) => void;
  addType: (row: RequirementRow) => void;
  edit: (row: RequirementRow) => void;
  change: (command: RequirementCommand) => void;
}

/** "p. 5", que abre o edital nessa página; o arquivo sem páginas só abre. */
export function EvidenceButton({ evidence, sources, onOpen }: {
  evidence: ProposalEvidence;
  sources: readonly ProposalSource[];
  onOpen: (evidence: ProposalEvidence) => void;
}) {
  const source = sources.find(({ id }) => id === evidence.source);
  return (
    <button type="button" className={inlineAction} title={source && 'Abrir ' + source.name}
      onClick={() => onOpen(evidence)}>
      {source?.unpaged ? 'Abrir' : 'p. ' + evidence.page}
    </button>
  );
}

/** A condição do edital e, ao abrir, o trecho de onde ela saiu. */
export function RequirementText({ row }: { row: RequirementRow }) {
  const details = requirementDetails(row);
  const evidence = row.item.source?.evidence;
  if (!evidence) return details ? <p className="text-xs text-slate-600 dark:text-slate-300">{details}</p> : null;
  return (
    <details className="group text-xs text-slate-600 dark:text-slate-300">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {details && <span className="line-clamp-3 group-open:line-clamp-none">{details}</span>}
        <span className={textAction + ' group-open:hidden'}>Ver trecho do edital</span>
        <span className={textAction + ' hidden group-open:inline'}>Ocultar trecho</span>
      </summary>
      <blockquote className="mt-1 border-l-2 border-slate-300 pl-2 dark:border-slate-600">{evidence.excerpt}</blockquote>
    </details>
  );
}

function Company({ row, files, types, people, handlers }: {
  row: RequirementRow;
  files: readonly RequirementFile[];
  types: readonly DocumentTypeInfo[] | undefined;
  people: readonly VaultPerson[];
  handlers: RequirementHandlers;
}) {
  const { item, signal, reasons, draft, reviewed } = row;
  const type = findDocumentType(types, item.type);
  const hidden = files.length - SHOWN_FILES;
  return (
    <div className="grid justify-items-start gap-0.5">
      {type && <p className={quiet}>{type.name}{type.archived ? ' (arquivado)' : ''}</p>}
      {files.slice(0, SHOWN_FILES).map((file) => (
        <div key={file.id}>
          <button type="button" className={textAction} aria-label={'Abrir ' + file.fileName} onClick={() => handlers.previewFile(file)}>
            {file.fileName}
          </button>
          <p className={quiet}>
            {[people.find(({ id }) => id === file.personId)?.name, fileDetail(file, findDocumentType(types, file.type))].filter(Boolean).join(' · ')}
          </p>
        </div>
      ))}
      {hidden > 0 && <button type="button" className={textAction + ' text-xs'} onClick={() => handlers.chooseFiles(row)}>
        e mais {hidden}
      </button>}
      {!files.length && draft && <p>{draft.title}</p>}
      {!files.length && reviewed && <p>{item.channel === 'portal' ? 'Marcada no portal' : 'Conferido sem arquivo'}</p>}
      {reasons.map((reason) => <p key={reason} className={'text-xs font-medium ' + SIGNALS[signal].tone}>{reason}</p>)}
    </div>
  );
}

function Review({ row, pending, onChange }: {
  row: RequirementRow;
  pending?: RequirementCommand;
  onChange: RequirementHandlers['change'];
}) {
  const { item, reviewed, reviewable, versions } = row;
  if (!reviewable) return null;
  // O pedido a caminho já aparece marcado: a resposta só confirma.
  const checked = pending?.action === 'review' || (pending?.action !== 'reopen' && !!reviewed);
  return (
    <label className="flex min-h-9 items-center gap-2 text-xs xl:min-h-0">
      {/* Sem `disabled` enquanto grava, para o foco não sair da caixa. */}
      <input type="checkbox" className="size-4 shrink-0 accent-brand-600" aria-label={'Conferido por você: ' + item.label}
        checked={checked} aria-busy={!!pending}
        onChange={(event) => {
          if (!pending) onChange(event.target.checked ? { action: 'review', id: item.id, versions } : { action: 'reopen', id: item.id });
        }} />
      {reviewed && checked ? reviewText(reviewed) : <span className={checked ? '' : 'xl:sr-only'}>Conferido</span>}
    </label>
  );
}

/** Uma linha por exigência: onde está no edital, o que ele pede, o que a empresa tem e o próximo passo. */
export function RequirementsTable({ label, rows, files, types, people, sources, noticeId, pending, highlighted, handlers }: {
  label: string;
  rows: readonly RequirementRow[];
  files: readonly RequirementFile[];
  types: readonly DocumentTypeInfo[] | undefined;
  people: readonly VaultPerson[];
  sources: readonly ProposalSource[];
  noticeId: number;
  /** As mudanças que ainda não voltaram do servidor. */
  pending: readonly RequirementCommand[];
  /** A exigência que o endereço pediu para mostrar. */
  highlighted?: string | null;
  handlers: RequirementHandlers;
}) {
  const navigate = useNavigate();
  const { canWrite, ownPersonIds } = useDocumentWriteAccess();
  // Os documentos da empresa são do titular; o dependente com ficha própria anexa só os pessoais dele.
  const canAttach = (type: DocumentTypeInfo | undefined) => canWrite(null) || (isPersonalDocument(type) && ownPersonIds.size > 0);

  function mainAction(row: RequirementRow, used: readonly RequirementFile[], type: DocumentTypeInfo | undefined): ReactNode {
    const { action, item } = row;
    const [file] = used;
    const button = (text: string, onClick: () => void) => (
      <Button type="button" size="sm" variant="secondary" aria-label={text + ': ' + item.label} onClick={onClick}>{text}</Button>
    );
    switch (action) {
      case 'view':
        return file && button('Ver', () => used.length > 1 ? handlers.chooseFiles(row) : handlers.previewFile(file));
      case 'replace':
        return file && canWrite(file.personId)
          && button('Substituir', () => used.length > 1 ? handlers.chooseFiles(row) : handlers.attach(row, file));
      case 'attach': return canAttach(type) && button('Anexar', () => handlers.attach(row));
      case 'choose': return button('Escolher', () => handlers.chooseFiles(row));
      case 'sign': return canWrite(null) && button('Registrar assinatura', () => handlers.sign(row));
      case 'add-type': return canWrite(null) && button('Adicionar à lista', () => handlers.addType(row));
      case 'create':
      case 'continue': {
        const text = action === 'create' ? 'Criar documento' : 'Continuar';
        return <Link to={writeDeclarationLink(row, noticeId, sources)} aria-label={text + ': ' + item.label}
          data-button-variant="secondary" data-button-size="sm" className="ui-button inline-flex items-center border">{text}</Link>;
      }
      case null: return null;
    }
  }

  function menu(row: RequirementRow, used: readonly RequirementFile[], type: DocumentTypeInfo | undefined): KebabMenuAction[] {
    const { item, action } = row;
    const [file] = used;
    const declaration = isDeclaration(type);
    // A certidão nova entra no lugar da antiga, e a declaração tem um arquivo só: nos dois casos, troca-se o que há.
    const takesAnother = declaration ? !file : type?.group !== 'CERTIDOES';
    const actions: (KebabMenuAction | false | undefined)[] = [
      { key: 'edit', label: 'Editar exigência', icon: <Pencil size={16} aria-hidden="true" />, onClick: () => handlers.edit(row) },
      item.channel !== 'portal' && action !== 'choose'
        && { key: 'choose', label: 'Escolher arquivo', icon: <FileSearch size={16} aria-hidden="true" />, onClick: () => handlers.chooseFiles(row) },
      file && used.length === 1 && action !== 'replace' && canWrite(file.personId)
        && { key: 'replace', label: 'Trocar arquivo', icon: <RefreshCw size={16} aria-hidden="true" />, onClick: () => handlers.attach(row, file) },
      type && item.channel !== 'portal' && action !== 'attach' && takesAnother && canAttach(type)
        && { key: 'attach', label: declaration ? 'Anexar arquivo pronto' : 'Anexar outro arquivo', icon: <Paperclip size={16} aria-hidden="true" />, onClick: () => handlers.attach(row) },
      file && declaration
        && { key: 'create', label: 'Criar outro documento', icon: <FilePenLine size={16} aria-hidden="true" />, onClick: () => navigate(writeDeclarationLink(row, noticeId, sources)) },
      { key: 'exclude', label: 'Não se aplica', icon: <Ban size={16} aria-hidden="true" />,
        onClick: () => handlers.change({ action: 'edit', id: item.id, fields: { scope: 'excluded' } }) },
    ];
    return actions.filter((entry): entry is KebabMenuAction => !!entry);
  }

  return (
    // No computador, uma tabela: as colunas curtas têm largura fixa e as duas de texto dividem o resto. Em tela menor, cada
    // linha vira um cartão com as mesmas células.
    <table aria-label={label} className="block w-full rounded-xl border border-slate-200 bg-white text-left text-sm xl:table xl:table-fixed xl:border-separate xl:border-spacing-0 dark:border-slate-700 dark:bg-slate-800">
      <thead className="hidden text-xs xl:table-header-group">
        <tr className="[&>th]:bg-slate-50 [&>th]:px-3 [&>th]:py-2 [&>th]:align-bottom [&>th]:font-semibold dark:[&>th]:bg-slate-900">
          <th scope="col" className="w-28 rounded-tl-xl">Item</th>
          <th scope="col">O edital exige</th>
          <th scope="col" className="w-28">Situação</th>
          <th scope="col">Você tem</th>
          <th scope="col" className="w-52 text-right">Ação</th>
          <th scope="col" className="w-28 rounded-tr-xl">Conferido por você</th>
        </tr>
      </thead>
      <tbody className="block xl:table-row-group">{rows.map((row) => {
        const { item, signal } = row;
        const type = findDocumentType(types, item.type);
        const used = filesOf(row, files);
        const { label: signalLabel, icon: Icon, tone } = SIGNALS[signal];
        const evidence = item.source?.evidence;
        return (
          <tr key={item.id} id={'requirement-' + item.id} tabIndex={-1}
            className={'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-t border-slate-100 px-3 py-3 first:border-t-0 xl:table-row dark:border-slate-700 '
              + 'xl:[&>td]:border-t xl:[&>td]:border-slate-100 xl:[&>td]:px-3 xl:[&>td]:py-2.5 xl:[&>td]:align-top dark:xl:[&>td]:border-slate-700 '
              + (highlighted === item.id ? 'bg-brand-50 dark:bg-brand-500/10' : '')}>
            <td className="col-start-1 row-start-1 min-w-0 self-center">
              <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="break-words font-medium">{item.reference || (evidence ? '—' : 'Incluída por você')}</span>
                {evidence && <EvidenceButton evidence={evidence} sources={sources} onOpen={handlers.openEvidence} />}
                {item.source?.annex && <span className={quiet}>{item.source.annex}</span>}
              </span>
            </td>
            <td className="col-start-1 row-start-2 min-w-0">
              <div className="grid justify-items-start gap-0.5 break-words">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="font-medium">{item.label}</span>
                  {item.change === 'Nova' && <Pill tone="brand">Nova</Pill>}
                </span>
                {item.officialModel && <p className="text-xs">Modelo: {item.officialModel}</p>}
                <RequirementText row={row} />
                {item.notes && <p className="text-xs">Sua observação: {item.notes}</p>}
              </div>
            </td>
            <td className="col-start-2 row-start-1 self-center justify-self-end">
              <span className={'inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold ' + tone}>
                <Icon size={18} aria-hidden="true" />{signalLabel}
              </span>
            </td>
            <td className="col-span-2 row-start-3 min-w-0 [overflow-wrap:anywhere]">
              <Company row={row} files={used} types={types} people={people} handlers={handlers} />
            </td>
            <td className="contents xl:table-cell">
              <div className="contents xl:-my-1 xl:flex xl:items-center xl:justify-end xl:gap-1 xl:whitespace-nowrap">
                <span className="col-start-1 row-start-4">{mainAction(row, used, type)}</span>
                {/* No cartão, o menu fica na beirada direita: ele abre para a esquerda. */}
                <span className="col-start-2 row-start-2 -mr-2 justify-self-end"><KebabMenu actions={menu(row, used, type)} /></span>
              </div>
            </td>
            <td className="col-start-2 row-start-4 self-center justify-self-end">
              <Review row={row} pending={pending.find((command) => 'id' in command && command.id === item.id)} onChange={handlers.change} />
            </td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}
