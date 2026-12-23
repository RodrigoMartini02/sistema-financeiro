import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvironment } from '../config/environment';
import type { Pool } from 'pg';
import { TransactionRollbackError } from 'drizzle-orm';
import { accounts, users } from '../db/identity';
import {
  tenderEnabledAccounts,
  tenderNotices,
  tenderSavedSearches,
  tenderTrackingHistory,
  tenderTrackings,
} from '../db/schema';
import type { TrackingStatus } from '../domains';
import type { ObjectStorage } from '../objectStorage';
import { ComprasGovClient } from './comprasGovClient';
import { loadCollectorConfig, type ContractsSettings } from './config';
import { createCollectorDatabase, type TendersDb } from './database';
import { createCollectorLogger } from './logger';
import { payloadHash, type TenderNoticeRow } from './mapping';
import { PncpClient } from './pncpClient';
import type { CollectorContext } from './runs';
import { seedTestDocumentTypes } from '../services/documentTypesTestSupport';

// Apoio dos testes de banco (*.db.test.ts). Eles só rodam pelo script
// test:tenders-db (TENDERS_DB_TESTS=1), só no banco local de Licitações
// (TENDERS_DATABASE_URL do .env.dev da raiz) e cada teste numa transação desfeita no
// fim: nada fica gravado.

const LOCAL_DATABASE_URL = /@localhost:5433\/fingerence_licitacoes_dev$/;
function isDisposableDatabaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'postgres:' || url.protocol === 'postgresql:') && url.hostname === '127.0.0.1'
      && Boolean(url.port) && url.pathname === '/fingerence_licitacoes_test' && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export const databaseTestsSkipReason =
  process.env['TENDERS_DB_TESTS'] === '1' ? false : 'teste de banco: rode npm --prefix apps/tenders/api run test:tenders-db';

let connection: { pool: Pool; db: TendersDb } | undefined;

function localConnection(): { pool: Pool; db: TendersDb } {
  if (connection) {
    return connection;
  }
  const disposableUrl = process.env['TENDERS_TEST_DATABASE_URL'];
  if (!disposableUrl) loadEnvironment();
  const url = disposableUrl ?? process.env['TENDERS_DATABASE_URL'] ?? '';
  if (!(disposableUrl ? isDisposableDatabaseUrl(url) : LOCAL_DATABASE_URL.test(url))) {
    throw new Error('Use o banco local de Licitações ou um banco descartável em 127.0.0.1/fingerence_licitacoes_test.');
  }
  connection = createCollectorDatabase(url);
  return connection;
}

export function localTestPool(): Pool {
  return localConnection().pool;
}

export async function closeLocalTestDatabase(): Promise<void> {
  await connection?.pool.end();
  connection = undefined;
}

