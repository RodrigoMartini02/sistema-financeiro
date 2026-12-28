import { Router, type Request, type RequestHandler } from 'express';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { studioVersions } from '../db/schema';
import { accounts } from '../db/identity';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { userRateLimiter } from '../middleware/userRateLimiter';
import { validate } from '../middleware/validation';
import { signTendersToken, type TendersAuthConfig } from '../services/authTokens';
import { DependentPasswordReauthenticationRequired, saveDependent } from '../services/dependents';
import { contentDispositionFor, readDocumentUpload } from '../services/documentUpload';
import { syncRecurringAmount } from '../services/recurringAmount';
import { readAccountingYear, readDocumentChanges, readNewDocumentInput, readPersonChanges, readPersonInput } from '../services/vaultInput';
import { addAccountingYear, assertDocumentWriteAllowed, createDocument, createPersonDocumentOnce, deleteDocument, documentLink, isProposalDocumentReferenceError,
  listAccountingYears, listDocuments, readVaultDocumentFile, recordDeclarationSignature,
  updateDocument, type VaultActor, type VaultDeps } from '../services/vaultDocuments';
import { assertOwnSheetOrTitular, createPerson, DEPENDENT_PEOPLE_DENIED, deletePerson, listPeople, updatePerson } from '../services/vaultPeople';
import { listRequiredDocuments } from '../services/requiredDocuments';
import { listDocumentTypes } from '../services/documentTypes';
import { RequestInputError, readRecord } from '../utils/requestInput';
import type { TendersApiDeps } from './deps';
import { authRoute } from './authHandler';
import { tenderRoute } from './handler';
import { isRecentProfileLogin, limitProfilePasswordChanges } from './profile';
import { idParam } from './validators';

// As fichas e os arquivos ficam disponíveis aos membros autorizados da conta resolvida pela trava do módulo.

/** Envios de arquivo por usuário: 30 a cada 10 minutos (em memória, vale por instância do servidor). */
export const DOCUMENT_UPLOAD_RATE_LIMIT = { max: 30, windowMs: 10 * 60 * 1000 };

