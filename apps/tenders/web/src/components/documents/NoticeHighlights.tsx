import { Button } from '@ui/components/button';
import type { AnalyzedNotice, ProposalEvidence, ProposalSource } from '../../../../api/src/services/proposalAnalysisTypes';
import { EvidenceButton, inlineAction } from './RequirementsTable';
import { NOTICE_KIND_NAMES, type RequirementRow } from './requirementRows';

/** O que vale para o edital inteiro fica recolhido; o resto pede uma providência antes da licitação. */
const GENERAL_KINDS: readonly AnalyzedNotice['kind'][] = ['rule', 'contract-bond'];

const card = 'grid min-w-0 content-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800';

/** O que não é documento a entregar aqui: visita, amostra, garantias, regras e o que vai junto com a proposta. */
export function NoticeHighlights({ notices, reminders, sources, onOpen, onEdit, onOpenProposal }: {
  notices: readonly AnalyzedNotice[];
  reminders: readonly RequirementRow[];
  sources: readonly ProposalSource[];
  onOpen: (evidence: ProposalEvidence) => void;
  onEdit: (row: RequirementRow) => void;
  onOpenProposal: () => void;
}) {
  const general = notices.filter(({ kind }) => GENERAL_KINDS.includes(kind));
  const urgent = notices.filter(({ kind }) => !GENERAL_KINDS.includes(kind));
  if (!notices.length && !reminders.length) return null;

  const list = (items: readonly AnalyzedNotice[]) => (
    <ul className="grid gap-1.5">{items.map((notice, index) => (
      <li key={index}>
        <strong className="font-semibold">{NOTICE_KIND_NAMES[notice.kind]}</strong> · {notice.text}{' '}
        {notice.evidence.clause && <span className="whitespace-nowrap">Item {notice.evidence.clause}, </span>}
        <EvidenceButton evidence={notice.evidence} sources={sources} onOpen={onOpen} />
      </li>
    ))}</ul>
  );
  return (
    <div className={'grid gap-3' + (notices.length && reminders.length ? ' xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : '')}>
      {notices.length > 0 && <section aria-label="Avisos do edital" className={card}>
        <h2 className="font-semibold">Avisos do edital</h2>
        {urgent.length > 0 && list(urgent)}
        {general.length > 0 && <details>
          <summary className="tenders-disclosure font-medium">Regras gerais e garantia do contrato ({general.length})</summary>
          {list(general)}
        </details>}
      </section>}
      {reminders.length > 0 && <section aria-label="Vai junto com a proposta" className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Vai junto com a proposta</h2>
          <Button type="button" size="sm" variant="secondary" onClick={onOpenProposal}>Abrir a proposta</Button>
        </div>
        <ul className="grid gap-1.5">{reminders.map((row) => {
          const { item } = row;
          return <li key={item.id}>
            {item.label} ·{' '}
            {item.reference && <span className="whitespace-nowrap">Item {item.reference}{item.source ? ', ' : ' · '}</span>}
            {item.source && <><EvidenceButton evidence={item.source.evidence} sources={sources} onOpen={onOpen} /> ·{' '}</>}
            <button type="button" className={inlineAction} aria-label={'Editar ' + item.label} onClick={() => onEdit(row)}>Editar</button>
          </li>;
        })}</ul>
      </section>}
    </div>
  );
}