/** Roda o teste numa transação desfeita no fim. */
export async function withRollback(work: (tx: TendersDb) => Promise<void>): Promise<void> {
  try {
    await localConnection().db.transaction(async (tx) => {
      await work(tx);
      tx.rollback();
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) {
      throw error;
    }
  }
}

export async function createTestUser(tx: TendersDb, label: string): Promise<number> {
  const [user] = await tx
    .insert(users)
    .values({ name: `Teste licitações ${label}`, email: `licitacoes-${label}-${randomUUID()}@exemplo.test`, password: 'teste' })
    .returning({ id: users.id });
  if (!user) {
    throw new Error('usuário de teste não criado');
  }
  return user.id;
}

/** Conta PJ de teste com o titular; `enabled` a habilita no módulo. */
export async function createTestAccount(
  tx: TendersDb,
  label: string,
  options: { enabled: boolean } = { enabled: true },
): Promise<{ accountId: number; ownerId: number }> {
  const ownerId = await createTestUser(tx, `${label}-titular`);
  const [account] = await tx
    .insert(accounts)
    .values({ userId: ownerId, name: `Conta ${label}`, type: 'empresa' })
    .returning({ id: accounts.id });
  if (!account) {
    throw new Error('conta de teste não criada');
  }
  if (options.enabled) {
    await tx.insert(tenderEnabledAccounts).values({ accountId: account.id, active: true });
  }
  // Os tipos de documento são da conta (migration 0031): os testes usam os mesmos códigos de exemplo.
  await seedTestDocumentTypes(tx, account.id);
  return { accountId: account.id, ownerId };
}

/** Edital de teste; o hash sai de um registro com o número e o objeto, como o do PNCP sairia do JSON. */
export function buildNoticeRow(overrides: Partial<TenderNoticeRow> = {}): TenderNoticeRow {
  const pncpControlNumber = overrides.pncpControlNumber ?? `TESTE-${randomUUID().slice(0, 18)}`;
  const record = { numeroControlePNCP: pncpControlNumber, objetoCompra: overrides.procurementObject };
  return {
    pncpControlNumber,
    procurementObject: 'Objeto de teste',
    state: 'MA',
    modalityId: 6,
    situationId: 1,
    estimatedTotalValue: '100000.00',
    proposalClosesAt: null,
    ...overrides,
    payloadHash: overrides.payloadHash ?? payloadHash(record),
  };
}

export async function insertTestNotice(tx: TendersDb, overrides: Partial<TenderNoticeRow> = {}): Promise<number> {
  const [notice] = await tx.insert(tenderNotices).values(buildNoticeRow(overrides)).returning({ id: tenderNotices.id });
  if (!notice) {
    throw new Error('edital de teste não criado');
  }
  return notice.id;
}

export async function insertSavedSearch(
  tx: TendersDb,
  values: Omit<typeof tenderSavedSearches.$inferInsert, 'name'> & { name?: string },
): Promise<number> {
  const [search] = await tx
    .insert(tenderSavedSearches)
    .values({ name: 'Busca de teste', ...values })
    .returning({ id: tenderSavedSearches.id });
  if (!search) {
    throw new Error('busca de teste não criada');
  }
  return search.id;
}

/** Resposta simulada do PNCP para os clientes do contexto de teste. */
export type FakePncpFetch = (url: URL) => Response | Promise<Response>;

/**
 * Contexto do coletor sobre a transação do teste, com clientes do PNCP
 * simulados (sem rede e sem espera) e log desligado. As travas usam o pool
 * local, como na execução real. Sem `storage`, o R2 fica desligado (e a coleta
 * de contratos, que mora nele, não roda).
 */
export function createTestCollectorContext(
  tx: TendersDb,
  options: {
    contractsFetch: FakePncpFetch;
    noticesFetch?: FakePncpFetch;
    termsFetch?: FakePncpFetch;
    /** Resultados do Compras.gov.br; sem ela, qualquer pedido falha ("pedido inesperado"). */
    resultsFetch?: FakePncpFetch;
    now?: () => Date;
    contracts?: Partial<ContractsSettings>;
    storage?: ObjectStorage;
    /** Cópia de trabalho do armazém de contratos; sem ela, uma pasta fixa do disco temporário. */
    contractWorkDirectory?: string;
  },
): CollectorContext {
  const config = loadCollectorConfig({
    TENDERS_COLLECTOR_DATABASE_URL: 'postgres://teste@localhost:5433/fingerence_licitacoes_dev',
    PNCP_MAX_ATTEMPTS: '1',
  });
  const clientOptions = { ...config.pncp, requestIntervalMs: 0, sleep: async () => {} };
  const fakeFetch = (handler: FakePncpFetch): typeof fetch => async (input) => handler(new URL(String(input)));
  const unexpected: FakePncpFetch = (url) => {
    throw new Error(`pedido inesperado ao PNCP: ${url.toString()}`);
  };
  const unexpectedResults: FakePncpFetch = (url) => {
    throw new Error(`pedido inesperado aos resultados: ${url.toString()}`);
  };
  return {
    db: tx,
    pool: localTestPool(),
    pncp: new PncpClient({ ...clientOptions, fetch: fakeFetch(options.noticesFetch ?? unexpected) }),
    contractsPncp: new PncpClient({ ...clientOptions, pageSize: 500, fetch: fakeFetch(options.contractsFetch) }),
    termsPncp: new PncpClient({
      ...clientOptions,
      baseUrl: 'https://pncp.example/api/pncp',
      pageSize: 500,
      fetch: fakeFetch(options.termsFetch ?? unexpected),
    }),
    comprasGov: new ComprasGovClient({
      baseUrl: 'https://compras.example',
      requestIntervalMs: 0,
      maxAttempts: 1,
      sleep: async () => {},
      fetch: fakeFetch(options.resultsFetch ?? unexpectedResults),
    }),
    storage: options.storage ?? null,
    contractWorkDirectory: options.contractWorkDirectory ?? join(tmpdir(), 'licitacoes-teste-coletor'),
    config: { ...config, contracts: { ...config.contracts, ...options.contracts } },
    logger: createCollectorLogger('error', () => {}),
    now: options.now ?? (() => new Date()),
  };
}

/** Acompanhamento da conta, com a linha de histórico de quem marcou (como a API fará). */
export async function trackNotice(
  tx: TendersDb,
  values: { accountId: number; noticeId: number; status: TrackingStatus; userId: number },
): Promise<void> {
  await tx.insert(tenderTrackings).values({ ...values, updatedBy: values.userId });
  await tx.insert(tenderTrackingHistory).values({
    accountId: values.accountId,
    noticeId: values.noticeId,
    newStatus: values.status,
    userId: values.userId,
  });
}