export function vaultRoutes(deps: TendersApiDeps, authConfig: TendersAuthConfig): Router {
  const router = Router();
  const uploadLimiter = userRateLimiter({
    ...DOCUMENT_UPLOAD_RATE_LIMIT,
    message: 'Muitos envios seguidos. Espere alguns minutos e tente de novo.',
  });
  // Só o pedido com arquivo conta no limite: alterar as datas de um documento não custa nada.
  const limitUploads: RequestHandler = (req, res, next) => {
    const hasFile = typeof req.body === 'object' && req.body !== null && 'file' in req.body;
    if (hasFile) {
      uploadLimiter(req, res, next);
      return;
    }
    next();
  };
  const vaultDeps = (): VaultDeps => ({ db: deps.db, storage: deps.userFiles, now: deps.now });
  const actorOf = (req: Request): VaultActor => {
    const access = tenderAccessOf(req);
    return { accountId: access.account.id, userId: access.userId, role: access.role };
  };

  async function documentFormData(accountId: number) {
    const [[account], accountingYears] = await Promise.all([
      deps.db.select({ document: accounts.document }).from(accounts).where(eq(accounts.id, accountId)).limit(1),
      listAccountingYears(deps.db, accountId),
    ]);
    return { companyCnpj: account?.document ?? null, accountingYears };
  }

  router.get(
    '/document-form',
    tenderRoute('Tender document form failed:', 'Não foi possível carregar os dados do formulário.', async (req, res) => {
      const data = await documentFormData(actorOf(req).accountId);
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  // GET /api/tenders/vault/required-documents → { items, pending }: os obrigatórios de quem pediu (task F). Liberada com
  // pendência, como o resto do cofre: é a lista da tela de pendências e do perfil da empresa.
  router.get(
    '/required-documents',
    tenderRoute('Tender required documents failed:', 'Não foi possível carregar os documentos obrigatórios agora.', async (req, res) => {
      const data = await listRequiredDocuments(deps.db, actorOf(req), deps.now());
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  // GET /api/tenders/vault/documents → { items, limit, storageAvailable }.
  router.get(
    '/documents',
    tenderRoute('Tender vault documents list failed:', 'Não foi possível carregar os documentos agora.', async (req, res) => {
      const actor = actorOf(req);
      const [documents, formData] = await Promise.all([
        listDocuments(vaultDeps(), actor),
        documentFormData(actor.accountId),
      ]);
      const visible = new Set(documents.items.map(({ id }) => id));
      // Uma emissão também está no acervo. O vínculo independe da página e dos filtros do editor.
      const issued = visible.size ? await deps.db
        .select({ id: studioVersions.documentId })
        .from(studioVersions)
        .where(and(
          eq(studioVersions.accountId, actor.accountId),
          eq(studioVersions.kind, 'document'),
          eq(studioVersions.current, true),
          isNotNull(studioVersions.pdfId),
          inArray(studioVersions.documentId, [...visible]),
        )) : [];
      res.set('Cache-Control', 'private, no-store').json({
        success: true, data: { ...documents, editorDocumentIds: issued.map(({ id }) => id), ...formData },
      });
    }),
  );

  router.post(
    '/accounting-years',
    tenderRoute('Tender accounting year create failed:', 'Não foi possível adicionar o exercício.', async (req, res) => {
      const body = readRecord(req.body, 'Pedido inválido');
      const year = readAccountingYear(body['year']);
      // O exercício é da empresa: o dependente não cadastra (task F).
      await assertDocumentWriteAllowed(deps.db, actorOf(req), null);
      await addAccountingYear(deps.db, actorOf(req).accountId, year);
      res.status(201).json({ success: true, data: { year } });
    }),
  );

  // POST /api/tenders/vault/documents { type, personId?, issuedOn, validUntil?, accountingYear?, file: { name, data } } → 201
  router.post(
    '/documents',
    limitUploads,
    tenderRoute('Tender vault document create failed:', 'Não foi possível guardar o documento agora.', async (req, res) => {
      const body = readRecord(req.body, 'Pedido inválido');
      const actor = actorOf(req);
      const input = readNewDocumentInput(body, await listDocumentTypes(deps.db, actor.accountId));
      const upload = readDocumentUpload(body['file']);
      const document = body['uploadId'] === undefined
        ? await createDocument(vaultDeps(), actor, input, upload)
        : await createPersonDocumentOnce(vaultDeps(), actor, input, upload, body['uploadId']);
      res.status(201).json({ success: true, data: { document } });
    }),
  );

  // GET /api/tenders/vault/documents/:id/download: conteúdo autenticado para prévia, leitura e download.
  router.get(
    '/documents/:id/download',
    [idParam('id'), validate],
    tenderRoute('Tender vault document read failed:', 'Não foi possível carregar o arquivo agora.', async (req, res) => {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once('close', cancel);
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
        const file = await readVaultDocumentFile(vaultDeps(), actorOf(req), Number(req.params['id']), signal);
        if (res.destroyed) return;
        res.set({
          'Content-Type': file.fileType,
          'Content-Disposition': contentDispositionFor(file.fileName).replace(/^inline/, 'attachment'),
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        }).send(Buffer.from(file.bytes));
      } catch (error) {
        if (!res.destroyed) throw error;
      } finally {
        res.off('close', cancel);
      }
    }),
  );

  // PATCH /api/tenders/vault/documents/:id { issuedOn?, validUntil?, accountingYear?, file? }: o tipo e a pessoa não mudam.
  router.patch(
    '/documents/:id',
    [idParam('id'), validate],
    limitUploads,
    tenderRoute('Tender vault document update failed:', 'Não foi possível salvar o documento agora.', async (req, res) => {
      const body = readRecord(req.body, 'Pedido inválido');
      const { changes, hasFile } = readDocumentChanges(body);
      const upload = hasFile ? readDocumentUpload(body['file']) : null;
      const document = await updateDocument(vaultDeps(), actorOf(req), Number(req.params['id']), changes, upload);
      res.json({ success: true, data: { document } });
    }),
  );

  // DELETE /api/tenders/vault/documents/:id: apaga o documento, os avisos dele e o arquivo.
  router.delete(
    '/documents/:id',
    [idParam('id'), validate],
    tenderRoute('Tender vault document delete failed:', 'Não foi possível apagar o documento agora.', async (req, res) => {
      const documentId = Number(req.params['id']);
      await deleteDocument(vaultDeps(), actorOf(req), documentId);
      res.json({ success: true, data: { id: documentId } });
    }),
  );

  // GET /api/tenders/vault/documents/:id/link → { url, expiresInSeconds, fileName }: o link do arquivo, de vida curta.
  router.get(
    '/documents/:id/link',
    [idParam('id'), validate],
    tenderRoute('Tender vault document link failed:', 'Não foi possível abrir o documento agora.', async (req, res) => {
      const data = await documentLink(vaultDeps(), actorOf(req), Number(req.params['id']));
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  router.patch(
    '/documents/:id/signature',
    [idParam('id'), validate],
    tenderRoute('Tender declaration signature failed:', 'Não foi possível registrar a assinatura.', async (req, res) => {
      const { signed } = readRecord(req.body, 'Pedido inválido');
      if (typeof signed !== 'boolean') throw new RequestInputError('Informe se a via foi assinada.');
      const document = await recordDeclarationSignature(vaultDeps(), actorOf(req), Number(req.params['id']), signed);
      res.json({ success: true, data: { document } });
    }),
  );

  const people = Router();

  people.post(
    '/dependent',
    (req, res, next) => {
      if (req.body?.password) limitProfilePasswordChanges(req, res, next);
      else next();
    },
    authRoute('update-dependent', 'Não foi possível salvar o dependente agora.', async (req, res) => {
      const session = req.tendersUser;
      if (!session) throw new RequestInputError('Sessão inválida. Entre novamente.', 401);
      const { accountId } = actorOf(req);
      try {
        const result = await saveDependent(deps.db, accountId, session, isRecentProfileLogin(session.authenticatedAt), req.body);
        const warning = result.accessCreated
          ? await syncRecurringAmount(deps.db, accountId, deps.now()).catch(() => 'O acesso foi criado. A atualização da assinatura está pendente.')
          : null;
        const token = result.tokenUser ? signTendersToken(result.tokenUser, authConfig, session.authenticatedAt ?? undefined) : undefined;
        const ownerName = result.profile ? { name: result.profile.name, lastName: result.profile.lastName } : undefined;
        res.set('Cache-Control', 'no-store').json({
          success: true, data: { person: result.person, warning, token, ownerName, accessCreated: result.accessCreated },
        });
      } catch (error) {
        if (!(error instanceof DependentPasswordReauthenticationRequired)) throw error;
        res.status(403).json({ success: false, code: 'PASSWORD_REAUTH_REQUIRED', message: error.message });
      }
    }),
  );

  // GET /api/tenders/vault/people → { items, limit }
  people.get(
    '/',
    tenderRoute('Tender vault people list failed:', 'Não foi possível carregar as pessoas agora.', async (req, res) => {
      const data = await listPeople(deps.db, actorOf(req).accountId);
      res.set('Cache-Control', 'private, no-store').json({ success: true, data });
    }),
  );

  // POST /api/tenders/vault/people { name, cpf, roles, jobTitle?, email?, phone? } → 201
  people.post(
    '/',
    tenderRoute('Tender vault person create failed:', 'Não foi possível cadastrar a pessoa agora.', async (req, res) => {
      // Ficha nova de outra pessoa: só o titular (o dependente cadastra a própria por /people/dependent).
      await assertOwnSheetOrTitular(deps.db, actorOf(req), null, DEPENDENT_PEOPLE_DENIED);
      const person = await createPerson(deps.db, actorOf(req), readPersonInput(req.body));
      res.status(201).json({ success: true, data: { person } });
    }),
  );

  // PATCH /api/tenders/vault/people/:id: só os campos que vieram.
  people.patch(
    '/:id',
    [idParam('id'), validate],
    tenderRoute('Tender vault person update failed:', 'Não foi possível salvar a pessoa agora.', async (req, res) => {
      await assertOwnSheetOrTitular(deps.db, actorOf(req), Number(req.params['id']), DEPENDENT_PEOPLE_DENIED);
      const person = await updatePerson(deps.db, actorOf(req).accountId, Number(req.params['id']), readPersonChanges(req.body));
      res.json({ success: true, data: { person } });
    }),
  );

  // DELETE /api/tenders/vault/people/:id → { id, removedDocuments }: apaga também os documentos da pessoa.
  people.delete(
    '/:id',
    [idParam('id'), validate],
    tenderRoute('Tender vault person delete failed:', 'Não foi possível apagar a pessoa agora.', async (req, res) => {
      const personId = Number(req.params['id']);
      // Apagar a pessoa apaga os documentos dela: o dependente só faz isso na própria ficha (task F).
      await assertOwnSheetOrTitular(deps.db, actorOf(req), personId, DEPENDENT_PEOPLE_DENIED);
      const { removedDocuments } = await deletePerson({ db: deps.db, storage: deps.userFiles }, actorOf(req).accountId, personId).catch((error: unknown) => {
        if (isProposalDocumentReferenceError(error)) {
          throw new RequestInputError('Um arquivo desta pessoa está vinculado a uma proposta, preparação ou documento finalizado. O histórico precisa ser preservado.', 409);
        }
        throw error;
      });
      res.json({ success: true, data: { id: personId, removedDocuments } });
    }),
  );

  router.use('/people', people);
  return router;
}
