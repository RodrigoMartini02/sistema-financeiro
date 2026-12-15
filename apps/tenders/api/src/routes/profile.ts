import { Router, type Request } from 'express';
import type { TendersUser } from '../middleware/authenticate';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { signTendersToken, type TendersAuthConfig } from '../services/authTokens';
import { readProfileEmailConfirmation, readProfileEmailRequest, readProfileUpdateInput } from '../services/memberInput';
import { readProfile, toProfileView, updateProfile, updateProfileWithPassword, type ProfileRecord, type ProfileView } from '../services/profile';
import {
  confirmProfileEmailChange, discardProfileEmailChange, PROFILE_EMAIL_VALIDITY_MINUTES, readPendingProfileEmail, startProfileEmailChange,
} from '../services/profileEmail';
import type { ProfileEmailChangeSender } from '../services/recoveryEmail';
import { changeUserPhoto, photoLink, readPhotoUpload } from '../services/userPhoto';
import { logAuthFailure } from '../utils/authLogging';
import { RequestInputError } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { authRoute } from './authHandler';
import { tenderRoute } from './handler';

const RECENT_LOGIN_SECONDS = 15 * 60;

export const limitProfilePasswordChanges = userRateLimiter({
  max: 5, windowMs: 10 * 60 * 1000, message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
});

const limitProfileEmailRequests = userRateLimiter({
  max: 5, windowMs: 10 * 60 * 1000, message: 'Muitos pedidos de confirmação. Tente novamente em alguns minutos.',
});

export function isRecentProfileLogin(authenticatedAt: number | null): authenticatedAt is number {
  const now = Math.floor(Date.now() / 1000);
  return authenticatedAt !== null && authenticatedAt <= now && now - authenticatedAt <= RECENT_LOGIN_SECONDS;
}

// Perfil próprio, protegido pela autenticação e pela trava de acesso ao módulo.
export function profileRoutes(
  deps: Pick<TendersApiDeps, 'db' | 'userFiles'> & Partial<Pick<TendersApiDeps, 'now'>>,
  authConfig: TendersAuthConfig,
  sendProfileEmailChange?: ProfileEmailChangeSender,
): Router {
  const router = Router();
  const now = deps.now ?? (() => new Date());

  const toView = async (record: ProfileRecord): Promise<ProfileView> =>
    toProfileView(record, await photoLink(deps.userFiles, record.photoKey));

  const sessionUser = (req: { tendersUser?: TendersUser }): TendersUser => {
    if (!req.tendersUser) {
      throw new Error('authenticate não rodou antes da rota');
    }
    return req.tendersUser;
  };

  const emailScope = (req: Request) => {
    const session = sessionUser(req);
    return { userId: session.id, accountId: tenderAccessOf(req).account.id, passwordVersion: session.passwordVersion };
  };

  router.get(
    '/',
    tenderRoute('Tender profile read failed:', 'Não foi possível carregar o perfil agora.', async (req, res) => {
      res.json({ success: true, data: { profile: await toView(await readProfile(deps.db, sessionUser(req).id)) } });
    }),
  );

  router.patch(
    '/',
    (req, res, next) => {
      if (req.body?.newPassword) limitProfilePasswordChanges(req, res, next);
      else next();
    },
    authRoute('update-profile', 'Não foi possível salvar o perfil agora.', async (req, res) => {
      const input = readProfileUpdateInput(req.body);
      const session = sessionUser(req);
      if (input.newPassword === undefined) {
        const profile = await updateProfile(deps.db, session.id, input);
        res.json({ success: true, data: { profile: await toView(profile) } });
        return;
      }

      const { authenticatedAt } = session;
      // A renovação do token preserva a data do login original.
      if (!isRecentProfileLogin(authenticatedAt)) {
        res.status(403).json({
          success: false, code: 'PASSWORD_REAUTH_REQUIRED', message: 'Entre novamente para alterar a senha.',
        });
        return;
      }
      const { profile, user } = await updateProfileWithPassword(deps.db, session, input, input.newPassword);
      res.set('Cache-Control', 'no-store').json({
        success: true, data: { profile: await toView(profile), token: signTendersToken(user, authConfig, authenticatedAt) },
      });
    }),
  );

  router.get('/email', authRoute('read-profile-email', 'Não foi possível consultar a troca de e-mail.', async (req, res) => {
    const pending = await readPendingProfileEmail(deps.db, emailScope(req), now());
    res.set('Cache-Control', 'no-store').json({ success: true, data: { pending } });
  }));

  router.post('/email', limitProfileEmailRequests, authRoute('request-profile-email', 'Não foi possível iniciar a troca de e-mail.', async (req, res) => {
    if (!sendProfileEmailChange) throw new RequestInputError('O envio de confirmação de e-mail está indisponível.', 503);
    const input = readProfileEmailRequest(req.body);
    const scope = emailScope(req);
    const { pending, name, code } = await startProfileEmailChange(deps.db, scope, input, authConfig.jwtSecret, now());
    try {
      await sendProfileEmailChange({
        to: pending.email, name, subject: 'Confirme seu novo e-mail',
        text: `Use o código ${code} para confirmar seu novo e-mail de login em Licitações. Ele vale por ${PROFILE_EMAIL_VALIDITY_MINUTES} minutos.`,
      });
    } catch {
      logAuthFailure('request-profile-email');
      await discardProfileEmailChange(deps.db, scope, pending.requestId);
      throw new RequestInputError('Não foi possível enviar o código. Tente novamente em instantes.', 502);
    }
    res.status(201).set('Cache-Control', 'no-store').json({ success: true, data: { pending } });
  }));

  router.post('/email/confirm', authRoute('confirm-profile-email', 'Não foi possível confirmar o novo e-mail.', async (req, res) => {
    const input = readProfileEmailConfirmation(req.body);
    const change = await confirmProfileEmailChange(deps.db, emailScope(req), input, authConfig.jwtSecret, now());
    const token = signTendersToken(change.user, authConfig, sessionUser(req).authenticatedAt ?? undefined);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { profile: await toView(change.profile), token } });
    if (sendProfileEmailChange) {
      void sendProfileEmailChange({
        to: change.previousEmail, name: change.profile.name, subject: 'E-mail de login alterado',
        text: 'O e-mail de login da sua conta de Licitações foi alterado. Se você não fez essa alteração, entre em contato com o suporte.',
      }).catch(() => logAuthFailure('profile-email-notification'));
    }
  }));

  // PUT /api/tenders/profile/photo { image }
  router.put(
    '/photo',
    tenderRoute('Tender profile photo failed:', 'Não foi possível salvar a foto agora.', async (req, res) => {
      const userId = sessionUser(req).id;
      await changeUserPhoto(deps.db, deps.userFiles, userId, readPhotoUpload(req.body));
      res.json({ success: true, data: { profile: await toView(await readProfile(deps.db, userId)) } });
    }),
  );

  // DELETE /api/tenders/profile/photo
  router.delete(
    '/photo',
    tenderRoute('Tender profile photo removal failed:', 'Não foi possível remover a foto agora.', async (req, res) => {
      const userId = sessionUser(req).id;
      await changeUserPhoto(deps.db, deps.userFiles, userId, null);
      res.json({ success: true, data: { profile: await toView(await readProfile(deps.db, userId)) } });
    }),
  );

  return router;
}
