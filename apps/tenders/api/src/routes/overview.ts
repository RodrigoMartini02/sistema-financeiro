import { canManageCompany } from '../services/access';
import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { MUNICIPAL_SPHERE } from '../config/coverage';
import { readDailyDelay } from '../collector/dailySchedule';
import { readQueueAlerts } from '../collector/queueSupervisor';
import { tenderCollectionRuns } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { validate } from '../middleware/validation';
import { requireTenderPlatformAdmin, tenderAccessOf } from '../middleware/tenderAccess';
import { listCollectionRuns, readCollectionOverview } from '../services/collectionOverview';
import { readDashboard, readDashboardActivity, readDashboardInsights, readDashboardMain } from '../services/dashboard';
import { readExpiringContracts } from '../services/dashboardContracts';
import { readDomainLists } from '../services/domainLists';
import { listDocumentTypes } from '../services/documentTypes';
import { listRequiredDocuments } from '../services/requiredDocuments';
import { readSearchCoverage } from '../services/searchCoverage';
import { readSubscription } from '../services/subscription';
import { tenderTiming } from '../utils/serverTiming';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readCatalogSphere, readPagination } from './requestReaders';
import { paginationQuery, searchCoverageValidators } from './validators';

// Painel, listas de apoio, coleta e acesso (escopo, seção 8.4). A equipe e o perfil do titular ficam em team.ts e profile.ts.

export function overviewRoutes(deps: TendersApiDeps): Router {
  const router = Router();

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
    tenderRoute('Tender domains failed:', 'Não foi possível carregar as listas agora.', async (req, res) => {
      const documentTypes = await listDocumentTypes(deps.db, tenderAccessOf(req).account.id);
      res.set('Cache-Control', 'private, no-store');
      res.json({ success: true, data: { ...readDomainLists(deps.coverage), documentTypes } });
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
      const [[latest], dailyDelay, queue] = await Promise.all([
        deps.db.select({ id: tenderCollectionRuns.id, status: tenderCollectionRuns.status })
          .from(tenderCollectionRuns).where(eq(tenderCollectionRuns.type, 'VARREDURA'))
          .orderBy(desc(tenderCollectionRuns.id)).limit(1),
        readDailyDelay(deps.db, deps.now()),
        readQueueAlerts(deps.db, deps.now()),
      ]);
      const runId = latest?.status === 'FALHA' ? latest.id : null;
      const hasAlert = runId !== null || dailyDelay || queue.length > 0;
      res.json({
        success: true,
        data: hasAlert ? { runId, ...(dailyDelay ? { dailyDelay } : {}), ...(queue.length > 0 ? { queue } : {}) } : null,
      });
    }));

  router.get(
    '/collection/search-coverage',
    [...searchCoverageValidators, validate],
    tenderRoute('Tender search coverage failed:', 'Não foi possível consultar a cobertura agora.', async (req, res) => {
      const { dataset, municipality, year, state, modality, publishedFrom, publishedTo } = req.query as {
        dataset: 'notices' | 'contracts'; municipality?: string[]; year?: string; state?: string[];
        modality?: string[]; publishedFrom?: string; publishedTo?: string;
      };
      if (publishedFrom && publishedTo && publishedFrom > publishedTo) {
        throw new RequestInputError('A data inicial de publicação não pode ser depois da final.');
      }
      const data = await readSearchCoverage(deps.db, {
        dataset, municipalities: municipality, year: year === undefined ? undefined : Number(year),
        sphere: readCatalogSphere(req.query) ?? MUNICIPAL_SPHERE,
        states: state, modalities: modality?.map(Number), publishedFrom, publishedTo,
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
      const actor = { accountId: access.account.id, userId: access.userId, role: access.role };
      const [billing, required] = await Promise.all([
        req.query['compact'] === '1' ? {} : timing.measure('billing', () => readSubscription(deps.db, access.account.id, deps.now()))
          .then((subscription) => ({ subscription })),
        // Documentos obrigatórios faltando ou vencidos (task F): com algum, o app mostra a tela de pendências.
        timing.measure('documents', () => listRequiredDocuments(deps.db, actor, deps.now())),
      ]);
      res.set('Server-Timing', timing.header('access')).json({
        success: true,
        data: {
          account: access.account,
          role: access.role,
          isPlatformAdmin: access.isPlatformAdmin,
          permissions: {
            manageTeam: access.role === 'TITULAR',
            viewCompany: true,
            manageCompany: canManageCompany(access.role),
            // Assinatura (pagar e cancelar): só o titular (as rotas de cobrança conferem de novo).
            manageBilling: access.role === 'TITULAR',
            manageProposalAi: access.role === 'TITULAR',
            manageVaultPeople: true,
            viewCollectionRuns: access.isPlatformAdmin,
            // Tela "Contas habilitadas": só o admin da plataforma (as rotas de admin conferem de novo).
            manageEnabledAccounts: access.isPlatformAdmin,
          },
          accounts: access.availableAccounts,
          documentsPending: required.pending,
          ...billing,
        },
      });
    }),
  );

  return router;
}
