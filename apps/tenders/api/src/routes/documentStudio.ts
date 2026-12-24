import { Router } from 'express';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { studioId } from '../services/documentInput';
import {
  addStudioImage,
  studioFilters,
  listStudio,
  openStudio,
  saveStudio,
  studioImage,
  studioPdf,
} from '../services/documentStudio';
import { RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

function readId(value: unknown) {
  const parsed = studioId.safeParse(value);
  if (!parsed.success) throw new RequestInputError('Identificador inválido.');
  return parsed.data;
}
function pageNumber(value: unknown) {
  if (value === undefined) return 0;
  if (typeof value !== 'string' || !/^\d{1,8}$/.test(value)) throw new RequestInputError('Página inválida.');
  return Number(value);
}
export function documentStudioRoutes({ db, userFiles }: TendersApiDeps) {
  const router = Router();
  const route = (label: string, handler: Parameters<typeof tenderRoute>[2]) =>
    tenderRoute('Studio ' + label + ' failed:', 'Não foi possível concluir a operação em Documentos.', handler);
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get(
    '/',
    route('list', async (req, res) => {
      const filters = studioFilters.safeParse(req.query);
      if (!filters.success) throw new RequestInputError('Filtros inválidos.');
      const data = await listStudio(
        db,
        tenderAccessOf(req).account.id,
        pageNumber(req.query['page']),
        req.query['history'] ? readId(req.query['history']) : undefined,
        filters.data,
      );
      res.json({ success: true, data });
    }),
  );
  router.post(
    '/images',
    userRateLimiter({ max: 40, windowMs: 60000, message: 'Aguarde um minuto para enviar mais imagens.' }),
    route('upload', async (req, res) => {
      res.json({ success: true, data: await addStudioImage(userFiles, tenderAccessOf(req).account.id, req.body) });
    }),
  );
  router.get(
    '/images/:hash',
    route('image', async (req, res) => {
      const bytes = await studioImage(userFiles, tenderAccessOf(req).account.id, String(req.params['hash']));
      res
        .attachment(bytes[0] === 137 ? 'imagem.png' : 'imagem.jpg')
        .set('X-Content-Type-Options', 'nosniff')
        .send(bytes);
    }),
  );
  router.get(
    '/:id/pdf',
    route('pdf', async (req, res) => {
      const bytes = await studioPdf(db, userFiles, tenderAccessOf(req).account.id, readId(req.params['id']));
      res.attachment('documento.pdf').send(bytes);
    }),
  );
  router.get(
    '/:id',
    route('read', async (req, res) => {
      const data = await openStudio(
        db,
        tenderAccessOf(req).account.id,
        readId(req.params['id']),
        pageNumber(req.query['revision']),
      );
      res.json({ success: true, data });
    }),
  );
  router.put(
    '/:id',
    route('save', async (req, res) => {
      const data = await saveStudio(
        db,
        userFiles,
        tenderAccessOf(req).account.id,
        readId(req.params['id']),
        req.body,
        tenderAccessOf(req).userId,
        tenderAccessOf(req).role,
      );
      res.json({ success: true, data });
    }),
  );
  return router;
}
