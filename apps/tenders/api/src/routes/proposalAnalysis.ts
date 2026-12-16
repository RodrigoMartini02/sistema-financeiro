import { Router } from 'express';
import { z } from 'zod';
import { requireTenderTitular, tenderAccessOf } from '../middleware/tenderAccess';
import { validate } from '../middleware/validation';
import { getProposalAnalysis, startProposalAnalysis } from '../services/proposalAnalysis';
import { extractProposal } from '../services/proposalAiProvider';
import { getProposalAiKey, getProposalAiSettings, setPreferredProposalProvider, setProposalAiKey } from '../services/proposalAiSettings';
import { PROPOSAL_PROVIDERS } from '../services/proposalAnalysisTypes';
import { readRecord, RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { idParam } from './validators';

const providerSchema = z.enum(PROPOSAL_PROVIDERS);
const keySchema = z.string().trim().min(16).max(512).regex(/^[\x21-\x7e]+$/);

function readProvider(value: unknown) {
  const parsed = providerSchema.safeParse(value);
  if (!parsed.success) throw new RequestInputError('Escolha OpenAI ou Anthropic.');
  return parsed.data;
}

export function proposalAiRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
  router.get('/settings', tenderRoute('Proposal AI settings read failed', 'Não foi possível carregar os provedores.', async (req, res) => {
    res.json({ success: true, data: await getProposalAiSettings(deps.db, tenderAccessOf(req).account.id) });
  }));
  router.put('/settings/preferred', requireTenderTitular, tenderRoute('Proposal AI preferred provider failed', 'Não foi possível salvar o provedor padrão.', async (req, res) => {
    const provider = readProvider(readRecord(req.body, 'Escolha um provedor.').provider);
    res.json({ success: true, data: await setPreferredProposalProvider(deps.db, tenderAccessOf(req).account.id, provider) });
  }));
  router.put('/settings/:provider/key', requireTenderTitular, tenderRoute('Proposal AI key save failed', 'Não foi possível salvar a chave.', async (req, res) => {
    const provider = readProvider(req.params['provider']);
    const key = keySchema.safeParse(readRecord(req.body, 'Informe a chave da API.').apiKey);
    if (!key.success) throw new RequestInputError('Confira a chave de API do provedor.');
    const accountId = tenderAccessOf(req).account.id;
    try {
      res.json({ success: true, data: await setProposalAiKey(deps.db, accountId, provider, key.data) });
    } catch (error) {
      if (error instanceof RequestInputError) throw error;
      console.error('Proposal AI key could not be stored', { accountId, provider });
      throw new RequestInputError('Não foi possível salvar a chave.', 503);
    }
  }));
  router.delete('/settings/:provider/key', requireTenderTitular, tenderRoute('Proposal AI key removal failed', 'Não foi possível remover a chave.', async (req, res) => {
    const provider = readProvider(req.params['provider']);
    res.json({ success: true, data: await setProposalAiKey(deps.db, tenderAccessOf(req).account.id, provider, null) });
  }));
  router.post('/settings/:provider/test', requireTenderTitular, tenderRoute('Proposal AI key test failed', 'Não foi possível testar a integração.', async (req, res) => {
    const provider = readProvider(req.params['provider']);
    const key = await getProposalAiKey(deps.db, tenderAccessOf(req).account.id, provider);
    await extractProposal(provider, key, [{ text: 'Teste de conexão. Sem fontes, itens ou exigências.' }],
      AbortSignal.timeout(15_000), deps.proposalProviderFetch, 256);
    res.json({ success: true, data: { connected: true } });
  }));

  const analysisPath = '/notices/:id/:provider';
  const noticeId = [idParam('id'), validate];
  router.get(analysisPath, noticeId, tenderRoute('Proposal analysis read failed', 'Não foi possível abrir a análise.', async (req, res) => {
    const provider = readProvider(req.params['provider']);
    res.json({ success: true, data: await getProposalAnalysis(deps.db, tenderAccessOf(req).account.id, Number(req.params['id']), provider) });
  }));
  router.post(analysisPath, noticeId, tenderRoute('Proposal analysis start failed', 'Não foi possível iniciar a análise.', async (req, res) => {
    const provider = readProvider(req.params['provider']);
    await startProposalAnalysis(deps, tenderAccessOf(req).account.id, Number(req.params['id']), provider);
    res.status(202).json({ success: true, data: { provider, status: 'running' } });
  }));
  return router;
}
