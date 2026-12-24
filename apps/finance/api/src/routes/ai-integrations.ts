import { Request, Response, Router } from 'express';
import { authenticate, requireAdmin } from '../middleware/auth';
import {
  AiIntegrationInputError,
  listAiIntegrationSettings,
  saveAiIntegration,
  testAiIntegration,
} from '../services/aiIntegrations';
import { errorLogDetails } from '../utils/errorLog';

const router = Router();

router.get('/', authenticate, requireAdmin, async (_req: Request, res: Response): Promise<void> => {
  try {
    res.json({ success: true, data: await listAiIntegrationSettings() });
  } catch (error) {
    console.error('List AI integrations failed:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Não foi possível carregar as integrações de IA.' });
  }
});

router.put('/:provider', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    const saved = await saveAiIntegration({
      provider: req.params['provider'],
      model: body['modelo'],
      apiKey: body['token'],
      enabled: body['ativo'],
      primary: body['principal'],
      updatedByUserId: req.user!.id,
    });
    res.json({ success: true, data: saved });
  } catch (error) {
    if (error instanceof AiIntegrationInputError) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    console.error('Save AI integration failed:', errorLogDetails(error));
    res.status(500).json({ success: false, message: 'Não foi possível salvar a integração de IA.' });
  }
});

router.post('/test', authenticate, requireAdmin, async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body as Record<string, unknown>;
    await testAiIntegration({ provider: body['provedor'], model: body['modelo'], apiKey: body['token'] });
    res.json({ success: true, message: 'Integração testada com sucesso.' });
  } catch (error) {
    if (error instanceof AiIntegrationInputError) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    console.error('Test AI integration failed:', errorLogDetails(error));
    res.status(400).json({ success: false, message: 'Não foi possível validar esta integração.' });
  }
});

export default router;
