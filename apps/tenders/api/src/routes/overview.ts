import { Router } from 'express';
import { and, desc, eq, ilike, isNotNull, sql } from 'drizzle-orm';
import { MUNICIPAL_SPHERE, noticeCoverageCondition } from '../config/coverage';
import { readDailyDelay } from '../collector/dailySchedule';
import { tenderCollectionRuns, tenderNotices } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { validate } from '../middleware/validation';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { requireTenderPlatformAdmin, tenderAccessOf } from '../middleware/tenderAccess';
import { listCollectionRuns, readCollectionOverview } from '../services/collectionOverview';
import { readDashboard, readDashboardActivity, readDashboardInsights, readDashboardMain } from '../services/dashboard';
import { readExpiringContracts } from '../services/dashboardContracts';
import { readDomainLists } from '../services/domainLists';
import { readSearchCoverage } from '../services/searchCoverage';
import { readSubscription } from '../services/subscription';
import { tenderTiming } from '../utils/serverTiming';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readCatalogSphere, readPagination } from './requestReaders';
import { paginationQuery } from './validators';

// Painel, listas de apoio, coleta e acesso (escopo, seção 8.4). A equipe e o perfil do titular ficam em team.ts e profile.ts.

export function overviewRoutes(deps: TendersApiDeps): Router {
  const router = Router();

  router.get('/search/agencies',
    userRateLimiter({ max: 60, windowMs: 60_000, message: 'Muitas buscas seguidas. Tente novamente em instantes.' }),
    tenderRoute('Tender agency suggestions failed:', 'Não foi possível buscar os órgãos agora.', async (req, res) => {
      const term = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
      if (term.length < 3 || term.length > 100) throw new RequestInputError('Informe entre 3 e 100 caracteres.');
      const scope = readCatalogSphere(req.query) ?? deps.coverage;
      const pattern = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const data = await deps.db.select({
        cnpj: tenderNotices.agencyCnpj,
        name: sql<string>`min(${tenderNotices.agencyName})`,
      }).from(tenderNotices).where(and(
        isNotNull(tenderNotices.agencyCnpj),
        ilike(tenderNotices.agencyName, pattern),
        noticeCoverageCondition(scope, tenderNotices.governmentSphere),
      )).groupBy(tenderNotices.agencyCnpj).orderBy(sql`2`, tenderNotices.agencyCnpj).limit(4);
      res.json({ success: true, data });
    }));

  router.get(
    '/dashboard',
    tenderRoute('Tender dashboard failed:', 'Não foi possível carregar o painel agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const scope = readCatalogSphere(req.query) ?? deps.coverage;
      const timing = tenderTiming(req);
      const requester = { accountId: access.account.id, userId: access.userId };
      const now = deps.now();
      const compact = req.query['section'] === 'activity' ? readDashboardActivity :
        req.query['section'] === 'insights' ? readDashboardInsights : readDashboardMain;
      const data = req.query['compact'] === '1'
        ? await compact(deps.db, requester, now, scope, timing.measure)
        : await readDashboard(deps.db, requester, now, scope);
      res.set('Server-Timing', timing.header('dashboard')).json({ success: true, data });
    }),
  );

  // GET /api/tenders/dashboard/contracts: contratos que vencem em 30, 60 e 90 dias (lê o armazém do R2; sem cópia pronta, 503).
  router.get(
    '/dashboard/contracts',
    tenderRoute('Tender dashboard contracts failed:', 'Não foi possível carregar os contratos a vencer agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const coverage = readCatalogSphere(req.query) ?? deps.coverage;
      res.json({ success: true, data: await readExpiringContracts({ ...deps, coverage }, { accountId: access.account.id, userId: access.userId }) });
    }),
  );

  router.get(
    '/domains',
    tenderRoute('Tender domains failed:', 'Não foi possível carregar as listas agora.', async (_req, res) => {
      res.json({ success: true, data: readDomainLists(deps.coverage) });
    }),
  );

  router.get(
    '/collection/status',
    requireTenderPlatformAdmin,
    tenderRoute('Tender collection status failed:', 'Não foi possível carregar o status da coleta agora.', async (_req, res) => {
      res.json({ success: true, data: await readCollectionOverview(deps.db, deps.contractStore, deps.now(), deps.coverage) });
    }),
  );

  router.get('/collection/alert', requireTenderPlatformAdmin,
    tenderRoute('Tender collection alert failed:', 'Não foi possível verificar os avisos da coleta.', async (_req, res) => {
      const [[latest], dailyDelay] = await Promise.all([
        deps.db.select({ id: tenderCollectionRuns.id, status: tenderCollectionRuns.status })
          .from(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'VARREDURA'))
          .orderBy(desc(tenderCollectionRuns.id)).limit(1),
        readDailyDelay(deps.db, deps.now()),
      ]);
      const runId = latest?.status === 'FALHA' ? latest.id : null;
      res.json({ success: true, data: runId !== null || dailyDelay ? { runId, ...(dailyDelay ? { dailyDelay } : {}) } : null });
    }));

  router.get(
    '/collection/search-coverage',
    tenderRoute('Tender search coverage failed:', 'Não foi possível consultar a cobertura agora.', async (req, res) => {
      const { dataset, municipality, year } = req.query;
      if (dataset !== 'notices' && dataset !== 'contracts') throw new RequestInputError('Informe o tipo de consulta.');
      if (municipality !== undefined && (typeof municipality !== 'string' || !/^\d{7}$/.test(municipality))) {
        throw new RequestInputError('Informe um código de município válido.');
      }
      if (year !== undefined && (typeof year !== 'string' || !/^(19|20)\d{2}$/.test(year))) {
        throw new RequestInputError('Informe um ano válido.');
      }
      const data = await readSearchCoverage(deps.db, {
        dataset, municipality, year: year === undefined ? undefined : Number(year),
        sphere: readCatalogSphere(req.query) ?? MUNICIPAL_SPHERE,
      }, deps.now());
      res.json({ success: true, data });
    }),
  );

  router.get(
    '/collection/runs',
    requireTenderPlatformAdmin,
    [...paginationQuery(), validate],
    tenderRoute('Tender collection runs failed:', 'Não foi possível carregar o histórico da coleta agora.', async (req, res) => {
      const { page, perPage } = readPagination(req.query as Record<string, unknown>);
      res.json({ success: true, data: await listCollectionRuns(deps.db, page, perPage) });
    }),
  );

  // GET /api/tenders/access: o que a pessoa pode fazer no módulo (o app monta o menu com isso).
  router.get(
    '/access',
    tenderRoute('Tender access read failed:', 'Não foi possível carregar o acesso agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const timing = tenderTiming(req);
      const billing = req.query['compact'] === '1' ? {} : {
        subscription: await timing.measure('billing', () => readSubscription(deps.db, access.account.id, deps.now())),
      };
      res.set('Server-Timing', timing.header('access')).json({
        success: true,
        data: {
          account: access.account,
          role: access.role,
          isPlatformAdmin: access.isPlatformAdmin,
          permissions: {
            manageTeam: access.role === 'TITULAR',
            // Perfil da empresa (ver, editar e consultar o CNPJ): só o titular (as rotas conferem de novo).
            manageCompany: access.role === 'TITULAR',
            // Assinatura (pagar e cancelar): só o titular (as rotas de cobrança conferem de novo).
            manageBilling: access.role === 'TITULAR',
            // Pessoas do cofre e os documentos delas (dado pessoal de terceiros): só o titular (as rotas conferem de novo).
            manageVaultPeople: access.role === 'TITULAR',
            viewCollectionRuns: access.isPlatformAdmin,
            // Tela "Contas habilitadas": só o admin da plataforma (as rotas de admin conferem de novo).
            manageEnabledAccounts: access.isPlatformAdmin,
          },
          accounts: access.availableAccounts,
          ...billing,
        },
      });
    }),
  );

  return router;
}
