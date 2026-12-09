import { and, asc, eq, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { accounts, bankConnections, bankSyncEvents, bankTransactions, users } from '../db/schema';
import type { BankConnection, BankSyncEvent, BankTransaction } from '../db/schema';
import { isUniqueViolation } from '../utils/dbErrors';
import { blockedAccessMessage } from '../utils/authMessages';
import { addDaysToIsoDate } from '../utils/date';
import {
  connectionStatus, getPersonalItem, normalizeBankTransaction, PluggyApiError, pluggyCpf,
  pluggySettings, readBankTransactions, type PluggyTransaction,
} from './pluggy';
import { autoReconcileMovement, type BankingTransaction } from './bankReconciliation';
import { getRequesterPlanStatus, isPlanAccessActive } from './plan-lifecycle';

const WORK_INTERVAL = 15_000;
const DAY = 86_400_000;

function connectionScope(connection: BankConnection) {
  return and(
    eq(bankConnections.id, connection.id), eq(bankConnections.ownerId, connection.ownerId),
    eq(bankConnections.accountId, connection.accountId), eq(bankConnections.itemId, connection.itemId),
  );
}

export function enqueueBankEvent(
  executor: BankingTransaction | typeof db, event: typeof bankSyncEvents.$inferInsert,
) {
  return executor.insert(bankSyncEvents).values(event).onConflictDoNothing();
}

async function reconcileSafely(tx: BankingTransaction, connection: BankConnection, row: BankTransaction) {
  try {
    await tx.transaction((savepoint) => autoReconcileMovement(savepoint, connection, row));
  } catch (error) {
    // Two connected banks can see a possible match for the same local entry.
    if (!isUniqueViolation(error)) throw error;
    await tx.update(bankTransactions).set({ needsRecheck: true })
      .where(and(eq(bankTransactions.connectionId, connection.id), eq(bankTransactions.id, row.id)));
  }
}

export async function mergeBankPage(
  tx: BankingTransaction, connection: BankConnection, cpf: string | null, transactions: PluggyTransaction[],
) {
  const page = transactions.map((item) => normalizeBankTransaction(item, cpf))
    .filter((item): item is NonNullable<typeof item> => item !== null);
  if (page.length === 0) return;
  const providerIds = page.flatMap((item) => item.providerId ? [item.providerId] : []);
  const dates = [...new Set(page.map((item) => item.date))];
  const existing = await tx.select().from(bankTransactions).where(and(
    eq(bankTransactions.connectionId, connection.id),
    or(
      inArray(bankTransactions.externalId, page.map((item) => item.externalId)),
      providerIds.length ? inArray(bankTransactions.providerId, providerIds) : undefined,
      and(ne(bankTransactions.itemId, connection.itemId), inArray(bankTransactions.date, dates)),
    ),
  ));
  const knownIds = new Map(existing.map((row) => [row.externalId, row]));
  const merged = new Set<number>();
  const newRows: (typeof bankTransactions.$inferInsert)[] = [];
  for (const item of page) {
    const sameId = knownIds.get(item.externalId);
    const realIdMatches = item.providerId ? existing.filter((row) =>
      row.providerId === item.providerId && row.itemId !== connection.itemId && row.direction === item.direction,
    ) : [];
    const previous = sameId ?? (realIdMatches.length === 1 && !merged.has(realIdMatches[0]!.id) ? realIdMatches[0] : undefined);
    if (!previous && item.date < connection.startDate) continue;
    if (previous) {
      if (previous.itemId === connection.itemId && previous.description === item.description
        && previous.date === item.date && previous.amount === item.amount && previous.bankStatus === item.bankStatus
        && previous.direction === item.direction && previous.kind === item.kind && previous.method === item.method
        && previous.providerId === item.providerId) continue;
      const financialChange = previous.date !== item.date || previous.amount !== item.amount
        || previous.direction !== item.direction || previous.kind !== item.kind || item.bankStatus !== 'posted';
      const needsRecheck = previous.needsRecheck
        || ((previous.resolution !== 'review' || previous.bankStatus === 'removed') && financialChange);
      const [updated] = await tx.update(bankTransactions).set({ ...item, itemId: connection.itemId, needsRecheck })
        .where(and(eq(bankTransactions.connectionId, connection.id), eq(bankTransactions.id, previous.id))).returning();
      merged.add(previous.id);
      if (updated && (connection.autoReconcile || item.kind === 'own_transfer') && item.date >= connection.startDate) {
        await reconcileSafely(tx, connection, updated);
      }
      continue;
    }
    const possibleDuplicate = realIdMatches.length > 0 || existing.some((row) =>
      row.itemId !== connection.itemId && row.date === item.date && row.direction === item.direction
      && row.amount === item.amount,
    );
    const resolution = item.bankStatus === 'posted' && item.kind === 'own_transfer' && !possibleDuplicate ? 'transfer' : 'review';
    newRows.push({
      ...item, connectionId: connection.id, itemId: connection.itemId, needsRecheck: possibleDuplicate, resolution,
    });
  }
  if (newRows.length) {
    const inserted = await tx.insert(bankTransactions).values(newRows).onConflictDoNothing().returning();
    if (connection.autoReconcile) {
      for (const row of inserted) await reconcileSafely(tx, connection, row);
    }
  }
}

async function reconcileEvent(tx: BankingTransaction, connection: BankConnection, event: BankSyncEvent, cpf: string | null) {
  let item;
  try {
    item = await getPersonalItem(connection.itemId);
  } catch (error) {
    if (!(error instanceof PluggyApiError) || error.status !== 404) throw error;
    await tx.update(bankConnections).set({ status: 'action_required', autoReconcile: false }).where(connectionScope(connection));
    return true;
  }
  const status = connectionStatus(item);
  await tx.update(bankConnections).set({
    status, consentExpiresAt: item.consentExpiresAt ?? null,
    ...(status === 'action_required' ? { autoReconcile: false } : {}),
  }).where(connectionScope(connection));
  if (status !== 'active') {
    // Keep the last good statement when the provider temporarily returns no data.
    return status === 'action_required' || event.type === 'status';
  }
  if (event.type === 'status') return true;

  const removed = new Set(event.type === 'deleted' ? event.transactionIds ?? [] : []);
  const filters: Record<string, string>[] = [];
  if (event.type === 'snapshot') {
    filters.push({ dateFrom: addDaysToIsoDate(connection.startDate, -1) });
  } else if (event.type === 'created' && event.createdFrom) {
    filters.push({ createdAtFrom: new Date(event.createdFrom).toISOString() });
  } else if (event.transactionIds) {
    for (let from = 0; from < event.transactionIds.length; from += 500) {
      filters.push({ ids: event.transactionIds.slice(from, from + 500).join(',') });
    }
  }
  for (const query of filters) {
    for await (const page of readBankTransactions(connection.bankAccountId, query)) {
      for (const row of page) removed.delete(row.id);
      await mergeBankPage(tx, connection, cpf, page);
    }
  }
  if (removed.size) {
    await tx.update(bankTransactions).set({
      bankStatus: 'removed',
      needsRecheck: sql`${bankTransactions.needsRecheck} OR ${bankTransactions.resolution} <> 'review'`,
    }).where(and(
      eq(bankTransactions.connectionId, connection.id), eq(bankTransactions.itemId, connection.itemId),
      inArray(bankTransactions.externalId, [...removed]),
    ));
  }
  await tx.update(bankConnections).set({ lastSyncAt: new Date().toISOString() }).where(connectionScope(connection));
  return true;
}

async function processEvent(ownerId: number, premiumFeatures: boolean) {
  return db.transaction(async (tx) => {
    const [event] = await tx.select({ event: bankSyncEvents }).from(bankSyncEvents).innerJoin(
      bankConnections, eq(bankConnections.id, bankSyncEvents.connectionId),
    ).where(and(
      eq(bankConnections.ownerId, ownerId), isNull(bankSyncEvents.completedAt), lte(bankSyncEvents.runAfter, sql`now()`),
    )).orderBy(asc(bankSyncEvents.runAfter), asc(bankSyncEvents.eventId))
      .limit(1).for('update', { of: bankSyncEvents, skipLocked: true }).then((rows) => rows.map((row) => row.event));
    if (!event) return false;
    const scope = and(eq(bankSyncEvents.connectionId, event.connectionId), eq(bankSyncEvents.eventId, event.eventId));
    const [context] = await tx.select({
      connection: bankConnections, cpf: users.document, userStatus: users.status, userType: users.type,
    })
      .from(bankConnections)
      .innerJoin(users, eq(users.id, bankConnections.ownerId))
      .innerJoin(accounts, and(eq(accounts.id, bankConnections.accountId), eq(accounts.userId, bankConnections.ownerId)))
      .where(and(
        eq(bankConnections.id, event.connectionId), eq(bankConnections.ownerId, ownerId),
        eq(accounts.type, 'pessoal'), eq(accounts.active, true),
        premiumFeatures ? undefined : eq(accounts.isDefault, true),
      )).for('update', { of: bankConnections });
    const connection = context?.connection;
    let complete = true;
    const attempts = event.attempts + 1;
    const maxAttempts = 8;
    if (context && connection && connection.itemId === event.itemId && connection.status !== 'paused'
        && (context.userType === 'titular' || context.userType === 'admin')
        && !blockedAccessMessage(context.userStatus ?? 'ativo')) {
      try {
        complete = await tx.transaction((savepoint) => reconcileEvent(savepoint, connection, event, pluggyCpf(context.cpf)));
      } catch {
        complete = false;
        await tx.update(bankConnections).set({ status: 'error' }).where(connectionScope(connection));
        console.warn('[banking] Falha ao processar sincronização', { connectionId: connection.id, attempts });
      }
    }
    if (!complete && attempts >= maxAttempts && connection) {
      await tx.update(bankConnections).set({ status: 'error' }).where(connectionScope(connection));
    }
    await tx.update(bankSyncEvents).set({
      attempts,
      ...(complete || attempts >= maxAttempts
        ? { completedAt: new Date().toISOString() }
        : { runAfter: new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000).toISOString() }),
    }).where(scope);
    return true;
  });
}

