import { Router } from 'express';
import { param } from 'express-validator';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { validate } from '../middleware/validation';
import { associateDraft,createProposalAdaptation, getProposalDraft, listProposalDrafts, readProposalDraftInput, saveProposalDraft } from '../services/proposalDrafts';
import { listDocumentTypes } from '../services/documentTypes';
import { listProposalNotices } from '../services/proposalAnalysis';
import { RequestInputError, readRecord } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

export function proposalDraftRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  const validateId = [param('id').isUUID(4).withMessage('Proposta inválida.'), validate];
  router.get('/', tenderRoute('Tender proposals list failed:', 'Não foi possível listar as propostas.', async (req, res) => {
    const data = await listProposalDrafts(deps.db, tenderAccessOf(req).account.id);
    res.json({ success: true, data });
  }));
  router.get('/notices', tenderRoute('Proposal notices list failed:', 'Não foi possível carregar os editais em Vou participar.', async (req, res) => {
    res.json({ success: true, data: await listProposalNotices(deps.db, tenderAccessOf(req).account.id) });
  }));
  router.get('/:id', validateId, tenderRoute('Tender proposal read failed:', 'Não foi possível abrir a proposta.', async (req, res) => {
    const access = tenderAccessOf(req);
    const data = await getProposalDraft(deps.db, access.account.id, String(req.params['id']));
    res.json({ success: true, data });
  }));
  router.post('/:id/adaptation', validateId, tenderRoute('Tender proposal adaptation failed:', 'Não foi possível criar a readequada.', async (req, res) => {
    const access = tenderAccessOf(req);
    const { revision } = readRecord(req.body, 'Pedido inválido');
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) {
      throw new RequestInputError('Salve a proposta original antes de criar uma readequada.');
    }
    const data = await createProposalAdaptation(deps.db, access.account.id, String(req.params['id']), revision);
    res.json({ success: true, data });
  }));
  router.put('/:id', validateId, tenderRoute('Tender proposal save failed:', 'Não foi possível salvar a proposta.', async (req, res) => {
    const access = tenderAccessOf(req);
    const input = readProposalDraftInput(req.body, await listDocumentTypes(deps.db, access.account.id));
    const data = await saveProposalDraft(deps.db, access.account.id, String(req.params['id']), input);
    res.json({ success: true, data });
  }));
  router.post('/:id/notice',validateId,tenderRoute('Associate draft','Não foi possível vincular a proposta.',async(req,res)=>{
    const {noticeId,revision}=readRecord(req.body,'Pedido inválido');
    if(typeof noticeId!=='number'||!Number.isSafeInteger(noticeId)||noticeId<1||typeof revision!=='number'||!Number.isSafeInteger(revision))throw new RequestInputError('Confira o edital e a proposta.');
    res.json({success:true,data:await associateDraft(deps.db,tenderAccessOf(req).account.id,String(req.params['id']),noticeId,revision)});
  }));
  return router;
}
