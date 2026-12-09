import { randomUUID } from 'node:crypto';
import { and, desc, eq, ne, or } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { db } from '../db/client';
import { accounts, bankConnections, bankRules, bankTransactions, users } from '../db/schema';
import { isUniqueViolation } from '../utils/dbErrors';
import { addMonthsClamped, getTodayIsoInTimezone } from '../utils/date';
import { readIsoDate, RequestInputError } from '../utils/requestInput';
import { findBankCandidates, reviewBankMovement, type BankingTransaction } from '../services/bankReconciliation';
import type { RequesterPlanStatus } from '../services/plan-lifecycle';
import { enqueueBankEvent, runBankSync } from '../services/bankSync';
import { PluggyApiError, pluggyCpf, pluggyId, pluggyNotice, pluggySettings, readBankAccounts, verifyPluggySignature } from '../services/pluggy';

const router = Router();
const id = z.coerce.number().int().positive().max(2_147_483_647);
const payloadId = z.number().int().positive().max(2_147_483_647);
const connectionInput = z.object({
  itemId: pluggyId, bankAccountId: pluggyId, startDate: z.string(),
  reconnectId: payloadId.optional(),
});
const reviewInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('link'), entryId: payloadId }),
  z.object({ action: z.literal('create'), categoryId: payloadId, remember: z.boolean() }),
  z.object({ action: z.literal('transfer') }),
  z.object({ action: z.literal('ignore') }),
  z.object({ action: z.literal('acknowledge') }),
]);

interface BankingScope {
  ownerId: number;
  accountId: number;
  cpf: string | null;
}

function ownerScope(scope: BankingScope) {
  return and(eq(bankConnections.ownerId, scope.ownerId), eq(bankConnections.accountId, scope.accountId));
}

async function readScope(req: Request, res: Response): Promise<BankingScope> {
  const accountId = id.parse(req.params['accountId']);
  const ownerId = req.user!.id;
  if (pluggySettings()?.ownerId !== ownerId) throw new RequestInputError('Integração indisponível.', 404);
  const plan = res.locals['planStatus'] as RequesterPlanStatus | undefined;
  const [account] = await db.select({ cpf: users.document }).from(accounts)
    .innerJoin(users, eq(users.id, accounts.userId))
    .where(and(
      eq(accounts.id, accountId), eq(accounts.userId, ownerId), eq(accounts.type, 'pessoal'), eq(accounts.active, true),
      or(eq(users.type, 'titular'), eq(users.type, 'admin')),
      plan?.premiumFeatures ? undefined : eq(accounts.isDefault, true),
    ));
  if (!account) throw new RequestInputError('Carteira pessoal não encontrada.', 404);
  return { ownerId, accountId, cpf: pluggyCpf(account.cpf) };
}

async function getConnection(executor: BankingTransaction | typeof db, scope: BankingScope, connectionId: number, lock = false) {
  const query = executor.select().from(bankConnections).where(and(ownerScope(scope), eq(bankConnections.id, connectionId)));
  const [connection] = await (lock ? query.for('update') : query);
  if (!connection) throw new RequestInputError('Conexão bancária não encontrada.', 404);
  return connection;
}

function action<T>(handler: (req: Request, scope: BankingScope) => Promise<T>) {
  return async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const data = await handler(req, await readScope(req, res));
      res.json({ success: true, data });
    } catch (error) {
      if (error instanceof RequestInputError) {
        res.status(error.status).json({ success: false, message: error.message });
      } else if (error instanceof z.ZodError || error instanceof SyntaxError) {
        res.status(400).json({ success: false, message: 'Confira os dados informados.' });
      } else if (isUniqueViolation(error)) {
        res.status(409).json({ success: false, message: 'A conta ou o lançamento já está vinculado a outra movimentação.' });
      } else if (error instanceof PluggyApiError && [403, 404].includes(error.status)) {
        res.status(404).json({ success: false, message: 'Conexão não encontrada no painel da Pluggy.' });
      } else {
        console.warn('[banking] Solicitação indisponível.');
        res.status(503).json({ success: false, message: 'O extrato bancário está indisponível agora. Tente novamente.' });
      }
    }
  };
}

router.get('/:accountId/availability', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await readScope(req, res);
    res.json({ success: true, data: { enabled: true } });
  } catch {
    res.json({ success: true, data: { enabled: false } });
  }
});

router.get('/:accountId/connections', action(async (_req, scope) => {
  return db.select({
    id: bankConnections.id, label: bankConnections.label, startDate: bankConnections.startDate,
    status: bankConnections.status, autoReconcile: bankConnections.autoReconcile,
    lastSyncAt: bankConnections.lastSyncAt, consentExpiresAt: bankConnections.consentExpiresAt,
  }).from(bankConnections).where(ownerScope(scope)).orderBy(bankConnections.id);
}));

