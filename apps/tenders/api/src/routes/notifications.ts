import { Router } from 'express';
import { RequestInputError } from '../utils/requestInput';
import { NOTIFICATION_CATEGORIES } from '../domains';
import { validate } from '../middleware/validation';
import { tenderAccessOf } from '../middleware/tenderAccess';
import {
  countUnreadNotifications,
  listNotificationGroup,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  readNotificationPreferences,
  saveNotificationPreference,
} from '../services/notificationInbox';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readPagination } from './requestReaders';
import { idParam, paginationQuery } from './validators';

// Notificações da pessoa logada, na conta da requisição (escopo, seção 8.3).

export function notificationRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  const requesterOf = (req: Parameters<typeof tenderAccessOf>[0]) => {
    const access = tenderAccessOf(req);
    return { accountId: access.account.id, userId: access.userId };
  };

  // GET /api/tenders/notifications?page=&perPage=
  router.get(
    '/',
    [...paginationQuery(), validate],
    tenderRoute('Tender notification list failed:', 'Não foi possível carregar as notificações agora.', async (req, res) => {
      const { page, perPage } = readPagination(req.query as Record<string, unknown>);
      const category = NOTIFICATION_CATEGORIES.find((item) => item === req.query['category']);
      if (req.query['category'] !== undefined && !category) throw new RequestInputError('Tipo de notificação inválido.');
      res.json({ success: true, data: await listNotifications(deps.db, requesterOf(req), page, perPage, {
        category, grouped: req.query['grouped'] === 'true', unread: req.query['unread'] === 'true',
      }) });
    }),
  );

  router.get('/preferences',
    tenderRoute('Tender notification preferences failed:', 'Não foi possível carregar as preferências.', async (req, res) => {
      res.json({ success: true, data: await readNotificationPreferences(deps.db, requesterOf(req)) });
    }));
  router.put('/preferences',
    tenderRoute('Tender notification preference save failed:', 'Não foi possível salvar a preferência.', async (req, res) => {
      const { bell, email, digest } = req.body ?? {};
      const category = NOTIFICATION_CATEGORIES.find((item) => item === req.body?.category);
      if (!category || typeof bell !== 'boolean' || typeof email !== 'boolean' || typeof digest !== 'boolean') {
        throw new RequestInputError('Informe a categoria e os canais de notificação.');
      }
      res.json({ success: true, data: await saveNotificationPreference(deps.db, requesterOf(req), { category, bell, email, digest }) });
    }));

  // GET /api/tenders/notifications/count → { unread }, consultado pelo sino a cada 60 s
  router.get(
    '/count',
    tenderRoute('Tender notification count failed:', 'Não foi possível contar as notificações agora.', async (req, res) => {
      res.json({ success: true, data: { unread: await countUnreadNotifications(deps.db, requesterOf(req)) } });
    }),
  );

  router.get('/:id/group', [idParam(), validate],
    tenderRoute('Tender notification group failed:', 'Não foi possível abrir os avisos agrupados.', async (req, res) => {
      res.json({ success: true, data: await listNotificationGroup(deps.db, requesterOf(req), Number(req.params['id'])) });
    }));

  router.patch(
    '/:id/read',
    [idParam(), validate],
    tenderRoute('Tender notification read failed:', 'Não foi possível marcar a notificação agora.', async (req, res) => {
      await markNotificationRead(deps.db, requesterOf(req), Number(req.params['id']), req.query['grouped'] === 'true');
      res.json({ success: true, data: { id: Number(req.params['id']) } });
    }),
  );

  router.post(
    '/mark-all-read',
    tenderRoute('Tender notification mark-all failed:', 'Não foi possível marcar as notificações agora.', async (req, res) => {
      res.json({ success: true, data: { updated: await markAllNotificationsRead(deps.db, requesterOf(req)) } });
    }),
  );

  return router;
}
