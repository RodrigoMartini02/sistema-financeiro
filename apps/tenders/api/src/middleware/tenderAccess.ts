import type { NextFunction, Request, Response } from 'express';
import type { TendersDb } from '../collector/database';
import { resolveTenderAccess, type TenderAccess } from '../services/access';
import { listRequiredDocuments } from '../services/requiredDocuments';
import { errorLogDetails } from '../utils/errorLog';
import { measureTenderRequest } from '../utils/serverTiming';

declare global {
  namespace Express {
    interface Request {
      /** Conta e papel no módulo de Licitações, resolvidos por requireTenderAccess. */
      tenderAccess?: TenderAccess;
    }
  }
}

const MEMBER_WITHOUT_ACCESS = 'Seu acesso ao módulo de Licitações ainda não foi liberado pelo titular da conta.';
const TITULAR_ONLY = 'Só o titular da conta pode fazer isso no módulo de Licitações.';
const ACCESS_CHECK_FAILED = 'Não foi possível conferir o acesso ao módulo agora. Tente de novo em instantes.';
const SUBSCRIPTION_EXPIRED_TITULAR = 'A assinatura de Licitações desta conta venceu. Assine para continuar.';
const SUBSCRIPTION_EXPIRED_MEMBER = 'A assinatura de Licitações da conta venceu. Peça ao titular para renovar.';

/** Código do 403 de quem tem documento obrigatório faltando ou vencido (task F): o app volta à tela de pendências. */
export const TENDERS_DOCUMENTS_PENDING = 'TENDERS_DOCUMENTS_PENDING';
const DOCUMENTS_PENDING = 'Há documentos obrigatórios faltando ou vencidos. Anexe-os para continuar.';
const DOCUMENTS_CHECK_FAILED = 'Não foi possível conferir os documentos obrigatórios agora. Tente de novo em instantes.';
/** Quem está em dia não é conferido de novo a cada pedido: a conferência vale por um minuto. */
const COMPLETE_TTL_MS = 60_000;

/** Código do 402: o app mostra a assinatura ao titular e o aviso ao dependente. */
export const TENDERS_SUBSCRIPTION_EXPIRED = 'TENDERS_SUBSCRIPTION_EXPIRED';
const HTTP_PAYMENT_REQUIRED = 402;

const MAX_INTEGER_ID = 2_147_483_647;

/** `accountId` da query: ausente vira null; fora de inteiro positivo, inválido. Só pode repetir a conta da pessoa. */
export function readAccountIdParam(value: unknown): number | null | 'invalid' {
  if (value === undefined || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    return 'invalid';
  }
  const id = Number(value);
  return id > 0 && id <= MAX_INTEGER_ID ? id : 'invalid';
}

/** Mesma resposta da rota inexistente do server.ts: quem não tem o módulo não descobre que ele existe. */
export function respondRouteNotFound(req: Request, res: Response): void {
  res.status(404).json({ success: false, message: 'Route not found', path: req.originalUrl.split('?')[0] });
}

/**
 * Conta sem o módulo, inativa ou alheia: 404. Dependente sem acesso: 403. Assinatura vencida: 402. A conta é sempre a da
 * pessoa: um `accountId` diferente dela dá 404, como uma conta que não existe.
 */