let workerRunning = false;
let lastMaintenanceDay = '';

export async function runBankSync() {
  const settings = pluggySettings();
  if (!settings || workerRunning) return;
  workerRunning = true;
  try {
    const plan = await getRequesterPlanStatus(settings.ownerId);
    if (!plan || !isPlanAccessActive(plan.status)) return;
    const today = new Date().toISOString().slice(0, 10);
    if (today !== lastMaintenanceDay) {
      const connections = await db.select({ id: bankConnections.id, itemId: bankConnections.itemId })
        .from(bankConnections).where(and(
          eq(bankConnections.ownerId, settings.ownerId), ne(bankConnections.status, 'paused'),
        ));
      for (const connection of connections) {
        await enqueueBankEvent(db, {
          connectionId: connection.id, eventId: 'daily:' + today + ':' + connection.itemId,
          itemId: connection.itemId, type: 'created', createdFrom: new Date(Date.now() - 3 * DAY).toISOString(),
        });
      }
      const ownedConnections = db.select({ id: bankConnections.id }).from(bankConnections)
        .where(eq(bankConnections.ownerId, settings.ownerId));
      await db.delete(bankSyncEvents).where(and(
        inArray(bankSyncEvents.connectionId, ownedConnections),
        lte(bankSyncEvents.completedAt, new Date(Date.now() - 30 * DAY).toISOString()),
      ));
      lastMaintenanceDay = today;
    }
    for (let processed = 0; processed < 10; processed += 1) {
      if (!(await processEvent(settings.ownerId, plan.premiumFeatures))) break;
    }
  } catch {
    console.warn('[banking] Rotina de sincronização indisponível.');
  } finally {
    workerRunning = false;
  }
}

export function startBankSync() {
  if (!pluggySettings()) return;
  void runBankSync();
  setInterval(() => void runBankSync(), WORK_INTERVAL).unref();
}
