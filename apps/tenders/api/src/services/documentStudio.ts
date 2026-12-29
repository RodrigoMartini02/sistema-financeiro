import { getCustomer, noticeCustomer } from './customers';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { addCalendarDays, brasiliaDate } from '../collector/dates';
import {
  canSignRoles, DEFAULT_DOCUMENT_VALIDITY_DAYS, DOCUMENT_PAGES, JOINT_DECLARATION_TYPE, documentExpiryRule, documentGroups,
  findDocumentType, isDeclaration, isPersonalDocument, type DocumentGroup, type DocumentTypeDefinition, type TenderRole,
} from '../domains';
import { listDocumentTypes } from './documentTypes';
import { assertDocumentWriteAllowed, MAX_DOCUMENTS_PER_ACCOUNT } from './vaultDocuments';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, notInArray, or, sql, ilike, isNull, isNotNull, gte, lt, count } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import {
  studioVersions as records,
  tenderDocuments,
  preparations,
  tenderPeople,
  tenderProposalDrafts,
  tenderNotices,
} from '../db/schema';
import type { ObjectStorage } from '../objectStorage';
import { RequestInputError } from '../utils/requestInput';
import { companyLogoKey } from './companyLogo';
import { readDocumentUpload } from './documentUpload';
import { readPhotoUpload } from './userPhoto';
import { readCompanyProfile } from './companyProfile';
import { getProposalDraft } from './proposalDrafts';
import { inspect, resolveDocumentFields } from './documentFields';
import { readStudioInput, SETTINGS_ID, type StudioPaper, type StudioWriting, type StudioPayload } from './documentInput';

