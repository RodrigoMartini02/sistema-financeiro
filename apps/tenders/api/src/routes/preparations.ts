import { Router, type Request } from 'express';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { readPreparation, changePreparation } from '../services/preparations';
import { RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

// Exigências do edital, exibidas em Documentos ao escolher um edital de Vou participar.
function positive(value: unknown) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestInputError('Identificador inválido.');
  return id;
}
function actorOf(req: Request) {
  const { account, userId, role } = tenderAccessOf(req);
  return { accountId: account.id, userId, role };
}
export function preparationRoutes(deps: TendersApiDeps) {
  const router = Router();
  const route = (handler: Parameters<typeof tenderRoute>[2]) =>
    tenderRoute('Preparation failed', 'Não foi possível concluir a operação nas exigências do edital.', handler);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get(
    '/:id',
    route(async (req, res) => {
      res.json({ success: true, data: await readPreparation(deps.db, actorOf(req), positive(req.params['id']), !!deps.userFiles) });
    }),
  );
  router.post(
    '/:id',
    route(async (req, res) => {
      const actor = actorOf(req),
        id = positive(req.params['id']);
      await changePreparation(deps.db, actor, id, req.body);
      res.json({ success: true, data: await readPreparation(deps.db, actor, id, !!deps.userFiles) });
    }),
  );
  return router;
}
