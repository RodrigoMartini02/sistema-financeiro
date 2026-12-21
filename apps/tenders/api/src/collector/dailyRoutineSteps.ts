import { brasiliaDate } from './dates';

// Etapas da rotina diária de Licitações (`npm run daily-jobs`, uma vez por dia: no
// Cron Job do Render ou na máquina própria). Parte pura: a execução fica em
// dailyRoutine.ts. A rotina de planos de Finanças não faz parte dela.

export const DAILY_JOB_STEPS = [
  'tenders-incremental',
  'tenders-sweep',
  'tenders-deadline-reminders',
  'tenders-contracts-daily',
  'tenders-federal-cycle',
  'tenders-contract-reminders',
  'tenders-contracts-repair',
  'tenders-winners-daily',
  'tenders-contracts-backfill',
  'tenders-notices-backfill',
  'tenders-municipal-history',
  'tenders-municipal-refresh',
  'tenders-federal-backfill',
  'tenders-winners-backfill',
] as const;
export type DailyJobStep = (typeof DAILY_JOB_STEPS)[number];

/** Domingo no calendário de Brasília: revisão semanal das oportunidades abertas. */
function isSundayInBrasilia(instant: Date): boolean {
  const [year, month, day] = brasiliaDate(instant).split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1)).getUTCDay() === 0;
}

/** As etapas dos vencedores (plano .plans/licitacoes-vencedores.md): só rodam com TENDERS_WINNERS_ENABLED=1. */
export const WINNERS_STEPS: ReadonlySet<DailyJobStep> = new Set(['tenders-winners-daily', 'tenders-winners-backfill']);

/** As etapas dos contratos federais (plano .plans/licitacoes-contratos-federais.md): só rodam com TENDERS_FEDERAL_ENABLED=1. */
export const FEDERAL_STEPS: ReadonlySet<DailyJobStep> = new Set(['tenders-federal-cycle', 'tenders-federal-backfill']);

/**
 * Partes da rotina, cada uma numa tarefa da fila (plano .plans/separar-contratos-pncp-e-log-das-tarefas.md): editais
 * (PNCP_DIARIA) e contratos (PNCP_CONTRATOS). Uma queda nos contratos não derruba mais a coleta de editais.
 */
export const DAILY_ROUTINE_PARTS = ['editais', 'contratos'] as const;
export type DailyRoutinePart = (typeof DAILY_ROUTINE_PARTS)[number];

/** Etapas da parte de contratos: as que gravam sob a trava de contratos (contratos, federais e vencedores). */
export const CONTRACT_STEPS: ReadonlySet<DailyJobStep> = new Set([
  'tenders-contracts-daily',
  'tenders-federal-cycle',
  'tenders-contract-reminders',
  'tenders-winners-daily',
  'tenders-contracts-repair',
  'tenders-contracts-backfill',
  'tenders-federal-backfill',
  'tenders-winners-backfill',
]);

/**
 * Atualizações e avisos têm prioridade sobre revisão semanal e cargas históricas.
 * Sem `part`, a rotina inteira (Render e uso manual); com ela, só as etapas daquela parte, na mesma ordem.
 */
export function dailyJobSteps(now: Date, recoverSweep = false, part?: DailyRoutinePart): DailyJobStep[] {
  const steps: DailyJobStep[] = [
    'tenders-incremental',
    'tenders-deadline-reminders',
    'tenders-contracts-daily',
    'tenders-federal-cycle',
    'tenders-contract-reminders',
    'tenders-winners-daily',
  ];
  if (recoverSweep || isSundayInBrasilia(now)) {
    steps.push('tenders-sweep');
  }
  steps.push('tenders-contracts-repair', 'tenders-municipal-refresh', 'tenders-municipal-history', 'tenders-notices-backfill', 'tenders-contracts-backfill', 'tenders-federal-backfill', 'tenders-winners-backfill');
  if (part === undefined) return steps;
  return steps.filter((step) => CONTRACT_STEPS.has(step) === (part === 'contratos'));
}
