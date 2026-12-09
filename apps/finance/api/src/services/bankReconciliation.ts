import { and, between, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { bankRules, bankTransactions, categories, expenses, incomeClassifications, incomes } from '../db/schema';
import type { BankConnection, BankTransaction } from '../db/schema';
import { accountCondition } from '../utils/accountFilter';
import { addDaysToIsoDate, getMonthYearFromIsoDate, getTodayIsoInTimezone } from '../utils/date';
import { RequestInputError } from '../utils/requestInput';
import { INCOME_STATUS, OPEN_INCOME_STATUSES } from './contractTypes';
import { incomeValueColumns, resolveIncomeAmounts } from './contractRetentions';
import { isExpenseCategoryAllowed } from './expenseCategoryCatalog';
import { createExpense } from './expenseService';
import { isClassificationAllowed } from './incomeClassificationCatalog';
import { descriptionKey } from './pluggy';

export type BankingTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const CANDIDATE_WINDOW_DAYS = 3;
const CANDIDATE_LIMIT = 12;

export async function findBankCandidates(
  tx: BankingTransaction | typeof db, connection: BankConnection, movement: BankTransaction,
) {
  const start = addDaysToIsoDate(movement.date, -CANDIDATE_WINDOW_DAYS);
  const end = addDaysToIsoDate(movement.date, CANDIDATE_WINDOW_DAYS);
  if (movement.direction === 'credit') {
    return tx.select({
      id: incomes.id,
      description: incomes.description,
      date: incomes.receiptDate,
      amount: incomes.netAmount,
      settled: sql<boolean>`${incomes.status} = ${INCOME_STATUS.received}`,
      eligible: sql<boolean>`${incomes.contractId} IS NULL AND ${incomes.chargeId} IS NULL
        AND NOT ${incomes.deferred}`,
    }).from(incomes).where(and(
      eq(incomes.userId, connection.ownerId),
      accountCondition(incomes.accountId, incomes.userId, connection.accountId),
      ne(incomes.status, INCOME_STATUS.cancelled),
      between(incomes.receiptDate, start, end),
      or(eq(incomes.netAmount, movement.amount), sql`lower(${incomes.description}) = lower(${movement.description})`),
    )).orderBy(incomes.receiptDate, incomes.id).limit(CANDIDATE_LIMIT);
  }
  const date = sql<string>`coalesce(${expenses.paymentDate}, ${expenses.dueDate})`;
  const amount = sql<string>`case when ${expenses.paid} then coalesce(${expenses.amountPaid}, ${expenses.originalAmount})
    else ${expenses.originalAmount} end`;
  return tx.select({
    id: expenses.id,
    description: expenses.description,
    date,
    amount,
    settled: sql<boolean>`coalesce(${expenses.paid}, false)`,
    eligible: sql<boolean>`${expenses.status} = 'ativa' AND (coalesce(${expenses.paymentMethod}, '') <> 'credito' OR ${expenses.cardId} IS NULL)
      AND ${expenses.invoicePaymentId} IS NULL AND ${expenses.invoiceOriginPaymentId} IS NULL`,
  }).from(expenses).where(and(
    eq(expenses.userId, connection.ownerId),
    accountCondition(expenses.accountId, expenses.userId, connection.accountId),
    inArray(expenses.status, ['ativa', 'prevista']),
    between(date, start, end),
    or(eq(amount, movement.amount), sql`lower(${expenses.description}) = lower(${movement.description})`),
  )).orderBy(date, expenses.id).limit(CANDIDATE_LIMIT);
}

export function exactBankCandidate(
  candidates: Awaited<ReturnType<typeof findBankCandidates>>,
  movement: Pick<BankTransaction, 'amount' | 'date' | 'descriptionKey'>,
) {
  const [only] = candidates;
  return candidates.length === 1 && only?.eligible && only.amount === movement.amount
    && only.date === movement.date && descriptionKey(only.description) === movement.descriptionKey ? only : null;
}

function movementScope(connection: BankConnection, id: number) {
  return and(eq(bankTransactions.id, id), eq(bankTransactions.connectionId, connection.id));
}

async function attachEntry(
  tx: BankingTransaction, connection: BankConnection, movement: BankTransaction, entryId: number,
) {
  if (movement.direction === 'credit') {
    const [entry] = await tx.select({
      id: incomes.id, status: incomes.status, amount: incomes.netAmount,
      contractId: incomes.contractId, chargeId: incomes.chargeId, deferred: incomes.deferred,
    }).from(incomes).where(and(
      eq(incomes.id, entryId), eq(incomes.userId, connection.ownerId),
      accountCondition(incomes.accountId, incomes.userId, connection.accountId),
    )).for('update');
    if (!entry || entry.amount !== movement.amount || entry.status === INCOME_STATUS.cancelled) return false;
    if (entry.status !== INCOME_STATUS.received) {
      if (!OPEN_INCOME_STATUSES.includes(entry.status) || entry.deferred || entry.contractId !== null || entry.chargeId !== null) return false;
      const period = getMonthYearFromIsoDate(movement.date);
      await tx.update(incomes).set({
        status: INCOME_STATUS.received, receiptDate: movement.date, month: period.mes, year: period.ano,
      }).where(and(eq(incomes.id, entry.id), eq(incomes.userId, connection.ownerId)));
    }
  } else {
    const [entry] = await tx.select({
      id: expenses.id, paid: expenses.paid, amount: expenses.originalAmount, amountPaid: expenses.amountPaid,
    }).from(expenses).where(and(
      eq(expenses.id, entryId), eq(expenses.userId, connection.ownerId),
      accountCondition(expenses.accountId, expenses.userId, connection.accountId), eq(expenses.status, 'ativa'),
      or(sql`coalesce(${expenses.paymentMethod}, '') <> 'credito'`, isNull(expenses.cardId)),
      isNull(expenses.invoicePaymentId), isNull(expenses.invoiceOriginPaymentId),
    )).for('update');
    if (!entry || (entry.paid ? entry.amountPaid ?? entry.amount : entry.amount) !== movement.amount) return false;
    if (!entry.paid) {
      await tx.update(expenses).set({
        paid: true, paymentDate: movement.date, amountPaid: movement.amount,
      }).where(and(eq(expenses.id, entry.id), eq(expenses.userId, connection.ownerId)));
    }
  }
  await tx.update(bankTransactions).set({
    resolution: 'linked',
    expenseId: movement.direction === 'debit' ? entryId : null,
    incomeId: movement.direction === 'credit' ? entryId : null,
  }).where(movementScope(connection, movement.id));
  return true;
}

function bankExpenseMethod(movement: BankTransaction) {
  if (movement.method === 'PIX') return 'pix';
  if (movement.method === 'CARTAO') return 'debito';
  return 'debito_bancario';
}

async function createEntry(
  tx: BankingTransaction, connection: BankConnection, movement: BankTransaction, categoryId: number,
) {
  const amount = Number(movement.amount);
  let expenseId: number | null = null;
  let incomeId: number | null = null;
  if (movement.direction === 'credit') {
    const allowed = await isClassificationAllowed(connection.ownerId, connection.accountId, categoryId);
    const [active] = await tx.select({ id: incomeClassifications.id }).from(incomeClassifications)
      .where(and(eq(incomeClassifications.id, categoryId), eq(incomeClassifications.userId, connection.ownerId),
        eq(incomeClassifications.active, true)));
    if (!allowed || !active) return false;
    const { mes, ano } = getMonthYearFromIsoDate(movement.date);
    const [income] = await tx.insert(incomes).values({
      userId: connection.ownerId, accountId: connection.accountId, description: movement.description,
      ...incomeValueColumns(resolveIncomeAmounts({ grossAmount: amount, netAmount: amount }, {})),
      receiptDate: movement.date, month: mes, year: ano, classificationId: categoryId, status: INCOME_STATUS.received,
    }).returning({ id: incomes.id });
    incomeId = income!.id;
  } else {
    const allowed = await isExpenseCategoryAllowed(connection.ownerId, connection.accountId, categoryId);
    const [active] = await tx.select({ id: categories.id }).from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, connection.ownerId),
        sql`coalesce(${categories.ativo}, true)`));
    if (!allowed || !active) return false;
    const expense = await createExpense(connection.ownerId, {
      accountId: connection.accountId, description: movement.description, categoryId,
      paymentMethod: bankExpenseMethod(movement), cardId: null, purchaseDate: movement.date, billingType: 'single',
      paid: true, amountPaid: amount, amount, dueDate: movement.date, paymentDate: movement.date,
      invoiceDate: null, invoiceNumber: null,
    }, getTodayIsoInTimezone(), tx);
    expenseId = expense.id;
  }
  await tx.update(bankTransactions).set({ resolution: 'linked', expenseId, incomeId })
    .where(movementScope(connection, movement.id));
  return true;
}

