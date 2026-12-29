import { Router, type Request } from 'express';
import { DOWNLOAD_SUBJECTS } from '../domains';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { readDownload, sendDownload } from '../services/preparationDownload';
import { readPreparation, changePreparation } from '../services/preparations';
import { RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

// Exigências do edital, exibidas em Documentos ao escolher um edital de Vou participar.

/** O ZIP lê todos os arquivos do edital: 10 a cada 5 minutos por usuário (em memória, vale por instância do servidor). */
export const DOWNLOAD_RATE_LIMIT = { max: 10, windowMs: 5 * 60_000 };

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
  // GET /api/tenders/preparations/:id/download?conteudo=tudo|habilitacao|declaracoes|empresa|certidoes|contabeis
  router.get(
    '/:id/download',
    userRateLimiter({ ...DOWNLOAD_RATE_LIMIT, message: 'Muitos downloads seguidos. Espere alguns minutos e tente de novo.' }),
    tenderRoute('Preparation download failed', 'Não foi possível montar o ZIP agora. Tente de novo ou baixe por assunto.', async (req, res) => {
      const actor = actorOf(req);
      const subject = DOWNLOAD_SUBJECTS.find((name) => name === req.query['conteudo']);
      if (!subject) throw new RequestInputError('Escolha o que baixar.');
      const download = await readDownload(deps.db, actor, positive(req.params['id']), subject);
      await sendDownload(res, { db: deps.db, storage: deps.userFiles, now: deps.now }, actor, download);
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
