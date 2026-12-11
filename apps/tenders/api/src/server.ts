import type { Server } from 'node:http';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { createTendersApp } from './app';
import { createCollectorLogger } from './collector/logger';
import { failExpiredSweeps } from './collector/repository';
import { loadEnvironment } from './config/environment';
import { readTenderCoverage } from './config/coverage';
import { startContractStoreFromEnv, type ContractStoreService } from './contractStore/service';
import { municipalCatalogIndex } from './contractStore/municipalRecords';
import { createTendersPool } from './db/pool';
import * as schema from './db/schema';
import { createUserFilesStorageFromEnv, type ObjectStorage } from './objectStorage';
import { tendersApiDepsFromPool, tendersAuthDepsFromEnv } from './routes';
import { createPortalSanctionSourceFromEnv } from './services/sanctionSource';
import { startNotificationDelivery } from './services/notificationDelivery';

export async function startTendersServer(env: NodeJS.ProcessEnv = process.env): Promise<{ server: Server; close: () => Promise<void> }> {
  const startedAt = performance.now();
  if (env['NODE_ENV'] !== 'production') loadEnvironment(env);
  const production = env['NODE_ENV'] === 'production' || env['RENDER'] === 'true';
  const coverage = readTenderCoverage(env, production ? 'municipal' : 'national');
  const port = Number(env['PORT'] ?? 3011);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535');
  const pool = createTendersPool(env);
  let contractStore: ContractStoreService | undefined;
  let userFiles: ObjectStorage | null = null;
  try {
    const db = drizzle(pool, { schema });
    const auth = tendersAuthDepsFromEnv(db, env);
    const checkDatabase = async (): Promise<void> => { await db.execute(sql`select 1`); };
    await checkDatabase();
    const logger = createCollectorLogger('info');
    contractStore = startContractStoreFromEnv(env, logger);
    userFiles = createUserFilesStorageFromEnv(env, logger);
    void municipalCatalogIndex(userFiles);
    // Sem PORTAL_TRANSPARENCIA_API_KEY a fonte é nula: a consulta de sanções fica "indisponível" e o resto do módulo segue.
    const api = tendersApiDepsFromPool(pool, contractStore, userFiles, createPortalSanctionSourceFromEnv(env));
    const app = createTendersApp({ api: { ...api, coverage }, auth, checkDatabase, env });
    const server = await new Promise<Server>((resolve, reject) => {
      const listener = app.listen(port, () => resolve(listener));
      listener.once('error', reject);
    });
    logger.info('API de Licitações iniciada', { startupMs: Math.round(performance.now() - startedAt), storeReady: contractStore.status().ready });
    let sweepCheck: Promise<void> | undefined;
    const checkSweeps = () => {
      if (sweepCheck) return;
      sweepCheck = failExpiredSweeps(db, pool).then((runIds) => {
        if (runIds.length > 0) logger.error('Varreduras sem resposta marcadas como falha', { runIds });
      }).catch((error) => {
        logger.warn('Não foi possível verificar as varreduras', { error });
      }).finally(() => { sweepCheck = undefined; });
    };
    const sweepWatchdog = setInterval(checkSweeps, 60_000);
    sweepWatchdog.unref();
    checkSweeps();
    const stopDelivery = startNotificationDelivery(db, env, logger);
    let closing: Promise<void> | undefined;
    const close = (): Promise<void> => {
      closing ??= (async () => {
        clearInterval(sweepWatchdog);
        try {
          await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
        } finally {
          await sweepCheck;
          await stopDelivery?.();
          await Promise.all([contractStore?.close(), pool.end()]);
          userFiles?.close();
        }
      })();
      return closing;
    };
    return { server, close };
  } catch (error) {
    await Promise.all([contractStore?.close(), pool.end()]);
    userFiles?.close();
    throw error;
  }
}

if (require.main === module) {
  startTendersServer().then(({ close }) => {
    console.log('[Tenders API] Listening');
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        close().catch(() => {
          console.error('[Tenders API] Shutdown failed');
          process.exitCode = 1;
        });
      });
    }
  }).catch(() => {
    console.error('[Tenders API] Startup failed; check the database and environment configuration');
    process.exitCode = 1;
  });
}
