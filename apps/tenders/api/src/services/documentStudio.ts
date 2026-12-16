import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { studioVersions as records, tenderPeople, tenderProposalDrafts, tenderNotices } from '../db/schema';
import type { ObjectStorage } from '../objectStorage';
import { RequestInputError } from '../utils/requestInput';
import { companyLogoKey } from './companyLogo';
import { readDocumentUpload } from './documentUpload';
import { readPhotoUpload } from './userPhoto';
import { readStudioInput, type StudioPayload } from './documentInput';

const fields = {
  id: records.id,
  revision: records.revision,
  title: records.title,
  kind: records.kind,
  updatedAt: records.updatedAt,
  noticeId: records.noticeId,
  final: sql<boolean>`${records.pdfId} is not null`,
};
const scope = (accountId: number, id: string) => and(eq(records.accountId, accountId), eq(records.id, id));
const conflict = () => new RequestInputError('Já há uma versão mais recente. Reabra o item ou salve uma cópia.', 409);
const missing = () => new RequestInputError('Documento não encontrado.', 404);
const pdfKey = (accountId: number, id: string) => 'editor/' + accountId + '/pdf/' + id;
const imageKey = (accountId: number, hash: string) => 'editor/' + accountId + '/images/' + hash;
function storage(files: ObjectStorage | null) {
  if (!files) throw new RequestInputError('Armazenamento de arquivos indisponível.', 503);
  return files;
}

export async function listStudio(db: TendersDb, accountId: number, page: number, historyId?: string) {
  return db
    .select(fields)
    .from(records)
    .where(historyId ? scope(accountId, historyId) : and(eq(records.accountId, accountId), eq(records.current, true)))
    .orderBy(desc(records.updatedAt), records.id, desc(records.revision))
    .offset(page * 100)
    .limit(100);
}
export async function openStudio(db: TendersDb, accountId: number, id: string, revision?: number) {
  const [row] = await db
    .select({ ...fields, payload: records.payload })
    .from(records)
    .where(and(scope(accountId, id), revision ? eq(records.revision, revision) : eq(records.current, true)));
  if (!row) throw missing();
  return row;
}

async function checkLinks(db: TendersDb, accountId: number, payload: StudioPayload) {
  const paperId =
    payload.kind === 'settings' ? payload.defaultId : payload.kind === 'letterhead' ? null : payload.letterheadId;
  if (paperId && paperId !== 'company' && paperId !== 'none') {
    const [paper] = await db
      .select({ id: records.id })
      .from(records)
      .where(and(scope(accountId, paperId), eq(records.kind, 'letterhead'), eq(records.current, true)));
    if (!paper) throw new RequestInputError('Timbrado não encontrado.');
  }
  if (payload.kind !== 'document' && payload.kind !== 'template') return;
  const ids = [...new Set([payload.partnerId, payload.representativeId].filter((n): n is number => n !== null))];
  if (ids.length) {
    const people = await db
      .select({ id: tenderPeople.id, roles: tenderPeople.roles })
      .from(tenderPeople)
      .where(and(eq(tenderPeople.accountId, accountId), inArray(tenderPeople.id, ids)));
    if (
      people.length !== ids.length ||
      people.some(
        (person) =>
          (person.id === payload.partnerId && !person.roles.some((role) => role.startsWith('SOCIO'))) ||
          (person.id === payload.representativeId &&
            !person.roles.some((role) => ['REPRESENTANTE_LEGAL', 'SOCIO_ADMINISTRADOR', 'PROCURADOR'].includes(role))),
      )
    )
      throw new RequestInputError('Confira as pessoas selecionadas.');
  }
  if (payload.proposalId) {
    const [proposal] = await db
      .select({ noticeId: tenderProposalDrafts.noticeId })
      .from(tenderProposalDrafts)
      .where(and(eq(tenderProposalDrafts.accountId, accountId), eq(tenderProposalDrafts.id, payload.proposalId)));
    if (!proposal || (proposal.noticeId && proposal.noticeId !== payload.noticeId))
      throw new RequestInputError('Confira a proposta e o edital.');
  }
  // Os editais públicos pertencem ao catálogo nacional, sem conta.
  if (payload.noticeId) {
    const [notice] = await db
      .select({ id: tenderNotices.id })
      .from(tenderNotices)
      .where(eq(tenderNotices.id, payload.noticeId));
    if (!notice) throw new RequestInputError('Edital não encontrado.');
  }
}

export async function saveStudio(db: TendersDb, files: ObjectStorage | null, accountId: number, id: string, body: unknown) {
  const { revision, title, payload, pdf } = readStudioInput(id, body);
  await checkLinks(db, accountId, payload);
  const pdfId = pdf ? randomUUID() : null;
  if (pdf && pdfId) {
    const upload = readDocumentUpload({ name: 'documento.pdf', data: pdf });
    const bytes = upload.bytes;
    if (!Buffer.from(bytes.subarray(-1024)).includes('%%EOF')) throw new RequestInputError('O PDF está incompleto.');
    await storage(files).putObject(pdfKey(accountId, pdfId), bytes, 'application/pdf', {
      cacheControl: 'private, no-store',
    });
  }
  try {
    return await db.transaction(async (tx) => {
      if (revision) {
        const [current] = await tx
          .update(records)
          .set({ current: false })
          .where(
            and(
              scope(accountId, id),
              eq(records.revision, revision),
              eq(records.current, true),
              eq(records.kind, payload.kind),
            ),
          )
          .returning({ id: records.id, pdfId: records.pdfId });
        if (!current || current.pdfId) throw conflict();
      }
      const [row] = await tx
        .insert(records)
        .values({
          accountId,
          id,
          revision: revision + 1,
          title,
          kind: payload.kind,
          payload,
          pdfId,
          noticeId: payload.kind === 'document' ? payload.noticeId : null,
        })
        .onConflictDoNothing()
        .returning(fields);
      if (!row) throw conflict();
      return row;
    });
  } catch (error) {
    if (pdfId)
      await storage(files)
        .deleteObject(pdfKey(accountId, pdfId))
        .catch(() => console.error('Studio PDF cleanup failed', accountId, id));
    throw error;
  }
}

export async function studioPdf(db: TendersDb, files: ObjectStorage | null, accountId: number, id: string) {
  const [row] = await db
    .select({ pdfId: records.pdfId })
    .from(records)
    .where(and(scope(accountId, id), eq(records.current, true)));
  if (!row?.pdfId) throw missing();
  const bytes = await storage(files).getObject(pdfKey(accountId, row.pdfId));
  if (!bytes) throw missing();
  return Buffer.from(bytes);
}

export async function addStudioImage(files: ObjectStorage | null, accountId: number, body: unknown) {
  const { bytes, contentType } = readPhotoUpload(body, {
    maxBytes: 2097152,
    contentTypes: ['image/png', 'image/jpeg'],
    invalidMessage: 'Escolha uma imagem PNG ou JPG.',
    tooLargeMessage: 'A imagem excede 2 MB.',
  });
  const hash = createHash('sha256').update(bytes).digest('hex');
  await storage(files).putObject(imageKey(accountId, hash), bytes, contentType, { cacheControl: 'private, no-store' });
  return { hash };
}

export async function studioImage(files: ObjectStorage | null, accountId: number, hash: string) {
  if (!/^(logo|[a-f0-9]{64})$/.test(hash)) throw missing();
  const bytes = await storage(files).getObject(hash === 'logo' ? companyLogoKey(accountId) : imageKey(accountId, hash));
  if (!bytes) throw missing();
  return Buffer.from(bytes);
}
