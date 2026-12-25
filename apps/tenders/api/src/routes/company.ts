import { Router } from 'express';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { readCompanyUpdateInput } from '../services/companyInput';
import { changeCompanyLogo, readCompanyLogo } from '../services/companyLogo';
import {
  applyCompanyLookup, applyCompanyLookupPreview, previewCompanyLookup, readCompanyLookupSelection, readCompanyProfile, updateCompanyProfile,
} from '../services/companyProfile';
import type { TendersApiDeps } from './deps';
import { DEPENDENT_PEOPLE_DENIED, importPartners } from '../services/vaultPeople';
import { RequestInputError } from '../utils/requestInput';
import { tenderRoute } from './handler';

// Os membros autorizados gerenciam o perfil e a logo da própria conta.

/** Consultas ao CNPJ por usuário: 5 a cada 10 minutos (em memória, vale por instância do servidor). */
export const COMPANY_LOOKUP_RATE_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 };

export function companyRoutes(deps: TendersApiDeps, previewSecret: string): Router {
  const router = Router();
  router.get('/logo', tenderRoute('Company logo read failed:', 'Não foi possível carregar o logotipo.', async (req, res) => {
    const data = await readCompanyLogo(deps.userFiles, tenderAccessOf(req).account.id);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data });
  }));

  // GET /api/tenders/company
  router.get(
    '/',
    tenderRoute('Tender company read failed:', 'Não foi possível carregar o perfil da empresa agora.', async (req, res) => {
      const company = await readCompanyProfile(deps.db, tenderAccessOf(req).account.id);
      res.set('Cache-Control', 'private, no-store').json({ success: true, data: { company } });
    }),
  );

  const lookupLimiter = userRateLimiter({
    ...COMPANY_LOOKUP_RATE_LIMIT,
    message: 'Muitas consultas seguidas. Espere alguns minutos e tente de novo.',
  });

  router.post('/partners/preview', lookupLimiter,
    tenderRoute('Partner lookup failed:', 'Não foi possível consultar os sócios agora.', async (req, res) => {
      const { account } = tenderAccessOf(req);
      const { document } = await readCompanyProfile(deps.db, account.id);
      if (!document) throw new RequestInputError('Esta conta não tem CNPJ cadastrado.');
      const source = deps.companyLookup;
      const lookup = source.lookupRegistry?.(document) ?? source.lookupPartners?.(document)
        .then(partners => ({ partners, capital: null, simples: null, mei: null }));
      if (!lookup) throw new RequestInputError('Consulta de sócios indisponível.', 503);
      const registry = await lookup.catch(() => {
        throw new RequestInputError('Não foi possível consultar o quadro societário. Tente novamente.', 503);
      });
      res.set('Cache-Control', 'private, no-store').json({ success: true, data: { cnpj: document, ...registry } });
    }),
  );

  router.post('/partners/import',
    tenderRoute('Partner import failed:', 'Não foi possível importar os sócios.', async (req, res) => {
      const { account, userId, role } = tenderAccessOf(req);
      // Importar sócios cria fichas de outras pessoas: só o titular.
      if (role !== 'TITULAR') throw new RequestInputError(DEPENDENT_PEOPLE_DENIED, 403);
      const data = await importPartners(deps.db, { accountId: account.id, userId }, req.body);
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  // PATCH /api/tenders/company: campo ausente mantém; vazio limpa o que pode ficar vazio.
  router.patch(
    '/',
    tenderRoute('Tender company update failed:', 'Não foi possível salvar o perfil da empresa agora.', async (req, res) => {
      const company = await updateCompanyProfile(deps.db, tenderAccessOf(req).account.id, readCompanyUpdateInput(req.body));
      res.json({ success: true, data: { company } });
    }),
  );

  router.put('/logo', tenderRoute('Company logo upload failed:', 'Não foi possível atualizar o logotipo.', async (req, res) => {
    const data = await changeCompanyLogo(deps.userFiles, tenderAccessOf(req).account.id, req.body);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data });
  }));

  router.delete('/logo', tenderRoute('Company logo removal failed:', 'Não foi possível remover o logotipo.', async (req, res) => {
    const data = await changeCompanyLogo(deps.userFiles, tenderAccessOf(req).account.id, undefined, true);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data });
  }));

  router.post(
    '/lookup/preview',
    lookupLimiter,
    tenderRoute('Tender company lookup preview failed:', 'Não foi possível consultar o CNPJ agora.', async (req, res) => {
      const data = await previewCompanyLookup(deps.db, tenderAccessOf(req).account.id, deps.companyLookup, deps.now(), previewSecret);
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  // O pedido antigo, sem corpo, aplica a consulta inteira.
  router.post(
    '/lookup',
    lookupLimiter,
    tenderRoute('Tender company lookup failed:', 'Não foi possível consultar o CNPJ agora.', async (req, res) => {
      const selection = readCompanyLookupSelection(req.body);
      const accountId = tenderAccessOf(req).account.id;
      const now = deps.now();
      const company = selection
        ? await applyCompanyLookupPreview(deps.db, accountId, now, selection, previewSecret)
        : await applyCompanyLookup(deps.db, accountId, deps.companyLookup, now);
      res.json({ success: true, data: { company } });
    }),
  );

  return router;
}
