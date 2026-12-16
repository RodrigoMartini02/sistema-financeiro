import { Router, type Request } from 'express';
import { pipeline } from 'node:stream/promises';
import { and, eq } from 'drizzle-orm';
import { preparations as history } from '../db/schema';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { preparationSummaries, readPreparation, changePreparation } from '../services/preparations';
import { streamPackage } from '../services/preparationZip';
import { readVaultDocumentFile } from '../services/vaultDocuments';
import { RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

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
    tenderRoute('Preparation failed', 'Não foi possível concluir a operação na preparação.', handler);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get(
    '/',
    route(async (req, res) => {
      const actor = actorOf(req);
      const ids = String(req.query['ids'] ?? '')
        .split(',')
        .map(positive);
      if (ids.length > 300) throw new RequestInputError('Muitos editais.');
      res.json({ success: true, data: await preparationSummaries(deps.db, actor, ids) });
    }),
  );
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
  router.get(
    '/:id/packages/:revision',
    route(async (req, res) => {
      const actor = actorOf(req),
        noticeId = positive(req.params['id']);
      const [entry] = await deps.db
        .select({ state: history.state })
        .from(history)
        .where(
          and(
            eq(history.accountId, actor.accountId),
            eq(history.noticeId, noticeId),
            eq(history.revision, positive(req.params['revision'])),
          ),
        );
      const files = entry?.state.package;
      if (!files?.length) throw new RequestInputError('Pacote não encontrado.', 404);
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const vault = { db: deps.db, storage: deps.userFiles, now: deps.now };
      res.attachment('Edital_' + noticeId + '.zip');
      try {
        await pipeline(
          streamPackage(files, async (id) => (await readVaultDocumentFile(vault, actor, id, controller.signal)).bytes),
          res,
        );
      } catch (error) {
        if (!res.headersSent && !res.destroyed) throw error;
        res.destroy();
      }
    }),
  );
  return router;
}
