import { Router } from 'express';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { archiveDocumentType, createDocumentType, listDocumentTypes, updateDocumentType } from '../services/documentTypes';
import { readRecord } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';

// Tipos de documento da conta: os mesmos membros que gerenciam o acervo cadastram, editam e arquivam.
export function documentTypeRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  const accountOf = (req: Parameters<typeof tenderAccessOf>[0]) => tenderAccessOf(req).account.id;
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  router.get('/', tenderRoute('Document types list failed:', 'Não foi possível carregar os tipos de documento.',
    async (req, res) => {
      res.json({ success: true, data: await listDocumentTypes(deps.db, accountOf(req)) });
    }));
  router.post('/', tenderRoute('Document type create failed:', 'Não foi possível criar o tipo de documento.',
    async (req, res) => {
      res.status(201).json({ success: true, data: await createDocumentType(deps.db, accountOf(req), req.body) });
    }));
  router.put('/:id', tenderRoute('Document type update failed:', 'Não foi possível salvar o tipo de documento.',
    async (req, res) => {
      res.json({ success: true, data: await updateDocumentType(deps.db, accountOf(req), String(req.params['id']), req.body) });
    }));
  router.patch('/:id/archive', tenderRoute('Document type archive failed:', 'Não foi possível arquivar o tipo de documento.',
    async (req, res) => {
      const archived = readRecord(req.body, 'Confira o pedido.')['archived'] !== false;
      res.json({ success: true, data: await archiveDocumentType(deps.db, accountOf(req), String(req.params['id']), archived) });
    }));
  return router;
}
