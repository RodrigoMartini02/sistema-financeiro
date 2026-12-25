import { Router, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { expenseAlerts } from '../db/schema';
import { authenticate } from '../middleware/auth';
import { listExpenseNotifications } from '../services/expenseAlerts';
import { errorLogDetails } from '../utils/errorLog';
import { readQueryId, sendRequestError } from '../utils/requestInput';

const router = Router();

// GET /api/notificacoes?conta_id= — alertas de vencimento do usuario logado,
// so da conta ativa (listExpenseNotifications valida a conta).
router.get('/', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const accountId = readQueryId((req.query as Record<string, unknown>)['conta_id'], 'Conta inválida');
    res.json({ success: true, data: await listExpenseNotifications(req.user!.id, accountId) });
  } catch (error) {
    sendRequestError(res, error, 'List notifications error:', req.user?.id, 'Failed to list notifications');
  }
});

// PUT /api/notificacoes/:id/ler — marca uma notificacao como lida. So o
// dono do alerta pode marca-la (sem escopo de familia: notificacao e sempre
// pessoal, diferente de lancamento).
router.put('/:id/ler', authenticate, async (req: Request, res: Response): Promise<void> => {
  try {
    const alertId = parseInt(req.params['id']!);

    const [updated] = await db
      .update(expenseAlerts)
      .set({ status: 'read', readAt: new Date(), updatedAt: new Date() })
      .where(and(eq(expenseAlerts.id, alertId), eq(expenseAlerts.userId, req.user!.id)))
      .returning({ id: expenseAlerts.id });

    if (!updated) {
      res.status(404).json({ success: false, message: 'Notification not found' });
      return;
    }

    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('Mark notification as read error:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Failed to update notification' });
  }
});

export default router;
