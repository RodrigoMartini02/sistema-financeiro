import { Router } from 'express';
import type { TendersUser } from '../middleware/authenticate';
import { requireTenderTitular } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { signTendersToken, type TendersAuthConfig } from '../services/authTokens';
import { readProfileUpdateInput } from '../services/memberInput';
import { readProfile, toProfileView, updateProfile, updateProfileWithPassword, type ProfileRecord, type ProfileView } from '../services/profile';
import { changeUserPhoto, photoLink, readPhotoUpload } from '../services/userPhoto';
import type { TendersApiDeps } from './deps';
import { authRoute } from './authHandler';
import { tenderRoute } from './handler';

const RECENT_LOGIN_SECONDS = 15 * 60;

export const limitProfilePasswordChanges = userRateLimiter({
  max: 5, windowMs: 10 * 60 * 1000, message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
});

export function isRecentProfileLogin(authenticatedAt: number | null): authenticatedAt is number {
  const now = Math.floor(Date.now() / 1000);
  return authenticatedAt !== null && authenticatedAt <= now && now - authenticatedAt <= RECENT_LOGIN_SECONDS;
}

// Perfil do próprio titular da conta: nome, sobrenome, telefone e foto. O usuário é sempre o da sessão
// (`req.tendersUser`), nunca um identificador vindo do cliente. Só o titular: o colaborador não tem perfil próprio
// nesta entrega (e as rotas dele respondem 403).

export function profileRoutes(deps: Pick<TendersApiDeps, 'db' | 'userFiles'>, authConfig: TendersAuthConfig): Router {
  const router = Router();
  router.use(requireTenderTitular);

  const toView = async (record: ProfileRecord): Promise<ProfileView> =>
    toProfileView(record, await photoLink(deps.userFiles, record.photoKey));

  // O `requireTenderTitular` roda depois da trava do módulo, que já exige o login: `tendersUser` existe aqui.
  const sessionUser = (req: { tendersUser?: TendersUser }): TendersUser => {
    if (!req.tendersUser) {
      throw new Error('authenticate não rodou antes da rota');
    }
    return req.tendersUser;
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