const fields = {
  documentType: sql<string | null>`${records.payload}->>'documentType'`,
  customType: sql<string | null>`${records.payload}->>'customType'`,
  documentId: records.documentId,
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

// A aba sai da página do tipo da conta. Documentos sem tipo ou com tipo desconhecido ficam em Habilitação para conferência.
const codesOf = (catalog: readonly DocumentTypeDefinition[], page: string) =>
  catalog.filter((type) => type.page === page).map((type) => type.id);
function pageCondition(catalog: readonly DocumentTypeDefinition[], page: string) {
  const codes = codesOf(catalog, page);
  return codes.length ? inArray(fields.documentType, codes) : sql`false`;
}
function groupCondition(catalog: readonly DocumentTypeDefinition[], group: DocumentGroup) {
  if (group !== 'habilitacao') return pageCondition(catalog, group);
  const elsewhere = catalog.filter((type) => type.page !== 'habilitacao').map((type) => type.id);
  return elsewhere.length ? or(isNull(fields.documentType), notInArray(fields.documentType, elsewhere)) : undefined;
}

export const studioFilters = z.object({
  group: z.enum(documentGroups).optional(),
  /** Modelos de uma página (ex.: só os de orçamento, no Comercial). */
  destination: z.enum(DOCUMENT_PAGES).optional(),
  kind: z.enum(['document', 'template', 'letterhead', 'settings']).optional(),
  q: z.string().max(150).optional(),
  type: z.string().max(100).optional(),
  status: z.enum(['draft', 'final']).optional(),
  notice: z.coerce.number().int().positive().safe().optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).refine((value) => (!value.group || value.kind === 'document') && (!value.destination || value.kind === 'template'));
export async function listStudio(
  db: TendersDb,
  accountId: number,
  page: number,
  historyId?: string,
  filters: z.infer<typeof studioFilters> = {},
) {
  const catalog = filters.group || filters.destination ? await listDocumentTypes(db, accountId) : [];
  return studioQuery(db, accountId, page, historyId, filters, catalog);
}

/** A consulta da lista com os tipos da conta já carregados (a aba e a página saem deles). */
export function studioQuery(
  db: TendersDb,
  accountId: number,
  page: number,
  historyId: string | undefined,
  filters: z.infer<typeof studioFilters>,
  catalog: readonly DocumentTypeDefinition[],
) {
  const size = filters.kind ? 20 : 100;
  return db
    .select(fields)
    .from(records)
    .where(
      and(
        eq(records.accountId, accountId),
        historyId ? eq(records.id, historyId) : eq(records.current, true),
        filters.kind ? eq(records.kind, filters.kind) : undefined,
        !historyId && filters.group ? groupCondition(catalog, filters.group) : undefined,
        !historyId && filters.destination ? pageCondition(catalog, filters.destination) : undefined,
        filters.q ? ilike(records.title, '%' + filters.q + '%') : undefined,
        filters.type ? eq(fields.documentType, filters.type) : undefined,
        filters.status ? (filters.status === 'final' ? isNotNull(records.pdfId) : isNull(records.pdfId)) : undefined,
        filters.notice ? eq(records.noticeId, filters.notice) : undefined,
        filters.from ? gte(records.updatedAt, filters.from + 'T00:00:00-03:00') : undefined,
        filters.to
          ? lt(records.updatedAt, sql`${filters.to + 'T00:00:00-03:00'}::timestamptz + interval '1 day'`)
          : undefined,
      ),
    )
    .orderBy(desc(records.updatedAt), records.id, desc(records.revision))
    .offset(page * size)
    .limit(size);
}
export async function openStudio(db: TendersDb, accountId: number, id: string, revision?: number) {
  const [row] = await db
    .select({ ...fields, payload: records.payload })
    .from(records)
    .where(and(scope(accountId, id), revision ? eq(records.revision, revision) : eq(records.current, true)));
  if (!row) throw missing();
  return row;
}

async function checkLinks(db: TendersDb, accountId: number, payload: StudioPayload, final: boolean) {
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
  // Modelo e documento sempre têm tipo da conta: é ele que decide a aba, a assinatura e onde o modelo aparece.
  const catalog = await listDocumentTypes(db, accountId);
  const type = findDocumentType(catalog, payload.documentType);
  if (!type) throw new RequestInputError('Escolha o tipo do documento.');
  if (payload.kind === 'document' && type.page === 'orcamento')
    throw new RequestInputError('Orçamentos são emitidos no Comercial.');
  delete payload.customType;
  if (payload.kind === 'template') {
    payload.values = Object.fromEntries(
      Object.entries(payload.values).filter(([key]) => !key.startsWith('notice.') && !key.startsWith('customer.')),
    );
    delete payload.customerId;
    delete payload.customerRevision;
    delete payload.department;
    delete payload.contactId;
    payload.noticeId = null;
    payload.proposalId = null;
    delete payload.requirementId;
  }
  if (payload.kind === 'document' && payload.customerId) {
    const customer = await getCustomer(db, accountId, payload.customerId);
    if (customer.archived) throw new RequestInputError('Selecione um cliente ativo.');
    if (payload.noticeId && (await noticeCustomer(db, accountId, payload.noticeId)).customer?.id !== customer.id)
      throw new RequestInputError('Confira o vínculo entre cliente e edital.', 409);
    if (final && customer.revision !== payload.customerRevision)
      throw new RequestInputError('A ficha do cliente mudou. Atualize o documento antes de emitir.', 409);
    const contact = customer.profile.contacts.find(c => c.id === payload.contactId);
    if ((payload.contactId && !contact) || (payload.department && !customer.profile.departments.includes(payload.department)) ||
        (contact?.department && payload.department && contact.department !== payload.department))
      throw new RequestInputError('Confira o setor e o contato do cliente.');
  } else if (payload.contactId || payload.department || payload.customerRevision) {
    throw new RequestInputError('Selecione o cliente.');
  }
  if (payload.templateId) {
    const model = await openStudio(db, accountId, payload.templateId, payload.templateRevision);
    if (model.kind !== 'template') throw missing();
    payload.templateRevision = model.revision;
  }
  if (payload.requirementId) {
    if (!payload.noticeId) throw missing();
    const [source] = await db
      .select({ state: preparations.state })
      .from(preparations)
      .where(and(eq(preparations.accountId, accountId), eq(preparations.noticeId, payload.noticeId)))
      .orderBy(desc(preparations.revision))
      .limit(1);
    const req = source?.state.items.find((item) => item.id === payload.requirementId);
    // Uma declaração conjunta pode responder por qualquer declaração pedida.
    const accepted = !req?.type || req.type === payload.documentType
      || (payload.documentType === JOINT_DECLARATION_TYPE && isDeclaration(findDocumentType(catalog, req.type)));
    if (!req || req.removed || !accepted)
      throw new RequestInputError('Confira a exigência e o tipo documental.', 409);
    if (req.anonymous) payload.anonymous = true;
    payload.officialModel = req.officialModel || undefined;
    if (req.officialModel && payload.templateId)
      throw new RequestInputError('Use o anexo oficial para esta exigência.');
  }
  if (payload.anonymous) {
    if (
      payload.letterheadId !== 'none' ||
      payload.partnerId ||
      payload.representativeId ||
      /"(?:signatureBlock|image)"|"(?:company|partner|representative|bank)\./.test(JSON.stringify(payload.body))
    ) {
      throw new RequestInputError('Retire o timbrado, imagens, assinaturas e campos de identificação deste documento.');
    }
  }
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
            !canSignRoles(person.roles)),
      )
    )
      throw new RequestInputError('Confira as pessoas selecionadas.');
  }
  if (payload.proposalId) {
    const [proposal] = await db
      .select({ noticeId: tenderProposalDrafts.noticeId, revision: tenderProposalDrafts.revision })
      .from(tenderProposalDrafts)
      .where(and(eq(tenderProposalDrafts.accountId, accountId), eq(tenderProposalDrafts.id, payload.proposalId)));
    if (!proposal || (proposal.noticeId && proposal.noticeId !== payload.noticeId))
      throw new RequestInputError('Confira a proposta e o edital.');
    if (final && proposal.revision !== payload.proposalRevision)
      throw new RequestInputError('A proposta mudou. Reabra para atualizar os valores.', 409);
    payload.proposalRevision = proposal.revision;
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

export function studioPeople(db: TendersDb, accountId: number) {
  return db
    .select({
      id: tenderPeople.id,
      name: tenderPeople.name,
      roles: tenderPeople.roles,
      cpf: tenderPeople.cpf,
      jobTitle: tenderPeople.jobTitle,
      rg: tenderPeople.rg,
      email: tenderPeople.email,
      phone: tenderPeople.phone,
      nationality: tenderPeople.nationality,
      occupation: tenderPeople.occupation,
      zipCode: tenderPeople.zipCode,
      street: tenderPeople.street,
      number: tenderPeople.number,
      complement: tenderPeople.complement,
      district: tenderPeople.district,
      city: tenderPeople.city,
      state: tenderPeople.state,
    })
    .from(tenderPeople)
    .where(eq(tenderPeople.accountId, accountId));
}

export function studioNotice(db: TendersDb, noticeId: number) {
  return db
    .select({
      agencyName: tenderNotices.agencyName,
      purchaseNumber: tenderNotices.purchaseNumber,
      processNumber: tenderNotices.processNumber,
      modalityName: tenderNotices.modalityName,
      procurementObject: tenderNotices.procurementObject,
      proposalClosesAt: tenderNotices.proposalClosesAt,
    })
    .from(tenderNotices)
    .where(eq(tenderNotices.id, noticeId));
}

// A prévia pode simular campos. Na emissão só valem os vínculos e os cadastros da conta.
async function validateFinalFields(db: TendersDb, accountId: number, writing: StudioWriting) {
  const ids = [SETTINGS_ID];
  if (!['company', 'none'].includes(writing.letterheadId)) ids.push(writing.letterheadId);
  const [resources, company, people, notices, proposal] = await Promise.all([
    db
      .select({ payload: records.payload })
      .from(records)
      .where(and(eq(records.accountId, accountId), eq(records.current, true), inArray(records.id, ids))),
    readCompanyProfile(db, accountId),
    studioPeople(db, accountId),
    writing.noticeId ? studioNotice(db, writing.noticeId) : [],
    writing.proposalId ? getProposalDraft(db, accountId, writing.proposalId) : undefined,
  ]);
  if (proposal && proposal.revision !== writing.proposalRevision)
    throw new RequestInputError('A proposta mudou. Reabra para atualizar os valores.', 409);
  const settings = resources.map((row) => row.payload).find((item) => item.kind === 'settings');
  const custom = resources.map((row) => row.payload).find((item) => item.kind === 'letterhead');
  const paper: StudioPaper = custom?.paper ?? { pieces: [], numbers: false, watermark: '' };
  const resolved = resolveDocumentFields(
    brasiliaDate(new Date()),
    settings ?? { kind: 'settings', fields: [], defaultId: 'company' },
    company,
    people,
    writing,
    notices[0],
    proposal,
    undefined,
    writing.customerId ? await getCustomer(db, accountId, writing.customerId) : undefined,
  );
  const check = inspect(
    writing.body,
    paper,
    resolved,
    writing.layout,
    writing.letterheadId === 'company' ? ['company.name', 'company.cnpj'] : [],
  );
  if (check.invalid.length || check.missing.length)
    throw new RequestInputError('Preencha os campos obrigatórios e confira as variáveis antes de emitir.');
}

export async function saveStudio(
  db: TendersDb,
  files: ObjectStorage | null,
  accountId: number,
  id: string,
  body: unknown,
  userId?: number,
  role: TenderRole = 'TITULAR',
) {
  const { revision, title, payload, pdf } = readStudioInput(id, body);
  await checkLinks(db, accountId, payload, !!pdf);
  let fileSize = 0;
  const pdfId = pdf ? randomUUID() : null;
  if (pdf && pdfId) {
    const upload = readDocumentUpload({ name: 'documento.pdf', data: pdf });
    const bytes = upload.bytes;
    const [issued] = await db
      .select({ ...fields, payload: records.payload, pdfId: records.pdfId })
      .from(records)
      .where(and(scope(accountId, id), eq(records.current, true), isNotNull(records.pdfId)));
    if (issued?.pdfId) {
      const { pdfId: prior, payload: saved, ...summary } = issued;
      if (
        issued.revision === revision + 1 &&
        title === issued.title &&
        isDeepStrictEqual(JSON.parse(JSON.stringify(payload)), saved)
      ) {
        const existing = await storage(files).getObject(pdfKey(accountId, prior));
        if (existing && Buffer.from(existing).equals(bytes)) return summary;
      }
      throw conflict();
    }
    if (payload.kind==='document') await validateFinalFields(db,accountId,payload);
    fileSize = bytes.byteLength;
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
      let documentId: number | null = null;
      if (pdfId && payload.kind === 'document') {
        const type = findDocumentType(await listDocumentTypes(tx, accountId), payload.documentType);
        if (!type) throw new RequestInputError('Escolha o tipo do documento.');
        const personal = isPersonalDocument(type);
        const personId = personal ? (payload.representativeId ?? payload.partnerId) : null;
        if (personal && !personId) throw new RequestInputError('Selecione a pessoa do documento.');
        // A emissão vai para o cofre: o dependente só emite documento da própria ficha (task F).
        if (userId !== undefined) await assertDocumentWriteAllowed(tx, { accountId, userId, role }, personId);
        const [total] = await tx
          .select({ n: count() })
          .from(tenderDocuments)
          .where(eq(tenderDocuments.accountId, accountId));
        if ((total?.n ?? 0) >= MAX_DOCUMENTS_PER_ACCOUNT)
          throw new RequestInputError('O cofre atingiu o limite de documentos.');
        const issuedOn = brasiliaDate(new Date());
        const [file] = await tx
          .insert(tenderDocuments)
          .values({
            accountId,
            type: type.id,
            personId,
            originNoticeId: payload.noticeId,
            issuedOn,
            // Emitido no editor: nos tipos que vencem, 60 dias depois da emissão; a conta ajusta no acervo.
            validUntil: documentExpiryRule(type) === 'required' ? addCalendarDays(issuedOn, DEFAULT_DOCUMENT_VALIDITY_DAYS) : null,
            createdBy: userId,
            fileKey: pdfKey(accountId, pdfId),
            fileType: 'application/pdf',
            fileSize,
            fileName: title.replace(/[\\/:*?"<>|]/g, ' ') + '.pdf',
          })
          .returning({ id: tenderDocuments.id });
        if (!file) throw conflict();
        documentId = file.id;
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
          documentId,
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
