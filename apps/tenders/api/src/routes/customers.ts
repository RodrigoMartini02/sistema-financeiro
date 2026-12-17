import { Router } from 'express';
import { z } from 'zod';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { customerInput, customerId, cnpj, parseCustomer } from '../services/customerInput';
import {
  getCustomer,
  saveCustomer,
  searchCustomers,
  customerMunicipalities,
  customerHistory,
  linkNotice,
  noticeCustomer,
} from '../services/customers';
import { RequestInputError } from '../utils/requestInput';
import { CompanyNotFoundError, CompanyLookupUnavailableError } from '../services/companyLookup';
import type { Request } from 'express';

// A tela anterior exige CNPJ em texto e uma lista de documentos no histórico.
// Não devolver um histórico vazio fictício nem uma ficha que essa tela não consegue abrir.
function requireCustomerV2(req: Request) {
  if (req.query['v'] !== '2')
    throw new RequestInputError('O cadastro de clientes foi atualizado. Recarregue a página para continuar.', 409);
}

export function customerRoutes({ db, companyLookup }: TendersApiDeps) {
  const router = Router();
  const route = (fn: (account: number, req: Request) => Promise<unknown>) =>
    tenderRoute(
      'Customers request failed:',
      'Não foi possível concluir a operação de clientes.',
      async (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        res.json({ success: true, data: await fn(tenderAccessOf(req).account.id, req) });
      },
    );
  const page = z.coerce.number().int().min(0).max(100000).default(0);
  const noticeId = z.coerce.number().int().positive().safe();
  const search = z.object({
    q: z.string().trim().max(120).default(''),
    archived: z.enum(['true', 'false']).default('false'),
    page,
  });
  router.get(
    '/municipalities',
    route((account) => customerMunicipalities(db, account)),
  );
  router.get(
    '/',
    route(async (account, req) => {
      const filters = parseCustomer(
        search.extend({
          parentId: customerId.optional(),
          municipality: z.string().trim().max(205).optional(),
        }),
        req.query,
      );
      const rows = await searchCustomers(
        db,
        account,
        filters.q,
        filters.archived === 'true',
        filters.page,
        filters.parentId,
        filters.municipality,
      );
      if (rows.some((row) => !row.cnpj)) requireCustomerV2(req);
      return rows;
    }),
  );
  router.get(
    '/lookup/:cnpj',
    userRateLimiter({ max: 15, windowMs: 60000, message: 'Aguarde para consultar novamente.' }),
    route(async (_, req) => {
      const number = parseCustomer(cnpj, req.params['cnpj']);
      try {
        const {
          legalName,
          tradeName,
          street,
          number: streetNumber,
          complement,
          district,
          city,
          state,
          zipCode,
          email,
          phone,
        } = await companyLookup.lookup(number);
        return {
          legalName,
          tradeName,
          street,
          number: streetNumber,
          complement,
          district,
          city,
          state,
          zipCode,
          email,
          phone,
        };
      } catch (error) {
        if (error instanceof CompanyNotFoundError || error instanceof CompanyLookupUnavailableError)
          throw new RequestInputError(
            'Consulta indisponível ou CNPJ não encontrado. Preencha a ficha manualmente.',
            422,
          );
        throw error;
      }
    }),
  );
  router.get(
    '/notices/:notice',
    route((account, req) => noticeCustomer(db, account, parseCustomer(noticeId, req.params['notice']))),
  );
  router.put(
    '/notices/:notice',
    route((account, req) => {
      const input = parseCustomer(
        z.object({ customerId: customerId.nullable(), confirmMismatch: z.boolean() }).strict(),
        req.body,
      );
      return linkNotice(
        db,
        account,
        parseCustomer(noticeId, req.params['notice']),
        input.customerId,
        input.confirmMismatch,
      );
    }),
  );
  router.get(
    '/:id/history',
    route((account, req) => {
      requireCustomerV2(req);
      return customerHistory(
        db,
        account,
        parseCustomer(customerId, req.params['id']),
        parseCustomer(page, req.query['page']),
      );
    }),
  );
  router.get(
    '/:id',
    route(async (account, req) => {
      const customer = await getCustomer(db, account, parseCustomer(customerId, req.params['id']));
      if (!customer.cnpj) requireCustomerV2(req);
      return customer;
    }),
  );
  router.post(
    '/',
    route((account, req) => saveCustomer(db, account, undefined, parseCustomer(customerInput, req.body))),
  );
  router.put(
    '/:id',
    route((account, req) =>
      saveCustomer(
        db,
        account,
        parseCustomer(customerId, req.params['id']),
        parseCustomer(customerInput, req.body),
      ),
    ),
  );
  return router;
}
