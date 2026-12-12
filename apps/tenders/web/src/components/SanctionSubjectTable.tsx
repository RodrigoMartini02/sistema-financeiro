import { useState, type ReactNode } from 'react';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import type { SanctionBaseResult, SanctionRecord } from '../types';
import {
  SANCTIONS_UNAVAILABLE_LABEL,
  SANCTION_BASE_NAMES,
  SANCTION_STATUS_LABELS,
  SANCTION_STATUS_TONES,
  checkedAtText,
  recordDetailLines,
  recordTitle,
  recordsToggleText,
  summarizeSanctionBases,
} from '../utils/sanctions';
import { CompactTable } from './ListView';
import { Pill } from './Pill';

function SanctionRecordItem({ record, base }: { record: SanctionRecord; base: SanctionBaseResult['base'] }) {
  const lines = recordDetailLines(record, base);
  return (
    <li className="rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-600 dark:bg-slate-800">
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill tone={record.inForce ? 'danger' : 'warning'}>{record.inForce ? 'Em vigor' : 'Encerrado'}</Pill>
        <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{recordTitle(record)}</span>
      </div>
      {lines.length > 0 && (
        <ul className="mt-1 grid gap-0.5 text-[11.5px] text-slate-600 dark:text-slate-300">
          {lines.map((line, index) => (
            <li key={`${index}-${line}`} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

interface SanctionSubjectTableProps {
  title: string;
  /** Linhas de contexto abaixo do título (o CNPJ da empresa, os papéis da pessoa). */
  context?: readonly string[];
  bases: readonly SanctionBaseResult[];
  staleDays: number;
  /** Há chave do portal: sem ela, a consulta fica indisponível. */
  available: boolean;
  /** Esta consulta está em andamento. */
  checking: boolean;
  /** Outra consulta está em andamento (ou a do "Consultar todos"): o botão espera. */
  busy: boolean;
  /** O que mostrar no lugar das bases e do botão quando o assunto não pode ser consultado (conta sem CNPJ). */
  blockedText?: string | null;
  /** Bloco antes das bases (a situação cadastral da empresa na Receita). */
  extra?: ReactNode;
  /** O erro ou o aviso da última consulta deste assunto. */
  note?: string | null;
  onCheck: () => void;
}

export function SanctionSubjectTable({
  title,
  context = [],
  bases,
  staleDays,
  available,
  checking,
  busy,
  blockedText = null,
  extra,
  note = null,
  onCheck,
}: SanctionSubjectTableProps) {
  const [selectedBase, setSelectedBase] = useState<SanctionBaseResult['base'] | null>(null);
  const selected = bases.find((result) => result.base === selectedBase && result.records.length > 0);
  const summary = summarizeSanctionBases(bases);
  const badge = !available && summary.tone === 'muted' ? { label: SANCTIONS_UNAVAILABLE_LABEL, tone: 'muted' as const } : summary;
  return (
    <section className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words text-sm font-medium">{title}</h3>
            {blockedText === null && <Pill tone={badge.tone}>{badge.label}</Pill>}
          </div>
          {context.map((line) => <p key={line} className="break-words text-xs text-slate-500 dark:text-slate-400">{line}</p>)}
        </div>
        <div className="flex flex-wrap gap-2">
          {extra}
          {blockedText === null && <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onCheck}
            disabled={!available || busy || checking}
            aria-busy={checking}
            title={available ? undefined : 'A consulta de sanções está indisponível no momento'}
            icon={<RefreshCw size={14} className={checking ? 'animate-spin' : ''} aria-hidden="true" />}
          >
            {checking ? 'Consultando…' : 'Consultar agora'}
          </Button>}
        </div>
      </div>
      {blockedText === null ? <CompactTable
        items={bases}
        getKey={(result) => result.base}
        label={'Sanções de ' + title}
        rowAction={{
          enabled: (result) => result.records.length > 0,
          label: (result) => SANCTION_BASE_NAMES[result.base].name + ', ' + recordsToggleText(result.records.length),
          run: (result, row) => {
            row.focus({ preventScroll: true });
            setSelectedBase(result.base);
          },
        }}
        columns={[
          { key: 'base', label: 'Base', render: (result) => (
            <>
              <div>{SANCTION_BASE_NAMES[result.base].name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{SANCTION_BASE_NAMES[result.base].fullName}</div>
            </>
          ) },
          { key: 'status', label: 'Situação', render: (result) => (
            <Pill tone={SANCTION_STATUS_TONES[result.status]}>{SANCTION_STATUS_LABELS[result.status]}</Pill>
          ) },
          { key: 'checkedAt', label: 'Última consulta', render: (result) => (
            <span className={result.stale ? 'text-amber-700 dark:text-amber-300' : undefined}>{checkedAtText(result, staleDays)}</span>
          ) },
          { key: 'records', label: 'Registros', render: (result) => (
            result.records.length > 0 ? <span className="inline-flex items-center gap-1">
              {result.records.length}{result.truncated ? '+' : ''}
              <ChevronRight size={14} aria-hidden="true" />
            </span> : result.truncated ? 'Confira a certidão oficial' : '—'
          ) },
        ]}
      /> : <p className="text-xs text-slate-500 dark:text-slate-400">{blockedText}</p>}
      {note && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{note}</p>}
      {selected && (
        <Dialog open size="card" title={SANCTION_BASE_NAMES[selected.base].name + ' · ' + title} onClose={() => setSelectedBase(null)}>
          <ul className="grid gap-2">
            {selected.records.map((record, index) => (
              <SanctionRecordItem key={index} record={record} base={selected.base} />
            ))}
          </ul>
          {selected.truncated && <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            O cadastro tem mais registros do que os mostrados aqui. Confira a certidão oficial.
          </p>}
        </Dialog>
      )}
    </section>
  );
}