function ruleScope(connection: BankConnection, movement: BankTransaction) {
  return and(
    eq(bankRules.connectionId, connection.id), eq(bankRules.direction, movement.direction),
    eq(bankRules.descriptionKey, movement.descriptionKey), eq(bankRules.method, movement.method ?? ''),
  );
}

export async function autoReconcileMovement(tx: BankingTransaction, connection: BankConnection, movement: BankTransaction) {
  if (movement.bankStatus !== 'posted' || movement.resolution !== 'review' || movement.needsRecheck) return;
  if (movement.kind === 'own_transfer') {
    await tx.update(bankTransactions).set({ resolution: 'transfer' }).where(movementScope(connection, movement.id));
    return;
  }
  if (!connection.autoReconcile || movement.kind !== 'ordinary') return;
  const candidates = await findBankCandidates(tx, connection, movement);
  const exact = exactBankCandidate(candidates, movement);
  if (exact) {
    await attachEntry(tx, connection, movement, exact.id);
  } else if (candidates.length === 0) {
    const [rule] = await tx.select({ categoryId: bankRules.categoryId, classificationId: bankRules.classificationId })
      .from(bankRules).where(ruleScope(connection, movement));
    const categoryId = rule?.categoryId ?? rule?.classificationId;
    if (categoryId) await createEntry(tx, connection, movement, categoryId);
  }
}

