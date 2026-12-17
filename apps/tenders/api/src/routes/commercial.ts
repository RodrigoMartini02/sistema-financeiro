import { Router, type Request } from 'express';
import { z } from 'zod';
import { listRules, getRule, pricingCatalog, saveRule, priceSelection } from '../services/pricingStore';
import { ruleInput, suggestionInput } from '../services/pricingRules';
import { canManageCompany } from '../services/access';
import { tenderAccessOf } from '../middleware/tenderAccess';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { RequestInputError } from '../utils/requestInput';
import {
  commercialId,
  parseCommercial,
  productInput,
  pageFilters,
  uniqueIds,
} from '../services/commercialInput';
import {
  listProducts,
  saveProduct,
  selectProducts,
  listMaterials,
  getProduct,
  listCatalog,
  selectMaterials,
} from '../services/commercialCatalog';
import { contentDispositionFor } from '../services/documentUpload';
import { commercialDownload, commercialPreview } from '../services/commercialFiles';
import { listSheets, saveSheet, getSheet } from '../services/commercialPrices';
import { day, sheetInput, simulate, simulationInput } from '../services/commercialPricing';
import { brasiliaDate } from '../collector/dates';
import {
  quoteCalculation,
  quoteInput,
  quotePrices,
  editInput,
  stateInput,
  issueInput,
  quoteFilters,
} from '../services/commercialQuote';
import { listQuotes, getQuote, saveQuote, issueQuote, changeStatus } from '../services/commercialQuotes';
const failure = 'Não foi possível concluir a operação comercial.';
const commercialRoute = (handler: (account: number, req: Request) => Promise<unknown>) =>
  tenderRoute('Commercial operation failed:', failure, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const account = tenderAccessOf(req).account.id;
    try {
      res.json({ success: true, data: await handler(account, req) });
    } catch (error) {
      if (error instanceof RequestInputError) throw error;
      // Erros de banco podem incluir os parâmetros da consulta e o conteúdo da revisão.
      console.error('Commercial operation failed', { method: req.method, route: req.route.path });
      throw new RequestInputError(failure, 500);
    }
  });
const routeId = (req: Request) => parseCommercial(commercialId, req.params['id']);