export function createRequireTenderAccess(db: TendersDb) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.tendersUser) {
      res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
      return;
    }
    const requestedAccountId = readAccountIdParam(req.query['accountId']);
    if (requestedAccountId === 'invalid') {
      res.status(400).json({
        success: false,
        message: 'Validation error',
        errors: [{ field: 'accountId', message: 'Conta inválida' }],
      });
      return;
    }

    try {
      const requester = req.tendersUser;
      const result = await measureTenderRequest(req)('authorization', () => resolveTenderAccess(db, requester));
      const resolvedAccountId = result.allowed ? result.access.account.id
        : result.reason === 'subscriptionExpired' ? result.account.id : null;
      if (requestedAccountId !== null && requestedAccountId !== resolvedAccountId) {
        respondRouteNotFound(req, res);
        return;
      }
      if (!result.allowed) {
        if (result.reason === 'memberWithoutAccess') {
          res.status(403).json({ success: false, message: MEMBER_WITHOUT_ACCESS });
          return;
        }
        if (result.reason === 'subscriptionExpired') {
          res.status(HTTP_PAYMENT_REQUIRED).json({
            success: false,
            code: TENDERS_SUBSCRIPTION_EXPIRED,
            message: result.role === 'TITULAR' ? SUBSCRIPTION_EXPIRED_TITULAR : SUBSCRIPTION_EXPIRED_MEMBER,
            data: { role: result.role, account: result.account },
          });
          return;
        }
        respondRouteNotFound(req, res);
        return;
      }
      req.tenderAccess = result.access;
      next();
    } catch (error) {
      console.error('Tender access check failed:', { userId: req.tendersUser.id, ...errorLogDetails(error) });
      res.status(500).json({ success: false, message: ACCESS_CHECK_FAILED });
    }
  };
}

/**
 * Áreas que exigem os documentos obrigatórios em dia: preparar a licitação (preparação, rascunhos de proposta, estúdio de
 * documentos e a análise por IA) e o Comercial (clientes, produtos, preços e orçamentos). A consulta (editais, contratos,
 * concorrentes, buscas, avisos e painel), o cofre, o perfil, a empresa e a equipe ficam livres com pendência.
 */
const DOCUMENT_GATED_PREFIXES = ['/preparations', '/proposal-drafts', '/document-studio', '/proposal-ai', '/customers', '/commercial'];

export function requiresCompleteDocuments(path: string): boolean {
  return DOCUMENT_GATED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'));
}

/** Bloqueio por documento obrigatório (task F, revisto em 26/12): com pendência, só as áreas de preparação e o Comercial esperam. */
export function createRequireRequiredDocuments(db: TendersDb, now: () => Date) {
  const completeUntil = new Map<string, number>();
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!requiresCompleteDocuments(req.path)) {
      next();
      return;
    }
    const access = tenderAccessOf(req);
    const key = `${access.account.id}:${access.userId}`;
    const instant = now();
    if ((completeUntil.get(key) ?? 0) > instant.getTime()) {
      next();
      return;
    }
    try {
      const actor = { accountId: access.account.id, userId: access.userId, role: access.role };
      const { pending } = await measureTenderRequest(req)('documents', () => listRequiredDocuments(db, actor, instant));
      if (pending > 0) {
        completeUntil.delete(key);
        res.status(403).json({ success: false, code: TENDERS_DOCUMENTS_PENDING, message: DOCUMENTS_PENDING, data: { pending } });
        return;
      }
      completeUntil.set(key, instant.getTime() + COMPLETE_TTL_MS);
      next();
    } catch (error) {
      console.error('Tender required documents check failed:', { userId: access.userId, ...errorLogDetails(error) });
      res.status(500).json({ success: false, message: DOCUMENTS_CHECK_FAILED });
    }
  };
}

/** Acesso resolvido pela trava do módulo; as rotas só rodam depois dela. */
export function tenderAccessOf(req: Request): TenderAccess {
  if (!req.tenderAccess) {
    throw new Error('requireTenderAccess não rodou antes da rota');
  }
  return req.tenderAccess;
}

/** Equipe e configurações do módulo: só o titular da conta. */
export function requireTenderTitular(req: Request, res: Response, next: NextFunction): void {
  if (tenderAccessOf(req).role !== 'TITULAR') {
    res.status(403).json({ success: false, message: TITULAR_ONLY });
    return;
  }
  next();
}

/** Operação da coleta: só o administrador da plataforma. */
export function requireTenderPlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!tenderAccessOf(req).isPlatformAdmin) {
    res.status(403).json({ success: false, message: 'Acesso restrito ao administrador da plataforma.' });
    return;
  }
  next();
}
