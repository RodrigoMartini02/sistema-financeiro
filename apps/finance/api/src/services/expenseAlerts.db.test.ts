import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { accountMembers, accounts, categories, expenseAlerts, expenses, users } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { assertLocalDatabase, databaseTestsSkipReason } from './financeDbTestSupport';

// Sininho de Finanças: cada pessoa vê só os próprios alertas e só os da conta ativa (auditoria /limpar, item 5.3).
// Roda pelo test:finance-db (financeDbTestSupport.ts).

// Carregados só depois de conferir que o banco é local: db/client abre a conexão ao ser importado.
async function loadServices() {
  const [client, service] = await Promise.all([import('../db/client.js'), import('./expenseAlerts.js')]);
  return { client, service };
}

let services: Awaited<ReturnType<typeof loadServices>>;

interface Scenario {
  ownerId: number;
  memberId: number;
  outsiderId: number;
  personalId: number;
  companyId: number;
  categoryId: number;
}

/** Titular com conta pessoal e conta empresa, um colaborador ativo na empresa e uma pessoa de fora; tudo é apagado ao fim. */
async function withScenario(work: (scenario: Scenario) => Promise<void>): Promise<void> {
  const { db } = services.client;
  const people = await db
    .insert(users)
    .values(['Titular', 'Colaborador', 'De fora'].map((name) => ({
      name: `Teste sininho ${name}`,
      email: `sininho-${randomUUID()}@exemplo.test`,
      password: 'teste',
    })))
    .returning({ id: users.id });
  const userIds = people.map((person) => person.id);
  const [ownerId, memberId, outsiderId] = userIds as [number, number, number];
  try {
    const [personal] = await db.insert(accounts).values({ userId: ownerId, name: 'Pessoal', type: 'pessoal', isDefault: true }).returning({ id: accounts.id });
    const [company] = await db.insert(accounts).values({ userId: ownerId, name: 'Empresa', type: 'empresa' }).returning({ id: accounts.id });
    await db.insert(accounts).values({ userId: outsiderId, name: 'Pessoal', type: 'pessoal', isDefault: true });
    await db.insert(accountMembers).values({ accountId: company!.id, userId: memberId, status: 'ativo' });
    const [category] = await db.insert(categories).values({ userId: ownerId, name: 'Geral', type: 'pessoal' }).returning({ id: categories.id });
    await work({ ownerId, memberId, outsiderId, personalId: personal!.id, companyId: company!.id, categoryId: category!.id });
  } finally {
    await db.delete(expenses).where(inArray(expenses.userId, userIds));
    await db.delete(categories).where(inArray(categories.userId, userIds));
    await db.delete(accountMembers).where(inArray(accountMembers.userId, userIds));
    await db.delete(accounts).where(inArray(accounts.userId, userIds));
    await db.delete(users).where(inArray(users.id, userIds));
  }
}

/** Despesa vencida em aberto com o seu alerta; devolve o id do alerta. */
async function alertFor(scenario: Scenario, userId: number, accountId: number, description: string, status: 'pending' | 'sent' | 'read' = 'pending'): Promise<number> {
  const { db } = services.client;
  const [expense] = await db
    .insert(expenses)
    .values({
      userId,
      accountId,
      categoryId: scenario.categoryId,
      description,
      paymentMethod: 'pix',
      purchaseDate: '2026-10-01',
      dueDate: '2026-10-10',
      month: 9,
      year: 2026,
      originalAmount: '50.00',
      paid: false,
    })
    .returning({ id: expenses.id });
  const [alert] = await db
    .insert(expenseAlerts)
    .values({ userId, expenseId: expense!.id, accountId, alertType: 'vencida', dueDate: '2026-10-10', status })
    .returning({ id: expenseAlerts.id });
  return alert!.id;
}

async function descriptions(userId: number, accountId: number | null): Promise<string[]> {
  const rows = await services.service.listExpenseNotifications(userId, accountId);
  return rows.map((row) => row.description).sort();
}

describe('sininho de Finanças: só a conta ativa (banco local)', { skip: databaseTestsSkipReason }, () => {
  before(async () => {
    assertLocalDatabase();
    services = await loadServices();
  });

  after(async () => {
    await services.client.pool.end();
  });

  test('cada conta mostra só os próprios alertas da pessoa, e sem conta vale a pessoal', async () => {
    await withScenario(async (scenario) => {
      await alertFor(scenario, scenario.ownerId, scenario.personalId, 'Luz de casa');
      await alertFor(scenario, scenario.ownerId, scenario.companyId, 'Aluguel da sala', 'sent');
      await alertFor(scenario, scenario.ownerId, scenario.companyId, 'Já lida', 'read');
      await alertFor(scenario, scenario.memberId, scenario.companyId, 'Compra do colaborador');

      assert.deepEqual(await descriptions(scenario.ownerId, scenario.personalId), ['Luz de casa']);
      assert.deepEqual(await descriptions(scenario.ownerId, scenario.companyId), ['Aluguel da sala']);
      assert.deepEqual(await descriptions(scenario.ownerId, null), ['Luz de casa']);
      assert.deepEqual(await descriptions(scenario.memberId, scenario.companyId), ['Compra do colaborador']);
    });
  });

  test('a despesa que mudou de conta leva o alerta junto', async () => {
    await withScenario(async (scenario) => {
      const alertId = await alertFor(scenario, scenario.ownerId, scenario.personalId, 'Mudou para a empresa');
      const [alert] = await services.client.db
        .select({ expenseId: expenseAlerts.expenseId })
        .from(expenseAlerts)
        .where(eq(expenseAlerts.id, alertId));
      await services.client.db.update(expenses).set({ accountId: scenario.companyId }).where(eq(expenses.id, alert!.expenseId));

      assert.deepEqual(await descriptions(scenario.ownerId, scenario.personalId), []);
      assert.deepEqual(await descriptions(scenario.ownerId, scenario.companyId), ['Mudou para a empresa']);
    });
  });

  test('conta de que a pessoa não participa volta 404', async () => {
    await withScenario(async (scenario) => {
      await alertFor(scenario, scenario.ownerId, scenario.companyId, 'Aluguel da sala');
      const notFound = (error: unknown) => error instanceof RequestInputError && error.status === 404;

      await assert.rejects(services.service.listExpenseNotifications(scenario.outsiderId, scenario.companyId), notFound);
      await assert.rejects(services.service.listExpenseNotifications(scenario.memberId, scenario.personalId), notFound);
    });
  });
});