router.post('/:accountId/preview', action(async (req, scope) => {
  const itemId = z.object({ itemId: pluggyId }).parse(req.body).itemId.toLowerCase();
  const result = await readBankAccounts(itemId, scope.cpf);
  return result.accounts.map(({ id: bankAccountId, label }) => ({ id: bankAccountId, label }));
}));

router.post('/:accountId/connections', action(async (req, scope) => {
  const input = connectionInput.parse(req.body);
  input.itemId = input.itemId.toLowerCase();
  input.bankAccountId = input.bankAccountId.toLowerCase();
  const today = getTodayIsoInTimezone();
  const startDate = readIsoDate(input.startDate, 'Data inicial inválida.');
  if (!input.reconnectId && (startDate > today || startDate < addMonthsClamped(today, -12))) {
    throw new RequestInputError('Escolha uma data entre hoje e os últimos 12 meses.');
  }
  const result = await readBankAccounts(input.itemId, scope.cpf);
  const selected = result.accounts.find((account) => account.id === input.bankAccountId);
  if (!selected) throw new RequestInputError('Escolha uma conta corrente em reais disponível no Meu Pluggy.');
  const connection = await db.transaction(async (tx) => {
    const values = {
      itemId: input.itemId, bankAccountId: selected.id, label: selected.label, accountFingerprint: selected.fingerprint,
      consentExpiresAt: result.consentExpiresAt, status: 'waiting' as const, autoReconcile: false, lastSyncAt: null,
    };
    const [existing] = input.reconnectId ? [await getConnection(tx, scope, input.reconnectId, true)] : [];
    if (existing && existing.accountFingerprint && selected.fingerprint && existing.accountFingerprint !== selected.fingerprint) {
      throw new RequestInputError('A conta selecionada é diferente da conta original. Adicione uma nova conexão.', 409);
    }
    const [saved] = existing
      ? await tx.update(bankConnections).set({
        ...values, accountFingerprint: selected.fingerprint ?? existing.accountFingerprint,
      }).where(and(ownerScope(scope), eq(bankConnections.id, existing.id))).returning()
      : await tx.insert(bankConnections).values({ ...values, ownerId: scope.ownerId, accountId: scope.accountId, startDate }).returning();
    await enqueueBankEvent(tx, {
      connectionId: saved!.id, itemId: input.itemId, eventId: randomUUID(), type: 'snapshot',
    });
    return saved!;
  });
  void runBankSync();
  return { id: connection.id };
}));

router.patch('/:accountId/connections/:connectionId', action(async (req, scope) => {
  const connectionId = id.parse(req.params['connectionId']);
  const input = z.discriminatedUnion('action', [
    z.object({ action: z.literal('pause') }),
    z.object({ action: z.literal('sync') }),
    z.object({ action: z.literal('auto'), enabled: z.boolean() }),
  ]).parse(req.body);
  await db.transaction(async (tx) => {
    const connection = await getConnection(tx, scope, connectionId, true);
    const filter = and(ownerScope(scope), eq(bankConnections.id, connection.id));
    if (input.action === 'pause') {
      await tx.update(bankConnections).set({ status: 'paused', autoReconcile: false }).where(filter);
      return;
    }
    if (connection.status === 'paused' || connection.status === 'action_required') {
      throw new RequestInputError('Reconecte a conta no Meu Pluggy antes de continuar.', 409);
    }
    if (input.action === 'auto') {
      if (input.enabled && (connection.status !== 'active' || !connection.lastSyncAt)) {
        throw new RequestInputError('Aguarde a primeira sincronização antes de ativar a conciliação automática.', 409);
      }
      await tx.update(bankConnections).set({ autoReconcile: input.enabled }).where(filter);
      return;
    }
    await enqueueBankEvent(tx, {
      connectionId, itemId: connection.itemId, type: 'snapshot',
      eventId: 'manual:' + connection.itemId + ':' + Math.floor(Date.now() / 60_000),
    });
  });
  if (input.action === 'sync') void runBankSync();
  return null;
}));