export function commercialRoutes(deps: TendersApiDeps) {
  const { db, userFiles } = deps;
  const router = Router();
  const management = (handler: (account: number, req: Request) => Promise<unknown>) =>
    commercialRoute((account, req) => {
      if (!canManageCompany(tenderAccessOf(req).role))
        throw new RequestInputError('Sem permissão para configurar preços.', 403);
      return handler(account, req);
    });
  router.get(
    '/pricing/catalog',
    commercialRoute((account, req) => pricingCatalog(db, account, parseCommercial(pageFilters, req.query))),
  );
  router.post(
    '/pricing/suggest',
    commercialRoute((account, req) => priceSelection(db, account, parseCommercial(suggestionInput, req.body))),
  );
  router.get(
    '/pricing/rules',
    management((account, req) => listRules(db, account, parseCommercial(pageFilters, req.query))),
  );
  router.get(
    '/pricing/rules/:id',
    management((account, req) => getRule(db, account, routeId(req))),
  );
  router.post(
    '/pricing/rules',
    management((account, req) => saveRule(db, account, undefined, parseCommercial(ruleInput, req.body))),
  );
  router.put(
    '/pricing/rules/:id',
    management((account, req) => saveRule(db, account, routeId(req), parseCommercial(ruleInput, req.body))),
  );
  router.get(
    '/prices',
    commercialRoute((account, req) =>
      listSheets(db, account, parseCommercial(day.optional(), req.query['date'])),
    ),
  );
  router.get(
    '/prices/:id/:version',
    commercialRoute((account, req) =>
      getSheet(
        db,
        account,
        routeId(req),
        parseCommercial(z.coerce.number().int().positive(), req.params['version']),
      ),
    ),
  );
  router.post(
    '/prices',
    commercialRoute((account, req) => saveSheet(db, account, undefined, parseCommercial(sheetInput, req.body))),
  );
  router.post(
    '/prices/:id',
    commercialRoute((account, req) =>
      saveSheet(db, account, routeId(req), parseCommercial(sheetInput, req.body)),
    ),
  );
  router.post(
    '/prices/:id/simulate',
    commercialRoute(async (account, req) => {
      const input = parseCommercial(simulationInput, req.body);
      return simulate(await getSheet(db, account, routeId(req), input.version), input);
    }),
  );
  const selection = z.object({ ids: uniqueIds }).strict();
  router.get(
    '/products/catalog',
    commercialRoute((account, req) => listCatalog(db, account, parseCommercial(pageFilters, req.query))),
  );
  router.get(
    '/products/:id',
    commercialRoute((account, req) => getProduct(db, account, routeId(req))),
  );
  router.get(
    '/products',
    commercialRoute((account, req) => listProducts(db, account, parseCommercial(pageFilters, req.query))),
  );
  router.post(
    '/products/selection',
    commercialRoute((account, req) => {
      const { ids } = parseCommercial(selection, req.body);
      return selectProducts(db, account, ids, ids);
    }),
  );
  router.get(
    '/materials',
    commercialRoute((account, req) => listMaterials(db, account, parseCommercial(pageFilters, req.query))),
  );
  router.post(
    '/materials/selection',
    commercialRoute((account, req) => {
      const { ids } = parseCommercial(selection, req.body);
      return selectMaterials(db, account, ids, ids);
    }),
  );
  router.post(
    '/products',
    commercialRoute((account, req) =>
      saveProduct(db, userFiles, account, undefined, parseCommercial(productInput, req.body)),
    ),
  );
  router.put(
    '/products/:id',
    commercialRoute((account, req) =>
      saveProduct(db, userFiles, account, routeId(req), parseCommercial(productInput, req.body)),
    ),
  );
  router.get(
    '/files/:id/preview',
    tenderRoute('Commercial file preview failed:', failure, async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      const file = await commercialPreview(db, userFiles, tenderAccessOf(req).account.id, routeId(req));
      res.set('Content-Type', file.mime);
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Disposition', contentDispositionFor(file.name).replace(/^inline/, 'attachment'));
      res.send(Buffer.from(file.bytes));
    }),
  );
  router.get(
    '/files/:id',
    commercialRoute((account, req) => commercialDownload(db, userFiles, account, routeId(req))),
  );
  const today = () => brasiliaDate(deps.now());
  router.get(
    '/quotes',
    commercialRoute((account, req) =>
      listQuotes(db, account, today(), parseCommercial(quoteFilters, req.query)),
    ),
  );
  router.get(
    '/quotes/:id',
    commercialRoute((account, req) =>
      getQuote(
        db,
        account,
        routeId(req),
        today(),
        parseCommercial(z.coerce.number().int().positive().optional(), req.query['revision']),
      ),
    ),
  );
  router.post(
    '/quotes/calculate',
    commercialRoute(async (account, req) => {
      const input = parseCommercial(quoteCalculation, req.body);
      return quotePrices(
        await getSheet(db, account, input.tableId, input.version),
        input.population ?? null,
        input.months,
        input.lines,
      );
    }),
  );
  router.post(
    '/quotes',
    commercialRoute((account, req) =>
      saveQuote(db, account, req.tendersUser!.id, parseCommercial(quoteInput, req.body)),
    ),
  );
  router.post(
    '/quotes/:id/revisions',
    commercialRoute((account, req) => {
      const { input, ...lock } = parseCommercial(editInput, req.body);
      return saveQuote(db, account, req.tendersUser!.id, input, { id: routeId(req), ...lock });
    }),
  );
  router.post(
    '/quotes/:id/issue',
    commercialRoute((account, req) =>
      issueQuote(
        db,
        userFiles,
        account,
        req.tendersUser!.id,
        routeId(req),
        today(),
        parseCommercial(issueInput, req.body),
      ),
    ),
  );
  router.post(
    '/quotes/:id/status',
    commercialRoute((account, req) =>
      changeStatus(
        db,
        account,
        req.tendersUser!.id,
        routeId(req),
        today(),
        parseCommercial(stateInput, req.body),
      ),
    ),
  );
  return router;
}