export type BankReviewAction =
  | { action: 'transfer' | 'ignore' | 'acknowledge' }
  | { action: 'link'; entryId: number }
  | { action: 'create'; categoryId: number; remember: boolean };

export async function reviewBankMovement(
  tx: BankingTransaction, connection: BankConnection, movement: BankTransaction, input: BankReviewAction,
) {
  const scope = movementScope(connection, movement.id);
  if (input.action === 'acknowledge') {
    if (!movement.needsRecheck || movement.resolution === 'review') {
      throw new RequestInputError('Escolha como deseja revisar esta movimentação.', 409);
    }
    await tx.update(bankTransactions).set({ needsRecheck: false }).where(scope);
    return;
  }
  if (movement.resolution !== 'review') throw new RequestInputError('Esta movimentação já foi revisada.', 409);
  if (input.action === 'ignore' || input.action === 'transfer') {
    if (input.action === 'transfer' && movement.bankStatus !== 'posted') {
      throw new RequestInputError('Aguarde a efetivação para marcar como transferência.', 409);
    }
    await tx.update(bankTransactions).set({
      resolution: input.action === 'ignore' ? 'ignored' : 'transfer', needsRecheck: false,
    }).where(scope);
    return;
  }
  if (movement.bankStatus !== 'posted') {
    throw new RequestInputError('A movimentação precisa estar efetivada no banco.', 409);
  }
  if (input.action === 'link') {
    const candidates = await findBankCandidates(tx, connection, movement);
    if (!candidates.some((entry) => entry.id === input.entryId && entry.eligible)
        || !(await attachEntry(tx, connection, movement, input.entryId))) {
      throw new RequestInputError('O lançamento mudou ou não tem o mesmo valor da movimentação.', 409);
    }
  } else if (input.action === 'create') {
    if (!(await createEntry(tx, connection, movement, input.categoryId))) {
      throw new RequestInputError('Escolha uma categoria ativa da carteira Pessoal.');
    }
    if (input.remember && movement.kind === 'ordinary') {
      const categoryId = movement.direction === 'debit' ? input.categoryId : null;
      const classificationId = movement.direction === 'credit' ? input.categoryId : null;
      await tx.insert(bankRules).values({
        connectionId: connection.id, descriptionKey: movement.descriptionKey, direction: movement.direction,
        method: movement.method ?? '', categoryId, classificationId,
      }).onConflictDoUpdate({
        target: [bankRules.connectionId, bankRules.direction, bankRules.descriptionKey, bankRules.method],
        set: { categoryId, classificationId },
      });
    }
  }
  await tx.update(bankTransactions).set({ needsRecheck: false }).where(scope);
}
