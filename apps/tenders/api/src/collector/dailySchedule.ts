import { and, desc, eq, sql } from 'drizzle-orm';
import { tenderCollectionRuns } from '../db/schema';
import type { TendersDb } from './database';
import { addCalendarDays, brasiliaDate, brasiliaDateTime } from './dates';
import { DAILY_JOB_STEPS, DAILY_ROUTINE_PARTS, dailyJobSteps, type DailyJobStep, type DailyRoutinePart } from './dailyRoutineSteps';
import { COLLECTOR_LOCK_KEYS } from './repository';

const OPERATION = 'scheduled-daily';
const START_GRACE_MS = 5 * 60_000;
const ABANDONED_AFTER_MS = 12 * 60 * 60_000;
export const SCHEDULE_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export const DAILY_JOBS_USAGE = `Uso: daily-jobs [--scheduled-at HH:mm | --parte ${DAILY_ROUTINE_PARTS.join('|')}]`;

/** Argumentos do daily-jobs: nenhum (rotina inteira), o horário agendado ou uma parte (fila do PC). */
export function parseDailyJobsArgs(args: readonly string[]): { scheduleTime?: string; part?: DailyRoutinePart } {
  const [flag, value, ...extra] = args;
  if (flag === undefined) return {};
  if (value === undefined || extra.length > 0) throw new Error(DAILY_JOBS_USAGE);
  if (flag === '--scheduled-at' && SCHEDULE_TIME_PATTERN.test(value)) return { scheduleTime: value };
  const part = DAILY_ROUTINE_PARTS.find((candidate) => candidate === value);
  if (flag === '--parte' && part) return { part };
  throw new Error(DAILY_JOBS_USAGE);
}

export function latestDailySlot(now: Date, time: string): string {
  if (!SCHEDULE_TIME_PATTERN.test(time)) throw new Error('Horário da coleta inválido.');
  const today = brasiliaDate(now);
  const date = brasiliaDateTime(now) >= `${today}T${time}:00` ? today : addCalendarDays(today, -1);
  return `${date}T${time}:00-03:00`;
}

const columns = {
  id: tenderCollectionRuns.id,
  status: tenderCollectionRuns.status,
  startedAt: tenderCollectionRuns.startedAt,
  details: tenderCollectionRuns.details,
};
const scheduledRun = and(eq(tenderCollectionRuns.type, 'MANUAL'), sql`${tenderCollectionRuns.details}->>'operation' = ${OPERATION}`);
type StoredRun = Pick<typeof tenderCollectionRuns.$inferSelect, keyof typeof columns>;

function scheduleOf(row: StoredRun) {
  const { scheduledAt, scheduleTime, completedSteps, recoverSweep } = row.details;
  if (typeof scheduledAt !== 'string' || !Number.isFinite(Date.parse(scheduledAt)) ||
    typeof scheduleTime !== 'string' || !SCHEDULE_TIME_PATTERN.test(scheduleTime)) return null;
  return {
    id: row.id, status: row.status, startedAt: row.startedAt, scheduledAt, scheduleTime, recoverSweep: recoverSweep === true,
    completedSteps: DAILY_JOB_STEPS.filter((step) => Array.isArray(completedSteps) && completedSteps.includes(step)),
  };
}

async function latestRun(db: TendersDb) {
  const [row] = await db.select(columns).from(tenderCollectionRuns).where(scheduledRun)
    .orderBy(desc(tenderCollectionRuns.id)).limit(1);
  return row ? scheduleOf(row) : null;
}

export async function prepareDailySlot(db: TendersDb, now: Date, scheduleTime: string) {
  const scheduledAt = latestDailySlot(now, scheduleTime);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${COLLECTOR_LOCK_KEYS.dailySchedule})`);
    const previous = await latestRun(tx);
    if (previous?.status === 'EXECUTANDO') return previous;
    if (previous && Date.parse(previous.scheduledAt) >= Date.parse(scheduledAt)) {
      return previous.status === 'SUCESSO' ? null : previous;
    }
    // O incremental e os contratos recuperam janelas ausentes pelos checkpoints. Conservar a varredura semanal pendente.
    const slotDate = scheduledAt.slice(0, 10);
    const sunday = addCalendarDays(slotDate, -new Date(`${slotDate}T00:00:00Z`).getUTCDay());
    const recoverSweep = previous !== null && (
      sunday > previous.scheduledAt.slice(0, 10) || (
        (previous.recoverSweep || dailyJobSteps(new Date(previous.scheduledAt)).includes('tenders-sweep')) &&
        !previous.completedSteps.includes('tenders-sweep')
      )
    );
    const [row] = await tx.insert(tenderCollectionRuns).values({
      type: 'MANUAL', status: 'PARCIAL', details: { operation: OPERATION, scheduledAt, scheduleTime, recoverSweep, completedSteps: [] },
    }).returning(columns);
    if (!row) throw new Error('Não foi possível registrar a rodada diária.');
    return scheduleOf(row);
  });
}

export type ScheduledDailyRun = NonNullable<Awaited<ReturnType<typeof prepareDailySlot>>>;

export async function readDailySlot(db: TendersDb, id: number) {
  const [row] = await db.select(columns).from(tenderCollectionRuns).where(and(scheduledRun, eq(tenderCollectionRuns.id, id)));
  return row ? scheduleOf(row) : null;
}

export async function saveDailyProgress(
  db: TendersDb, id: number, status: 'EXECUTANDO' | 'PARCIAL' | 'SUCESSO', completedSteps: DailyJobStep[], begin = false,
): Promise<void> {
  await db.update(tenderCollectionRuns).set({
    status,
    ...(begin ? { startedAt: sql`now()` } : {}),
    finishedAt: status === 'EXECUTANDO' ? null : sql`now()`,
    details: sql`jsonb_set(${tenderCollectionRuns.details}, '{completedSteps}', ${JSON.stringify(completedSteps)}::jsonb)`,
  }).where(and(scheduledRun, eq(tenderCollectionRuns.id, id)));
}

export async function readDailyDelay(db: TendersDb, now: Date): Promise<{ scheduledAt: string } | null> {
  const previous = await latestRun(db);
  if (!previous) return null;
  const latest = latestDailySlot(now, previous.scheduleTime);
  if (now.getTime() - Date.parse(latest) >= START_GRACE_MS && Date.parse(latest) > Date.parse(previous.scheduledAt)) {
    return { scheduledAt: latest };
  }
  if ((previous.status !== 'EXECUTANDO' && previous.status !== 'SUCESSO' &&
    now.getTime() - Date.parse(previous.scheduledAt) >= START_GRACE_MS) ||
    (previous.status === 'EXECUTANDO' && now.getTime() - Date.parse(previous.startedAt) >= ABANDONED_AFTER_MS)) {
    return { scheduledAt: previous.scheduledAt };
  }
  return null;
}