router.get('/:accountId/connections/:connectionId/transactions', action(async (req, scope) => {
  const connection = await getConnection(db, scope, id.parse(req.params['connectionId']));
  const page = z.coerce.number().int().min(1).max(10000).default(1).parse(req.query['page']);
  const reviewOnly = req.query['review'] === 'true';
  const pageSize = 30;
  const rows = await db.select({
    id: bankTransactions.id, description: bankTransactions.description, date: bankTransactions.date,
    amount: bankTransactions.amount, direction: bankTransactions.direction, kind: bankTransactions.kind,
    method: bankTransactions.method, bankStatus: bankTransactions.bankStatus, resolution: bankTransactions.resolution,
    needsRecheck: bankTransactions.needsRecheck, expenseId: bankTransactions.expenseId, incomeId: bankTransactions.incomeId,
  }).from(bankTransactions).where(and(
    eq(bankTransactions.connectionId, connection.id),
    reviewOnly ? or(
      eq(bankTransactions.needsRecheck, true),
      and(eq(bankTransactions.resolution, 'review'), ne(bankTransactions.bankStatus, 'removed')),
    ) : undefined,
  )).orderBy(desc(bankTransactions.date), desc(bankTransactions.id))
    .limit(pageSize + 1).offset((page - 1) * pageSize);
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}));

router.get('/:accountId/connections/:connectionId/transactions/:movementId/candidates', action(async (req, scope) => {
  const connection = await getConnection(db, scope, id.parse(req.params['connectionId']));
  const [movement] = await db.select().from(bankTransactions).where(and(
    eq(bankTransactions.connectionId, connection.id), eq(bankTransactions.id, id.parse(req.params['movementId'])),
  ));
  if (!movement) throw new RequestInputError('Movimentação não encontrada.', 404);
  return findBankCandidates(db, connection, movement);
}));

router.post('/:accountId/connections/:connectionId/transactions/:movementId/review', action(async (req, scope) => {
  const connectionId = id.parse(req.params['connectionId']);
  const movementId = id.parse(req.params['movementId']);
  const input = reviewInput.parse(req.body);
  await db.transaction(async (tx) => {
    const connection = await getConnection(tx, scope, connectionId, true);
    const [movement] = await tx.select().from(bankTransactions).where(and(
      eq(bankTransactions.connectionId, connection.id), eq(bankTransactions.id, movementId),
    )).for('update');
    if (!movement) throw new RequestInputError('Movimentação não encontrada.', 404);
    await reviewBankMovement(tx, connection, movement, input);
  });
  return null;
}));

router.get('/:accountId/connections/:connectionId/rules', action(async (req, scope) => {
  const connection = await getConnection(db, scope, id.parse(req.params['connectionId']));
  return db.select({
    id: bankRules.id, description: bankRules.descriptionKey, direction: bankRules.direction,
  }).from(bankRules).where(eq(bankRules.connectionId, connection.id)).orderBy(bankRules.id);
}));

router.delete('/:accountId/connections/:connectionId/rules/:ruleId', action(async (req, scope) => {
  const connectionId = id.parse(req.params['connectionId']);
  const ruleId = id.parse(req.params['ruleId']);
  await db.transaction(async (tx) => {
    const connection = await getConnection(tx, scope, connectionId, true);
    await tx.delete(bankRules).where(and(eq(bankRules.connectionId, connection.id), eq(bankRules.id, ruleId)));
  });
  return null;
}));

export async function pluggyWebhook(req: Request, res: Response) {
  const settings = pluggySettings();
  if (!settings) { res.sendStatus(404); return; }
  const body: unknown = req.body;
  if (!Buffer.isBuffer(body) || !verifyPluggySignature(body, req.header('X-Pluggy-Signature'), settings.webhookSecret)) {
    res.sendStatus(401);
    return;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(body.toString('utf8'));
  } catch {
    res.sendStatus(400);
    return;
  }
  const result = pluggyNotice.safeParse(decoded);
  if (!result.success) { res.sendStatus(204); return; }
  const notice = result.data;
  if (notice.clientId && notice.clientId !== settings.clientId) { res.sendStatus(204); return; }
  try {
    const connections = await db.select({ id: bankConnections.id }).from(bankConnections).where(and(
      eq(bankConnections.itemId, notice.itemId), eq(bankConnections.ownerId, settings.ownerId),
      ne(bankConnections.status, 'paused'),
      'accountId' in notice ? eq(bankConnections.bankAccountId, notice.accountId) : undefined,
    ));
    await db.transaction(async (tx) => {
      for (const connection of connections) {
        const type = notice.event === 'transactions/created' ? 'created'
          : notice.event === 'transactions/updated' ? 'updated'
            : notice.event === 'transactions/deleted' ? 'deleted' : 'status';
        await enqueueBankEvent(tx, {
          connectionId: connection.id, itemId: notice.itemId, eventId: notice.eventId, type,
          transactionIds: 'transactionIds' in notice ? notice.transactionIds : null,
          createdFrom: 'transactionsCreatedAtFrom' in notice ? notice.transactionsCreatedAtFrom : null,
        });
      }
    });
    res.sendStatus(204);
    if (connections.length) void runBankSync();
  } catch {
    res.sendStatus(503);
  }
}

export default router;
