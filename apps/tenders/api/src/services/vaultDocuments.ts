import { createHash } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { brasiliaDate } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import { accounts } from '../db/identity';
import { tenderTrackings, preparationDocuments, studioVersions, tenderAccountingYears, tenderDocuments, tenderPeople, tenderProposalDocuments, tenderPublicTechnicalEvidence, tenderTechnicalEvidence } from '../db/schema';
import { findDocumentType, isDeclaration, type DocumentStatus, type DocumentTypeDefinition, type TenderRole } from '../domains';
import { listDocumentTypes } from './documentTypes';
import type { ObjectStorage } from '../objectStorage';
import { RequestInputError } from '../utils/requestInput';
import { toBrasiliaIso } from './dates';
import { documentRecencyOrder } from './documentRecency';
import { MAX_DOCUMENT_BYTES, type DocumentUpload } from './documentUpload';
import { documentStatusOn } from './documentStatus';
import { assertDocumentFields, reviewDateWithoutValidity, type DocumentChanges, type DocumentFields, type NewDocumentInput } from './vaultInput';
import { documentFileKey, removeDocumentFiles, requireDocumentStorage, signDocumentFileLink, storeDocumentFile } from './vaultFiles';
import { lockPeopleForAccount } from './vaultPeople';

// Documentos do cofre (item 5, migration 0006): da empresa ou de uma pessoa, com emissão, validade e o arquivo no R2.
// Toda leitura e escrita filtra a conta da sessão. A situação (válido, vencendo, vencido) sai da validade e do dia de hoje.

/** Documentos por conta. */
export const MAX_DOCUMENTS_PER_ACCOUNT = 300;

const NOT_FOUND_MESSAGE = 'Documento não encontrado';
const PERSON_NOT_FOUND_MESSAGE = 'Pessoa não encontrada';

/** Quem pede: a conta e a pessoa vêm da sessão (trava do módulo), nunca do pedido. */
export interface VaultActor {
  accountId: number;
  userId: number;
  role: TenderRole;
}

/** O que o cofre usa: o Postgres, o R2 dos arquivos (nulo sem as variáveis `R2_*`) e o relógio. */
export interface VaultDeps {
  db: TendersDb;
  storage: ObjectStorage | null;
  now: () => Date;
}

export interface DocumentView {
  originNoticeId?:number|null;
  id: number;
  /** Código do tipo da conta (`tipo_documento`). */
  type: string;
  /** A pessoa do documento; nulo nos documentos da empresa. */
  personId: number | null;
  description: string | null;
  issuedOn: string | null;
  validUntil: string | null;
  reviewOn: string | null;
  accountingYear: number | null;
  fileName: string;
  /** Tipo do arquivo (application/pdf, image/jpeg ou image/png). */
  fileType: string;
  /** Tamanho do arquivo, em bytes. */
  fileSize: number;
  /** Válido, vencendo (até 30 dias) ou vencido, no dia de hoje (Brasília). */
  status: DocumentStatus;
  /** Dias até vencer: 0 no próprio dia, negativo depois; nulo sem validade. */
  daysToExpire: number | null;
  /**
   * O documento vigente do tipo (e da pessoa): nos tipos em que o novo substitui o anterior, só o mais recente é vigente e
   * os outros são histórico; nos demais, todos são vigentes. O resumo e os avisos contam só os vigentes.
   */
  current: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  version: string;
  signatureConfirmedAt?: string | null;
  supersededAt?: string | null;
}

export interface DocumentList {
  items: DocumentView[];
  /** O limite por conta, para a tela mostrar "N de 300". */
  limit: number;
  /** Há R2 configurado: sem ele, o envio e a abertura de arquivos ficam indisponíveis (a tela avisa e desabilita). */
  storageAvailable: boolean;
}

/** As colunas que a API usa; a chave do arquivo no R2 fica de fora, porque nunca sai. */
const viewColumns = {
  originNoticeId:tenderDocuments.originNoticeId,
  id: tenderDocuments.id,
  type: tenderDocuments.type,
  personId: tenderDocuments.personId,
  description: tenderDocuments.description,
  issuedOn: tenderDocuments.issuedOn,
  validUntil: tenderDocuments.validUntil,
  reviewOn: tenderDocuments.reviewOn,
  accountingYear: tenderDocuments.accountingYear,
  fileName: tenderDocuments.fileName,
  fileType: tenderDocuments.fileType,
  fileSize: tenderDocuments.fileSize,
  createdAt: tenderDocuments.createdAt,
  updatedAt: tenderDocuments.updatedAt,
  signatureConfirmedAt: tenderDocuments.signatureConfirmedAt,
  supersededAt: tenderDocuments.supersededAt,
};

type DocumentViewRow = Pick<typeof tenderDocuments.$inferSelect, keyof typeof viewColumns>;

function toView(row: DocumentViewRow, current: boolean, today: string, declaration: boolean): DocumentView {
  const standing = documentStatusOn(row.validUntil ?? row.reviewOn, today);
  return {
    id: row.id,
    originNoticeId:row.originNoticeId,
    type: row.type,
    personId: row.personId,
    description: row.description,
    issuedOn: row.issuedOn,
    validUntil: row.validUntil,
    reviewOn: row.reviewOn,
    accountingYear: row.accountingYear,
    fileName: row.fileName,
    fileType: row.fileType,
    fileSize: row.fileSize,
    status: standing.status,
    daysToExpire: standing.daysToExpire,
    current,
    createdAt: toBrasiliaIso(row.createdAt),
    updatedAt: toBrasiliaIso(row.updatedAt),
    version: row.updatedAt,
    supersededAt: toBrasiliaIso(row.supersededAt),
    ...(declaration ? { signatureConfirmedAt: toBrasiliaIso(row.signatureConfirmedAt) } : {}),
  };
}

/** Os documentos que a pessoa pode ver, agrupados por tipo e pessoa, o mais recente de cada grupo primeiro. */
export async function listDocuments(
  deps: VaultDeps,
  actor: VaultActor,
  noticeIds?: number[],
): Promise<DocumentList> {
  const today = brasiliaDate(deps.now());
  const catalog = await listDocumentTypes(deps.db, actor.accountId);
  const rows = await deps.db
    .select(viewColumns)
    .from(tenderDocuments)
    .where(and(
      eq(tenderDocuments.accountId, actor.accountId),
      noticeIds ? or(isNull(tenderDocuments.originNoticeId), inArray(tenderDocuments.originNoticeId, noticeIds)) : undefined,
    ))
    .orderBy(asc(tenderDocuments.type), asc(tenderDocuments.personId), ...documentRecencyOrder);

  const seenGroups = new Set<string>();
  const items = rows.map((row) => {
    const group = String(row.originNoticeId??'')+':'+`${row.type}:${row.personId ?? ''}`;
    // Nos tipos em que o novo substitui o anterior, só o primeiro do grupo (o mais recente) é o vigente.
    const type = findDocumentType(catalog, row.type);
    const current = row.supersededAt === null && (type?.latestOnly !== true || !seenGroups.has(group));
    if (row.supersededAt === null) seenGroups.add(group);
    return toView(row, current, today, isDeclaration(type));
  });
  return { items, limit: MAX_DOCUMENTS_PER_ACCOUNT, storageAvailable: deps.storage !== null };
}

/** O documento da conta que a pessoa pode ver, com a chave do arquivo; outro caso (outra conta, de pessoa para colaborador): 404. */
async function findVisibleDocument(db: TendersDb, actor: VaultActor, documentId: number) {
  const [row] = await db
    .select({ ...viewColumns, fileKey: tenderDocuments.fileKey })
    .from(tenderDocuments)
    .where(and(eq(tenderDocuments.accountId, actor.accountId), eq(tenderDocuments.id, documentId)))
    .limit(1);
  if (!row) {
    throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
  }
  return row;
}

async function readDocumentView(deps: VaultDeps, actor: VaultActor, documentId: number): Promise<DocumentView> {
  const view = (await listDocuments(deps, actor)).items.find((item) => item.id === documentId);
  if (!view) {
    throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
  }
  return view;
}

async function assertPersonInAccount(db: TendersDb, accountId: number, personId: number): Promise<void> {
  const [person] = await db
    .select({ roles: tenderPeople.roles })
    .from(tenderPeople)
    .where(and(eq(tenderPeople.accountId, accountId), eq(tenderPeople.id, personId)))
    .limit(1);
  if (!person) {
    throw new RequestInputError(PERSON_NOT_FOUND_MESSAGE, 404);
  }
}

export function listTechnicalEvidence(db: TendersDb, accountId: number) {
  return db.select({ certificateId: tenderTechnicalEvidence.certificateId, contractId: tenderTechnicalEvidence.contractId })
    .from(tenderTechnicalEvidence).where(eq(tenderTechnicalEvidence.accountId, accountId))
    .orderBy(asc(tenderTechnicalEvidence.certificateId), asc(tenderTechnicalEvidence.contractId));
}

export function listPublicTechnicalEvidence(db: TendersDb, accountId: number) {
  const evidence = tenderPublicTechnicalEvidence;
  return db.select({ certificateId: evidence.certificateId, contractKey: evidence.contractKey })
    .from(evidence).where(eq(evidence.accountId, accountId))
    .orderBy(asc(evidence.certificateId), asc(evidence.contractKey));
}

export async function listAccountingYears(db: TendersDb, accountId: number) {
  const rows = await db.select({ year: tenderAccountingYears.year }).from(tenderAccountingYears)
    .where(eq(tenderAccountingYears.accountId, accountId)).orderBy(desc(tenderAccountingYears.year));
  return rows.map(({ year }) => year);
}

export async function addAccountingYear(db: TendersDb, accountId: number, year: number) {
  await db.insert(tenderAccountingYears).values({ accountId, year }).onConflictDoNothing();
}

async function assertAccountingYear(db: TendersDb, accountId: number, year: number | null | undefined) {
  if (year == null) return;
  const [existing] = await db.select({ year: tenderAccountingYears.year }).from(tenderAccountingYears)
    .where(and(eq(tenderAccountingYears.accountId, accountId), eq(tenderAccountingYears.year, year))).limit(1);
  if (!existing) throw new RequestInputError('Adicione o exercício no perfil da empresa.', 404);
}

// Serializa a alteração dos vínculos com a troca de via dos dois documentos da mesma conta.
async function lockTechnicalEvidence(db: TendersDb, accountId: number): Promise<void> {
  await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).for('no key update');
}

export function setTechnicalEvidence(db: TendersDb, actor: VaultActor, certificateId: number, contractId: number, linked: boolean) {
  return db.transaction(async (tx) => {
    await lockTechnicalEvidence(tx, actor.accountId);
    const files = await tx.select({ id: tenderDocuments.id, type: tenderDocuments.type, replaced: tenderDocuments.supersededAt })
      .from(tenderDocuments).where(and(eq(tenderDocuments.accountId, actor.accountId), inArray(tenderDocuments.id, [certificateId, contractId])))
      .orderBy(asc(tenderDocuments.id)).for('update');
    const certificate = files.find(({ id }) => id === certificateId);
    const contract = files.find(({ id }) => id === contractId);
    if (!certificate || !contract) throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
    const catalog = await listDocumentTypes(tx, actor.accountId);
    if (!isCertificateType(findDocumentType(catalog, certificate.type))
      || !isContractEvidenceType(findDocumentType(catalog, contract.type))) {
      throw new RequestInputError('Escolha um atestado e um contrato comprobatório.');
    }
    const { accountId } = actor;
    if (linked) {
      if (certificate.replaced || contract.replaced) throw new RequestInputError('Selecione os arquivos atuais.', 409);
      await tx.insert(tenderTechnicalEvidence).values({ accountId, certificateId, contractId }).onConflictDoNothing();
    } else {
      await tx.delete(tenderTechnicalEvidence).where(and(eq(tenderTechnicalEvidence.accountId, accountId),
        eq(tenderTechnicalEvidence.certificateId, certificateId), eq(tenderTechnicalEvidence.contractId, contractId)));
    }
  });
}

export function setPublicTechnicalEvidence(
  db: TendersDb, actor: VaultActor, certificateId: number, contractKey: string, linked: boolean,
) {
  return db.transaction(async (tx) => {
    const { accountId } = actor;
    await lockTechnicalEvidence(tx, accountId);
    const certificate = await findVisibleDocument(tx, actor, certificateId);
    const catalog = await listDocumentTypes(tx, accountId);
    if (!isCertificateType(findDocumentType(catalog, certificate.type))) throw new RequestInputError('Escolha um atestado.');
    const evidence = tenderPublicTechnicalEvidence;
    if (linked) {
      if (certificate.supersededAt) throw new RequestInputError('Selecione a via atual do atestado.', 409);
      await tx.insert(evidence).values({ accountId, certificateId, contractKey }).onConflictDoNothing();
    } else {
      await tx.delete(evidence).where(and(eq(evidence.accountId, accountId),
        eq(evidence.certificateId, certificateId), eq(evidence.contractKey, contractKey)));
    }
  });
}

/** Atestado: tipo marcado para vincular contratos. */
function isCertificateType(type: DocumentTypeDefinition | undefined): boolean {
  return type?.linksContract === true;
}

/** O contrato que comprova o atestado: documento da empresa em Habilitação que não é, ele mesmo, um atestado. */
function isContractEvidenceType(type: DocumentTypeDefinition | undefined): boolean {
  return !!type && type.page === 'habilitacao' && type.owner === 'EMPRESA' && !type.linksContract;
}

async function copyTechnicalEvidence(db: TendersDb, accountId: number, previous: number, replacement: number, isCertificate: boolean) {
  const evidence = tenderTechnicalEvidence;
  const sourceId = isCertificate ? evidence.certificateId : evidence.contractId;
  const otherId = isCertificate ? evidence.contractId : evidence.certificateId;
  const links = await db.select({ otherId }).from(evidence)
    .innerJoin(tenderDocuments, and(eq(tenderDocuments.id, otherId), eq(tenderDocuments.accountId, accountId)))
    .where(and(eq(evidence.accountId, accountId), eq(sourceId, previous), isNull(tenderDocuments.supersededAt)));
  if (links.length) await db.insert(evidence).values(links.map(({ otherId }) => ({
    accountId, certificateId: isCertificate ? replacement : otherId, contractId: isCertificate ? otherId : replacement,
  }))).onConflictDoNothing();
  if (isCertificate) {
    const publicLinks = tenderPublicTechnicalEvidence;
    const rows = await db.select({ contractKey: publicLinks.contractKey }).from(publicLinks)
      .where(and(eq(publicLinks.accountId, accountId), eq(publicLinks.certificateId, previous)));
    if (rows.length) await db.insert(publicLinks).values(rows.map(({ contractKey }) => ({
      accountId, certificateId: replacement, contractKey,
    }))).onConflictDoNothing();
  }
}

async function assertDocumentCreationAllowed(db: TendersDb, actor: VaultActor, input: NewDocumentInput) {
  if (input.type.owner === 'PESSOA') {
    if (input.personId === null) {
      throw new RequestInputError(PERSON_NOT_FOUND_MESSAGE, 404);
    }
    await assertPersonInAccount(db, actor.accountId, input.personId);
  }
  const [existing] = await db.select({ total: count() }).from(tenderDocuments).where(eq(tenderDocuments.accountId, actor.accountId));
  if ((existing?.total ?? 0) >= MAX_DOCUMENTS_PER_ACCOUNT) {
    throw new RequestInputError(`Esta conta já tem ${MAX_DOCUMENTS_PER_ACCOUNT} documentos. Apague algum para guardar outro.`);
  }
}

/**
 * Guarda o arquivo no R2 antes de gravar a linha. Se a gravação falhar, o objeto novo é removido.
 */
export async function createDocument(
  deps: VaultDeps, actor: VaultActor, input: NewDocumentInput, upload: DocumentUpload,
  replaces?: { id: number; updatedAt: string },
  fileId?: string,
): Promise<DocumentView> {
  if(input.originNoticeId && !replaces){
   const [tracked]=await deps.db.select({id:tenderTrackings.noticeId}).from(tenderTrackings)
    .where(and(eq(tenderTrackings.accountId,actor.accountId),eq(tenderTrackings.noticeId,input.originNoticeId)));
   if(!tracked)throw new RequestInputError('Edital não encontrado.',404);
  }
  await assertDocumentCreationAllowed(deps.db, actor, input);
  await assertAccountingYear(deps.db, actor.accountId, input.accountingYear);
  const storage = requireDocumentStorage(deps.storage);
  const fileKey = await storeDocumentFile(storage, actor.accountId, upload, fileId);
  const insert = async (db: TendersDb) => {
    const [row] = await db
      .insert(tenderDocuments)
      .values({
        accountId: actor.accountId,
        type: input.type.id,
        originNoticeId:input.originNoticeId,
        personId: input.personId,
        description: input.description,
        issuedOn: input.issuedOn,
        validUntil: input.validUntil,
        reviewOn: input.reviewOn,
        accountingYear: input.accountingYear,
        fileKey,
        fileName: upload.fileName,
        fileType: upload.contentType,
        fileSize: upload.bytes.byteLength,
        createdBy: actor.userId,
      })
      .returning({ id: tenderDocuments.id });
    if (!row) {
      throw new Error('Documento não gravado');
    }
    return row.id;
  };
  let documentId: number;
  try {
    documentId = replaces ? await deps.db.transaction(async (tx) => {
      const [prior] = await tx.update(tenderDocuments).set({ supersededAt: sql`now()`, updatedAt: sql`now()` })
        .where(and(
          eq(tenderDocuments.id, replaces.id),
          eq(tenderDocuments.accountId, actor.accountId),
          eq(tenderDocuments.type, input.type.id),
          eq(tenderDocuments.updatedAt, replaces.updatedAt),
          isNull(tenderDocuments.supersededAt),
        )).returning({ id: tenderDocuments.id });
      if (!prior) throw new RequestInputError('A declaração foi alterada. Reabra a versão atual e tente novamente.', 409);
      return insert(tx);
    }) : fileId ? await deps.db.transaction(async (tx) => {
      // Depois do envio, mantém a trava da conta apenas durante a validação e a gravação.
      await lockPeopleForAccount(tx, actor.accountId);
      await assertDocumentCreationAllowed(tx, actor, input);
      return insert(tx);
    }) : await insert(deps.db);
  } catch (error) {
    await removeDocumentFiles(storage, [fileKey]);
    throw error;
  }
  // Fora do try: com a linha já gravada, o arquivo não pode ser apagado se só a leitura da resposta falhar.
  return readDocumentView(deps, actor, documentId);
}

/** Reenviar o mesmo anexo da ficha após uma resposta perdida recupera o documento já gravado. */
export async function createPersonDocumentOnce(
  deps: VaultDeps, actor: VaultActor, input: NewDocumentInput, upload: DocumentUpload, uploadId: unknown,
): Promise<DocumentView> {
  const { personId } = input;
  if (input.type.owner !== 'PESSOA' || personId === null || typeof uploadId !== 'string'
    || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uploadId)) {
    throw new RequestInputError('Envio de documento pessoal inválido.');
  }
  // Os metadados e os bytes fazem parte da chave para que um mesmo ID nunca substitua outro arquivo.
  const fileId = createHash('sha256')
    .update(JSON.stringify([uploadId, input, upload.fileName])).update(upload.bytes).digest('hex');
  const key = documentFileKey(actor.accountId, fileId, upload.extension);
  return deps.db.transaction(async (tx) => {
    // Só os reenvios do mesmo objeto disputam a trava enquanto o R2 recebe o arquivo.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    const [existing] = await tx.select({ id: tenderDocuments.id }).from(tenderDocuments)
      .where(and(eq(tenderDocuments.accountId, actor.accountId), eq(tenderDocuments.personId, personId),
        eq(tenderDocuments.type, input.type.id), eq(tenderDocuments.fileKey, key))).limit(1);
    const txDeps = { ...deps, db: tx };
    return existing ? readDocumentView(txDeps, actor, existing.id) : createDocument(txDeps, actor, input, upload, undefined, fileId);
  });
}

/**
 * Altera a descrição e as datas e, se vier, troca o arquivo (o objeto novo é gravado antes, e o antigo só sai depois de a
 * linha apontar para o novo). O tipo e a pessoa não mudam. As regras do tipo valem sobre o que ficaria gravado.
 */
export async function updateDocument(
  deps: VaultDeps,
  actor: VaultActor,
  documentId: number,
  changes: DocumentChanges,
  upload: DocumentUpload | null,
): Promise<DocumentView> {
  const current = await findVisibleDocument(deps.db, actor, documentId);
  if (current.supersededAt) throw new RequestInputError('Esta via já foi substituída.', 409);
  const merged: DocumentFields = {
    description: changes.description !== undefined ? changes.description : current.description,
    issuedOn: changes.issuedOn !== undefined ? changes.issuedOn : current.issuedOn,
    validUntil: changes.validUntil !== undefined ? changes.validUntil : current.validUntil,
    reviewOn: changes.reviewOn !== undefined ? changes.reviewOn : changes.validUntil ? null : current.reviewOn,
    accountingYear: changes.accountingYear === undefined ? current.accountingYear : changes.accountingYear,
  };
  const type = findDocumentType(await listDocumentTypes(deps.db, actor.accountId), current.type);
  if (changes.confirmNoValidity) {
    merged.reviewOn = reviewDateWithoutValidity(merged);
  }
  if (type) {
    assertDocumentFields(type, merged);
  }
  if (changes.accountingYear !== undefined) await assertAccountingYear(deps.db, actor.accountId, changes.accountingYear);

  if (type && isDeclaration(type)) {
    if (upload) {
      return createDocument(deps, actor, { ...merged, type, personId: null, originNoticeId:current.originNoticeId }, upload, {
        id: current.id,
        updatedAt: current.updatedAt,
      });
    }
  }

  // Arquivo novo: o objeto vai para o R2 antes da linha (sem R2, 503 e nada muda).
  const storage = upload ? requireDocumentStorage(deps.storage) : null;
  const replacement = upload && storage ? { storage, upload, key: await storeDocumentFile(storage, actor.accountId, upload) } : null;
  const technicalEvidence = isCertificateType(type) || isContractEvidenceType(type);
  let savedId: number;
  try {
    savedId = await deps.db.transaction(async (tx) => {
      if (technicalEvidence && replacement) await lockTechnicalEvidence(tx, actor.accountId);
      const target = and(eq(tenderDocuments.accountId, actor.accountId), eq(tenderDocuments.id, documentId),
        eq(tenderDocuments.updatedAt, current.updatedAt), isNull(tenderDocuments.supersededAt));
      const [locked] = await tx.select({ id: tenderDocuments.id }).from(tenderDocuments).where(target).for('update');
      if (!locked) throw new RequestInputError('O documento foi alterado. Reabra o arquivo e tente novamente.', 409);

      const newFile = replacement ? {
        fileKey: replacement.key,
        fileName: replacement.upload.fileName,
        fileType: replacement.upload.contentType,
        fileSize: replacement.upload.bytes.byteLength,
      } : null;
      if (newFile) {
        const [selected] = await tx.select({ id: tenderProposalDocuments.documentId }).from(tenderProposalDocuments)
          .where(and(eq(tenderProposalDocuments.accountId, actor.accountId), eq(tenderProposalDocuments.documentId, documentId))).limit(1);
        const [used]=await tx.select({id:preparationDocuments.documentId}).from(preparationDocuments)
          .where(and(eq(preparationDocuments.accountId,actor.accountId),eq(preparationDocuments.documentId,documentId))).limit(1);
        const [issued]=await tx.select({id:studioVersions.id}).from(studioVersions)
          .where(and(eq(studioVersions.accountId,actor.accountId),eq(studioVersions.documentId,documentId))).limit(1);
        if (selected || used || issued) {
          const [existing] = await tx.select({ total: count() }).from(tenderDocuments).where(eq(tenderDocuments.accountId, actor.accountId));
          if ((existing?.total ?? 0) >= MAX_DOCUMENTS_PER_ACCOUNT) {
            throw new RequestInputError(`Esta conta já tem ${MAX_DOCUMENTS_PER_ACCOUNT} documentos. Libere espaço para guardar a nova via.`);
          }
          await tx.update(tenderDocuments).set({ supersededAt: sql`now()`, updatedAt: sql`clock_timestamp()` }).where(target);
          const [newVersion] = await tx.insert(tenderDocuments).values({
            ...merged, ...newFile, originNoticeId:current.originNoticeId, accountId: actor.accountId, type: current.type, personId: current.personId, createdBy: actor.userId,
          }).returning({ id: tenderDocuments.id });
          if (!newVersion) throw new Error('Nova via não gravada');
          if (technicalEvidence) await copyTechnicalEvidence(tx, actor.accountId, documentId, newVersion.id, isCertificateType(type));
          return newVersion.id;
        }
      }
      await tx.update(tenderDocuments).set({ ...merged, ...newFile, updatedAt: sql`clock_timestamp()` }).where(target);
      return documentId;
    });
  } catch (error) {
    if (replacement) {
      await removeDocumentFiles(replacement.storage, [replacement.key]);
    }
    throw error;
  }
  if (replacement && savedId === documentId) {
    await removeDocumentFiles(replacement.storage, [current.fileKey]);
  }
  return readDocumentView(deps, actor, savedId);
}

export async function recordDeclarationSignature(
  deps: VaultDeps, actor: VaultActor, id: number, signed: boolean,
): Promise<DocumentView> {
  const current = await findVisibleDocument(deps.db, actor, id);
  if (!isDeclaration(findDocumentType(await listDocumentTypes(deps.db, actor.accountId), current.type))) {
    throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
  }
  const [updated] = await deps.db.update(tenderDocuments)
    .set({ signatureConfirmedAt: signed ? sql`coalesce(${tenderDocuments.signatureConfirmedAt}, now())` : null, updatedAt: sql`now()` })
    .where(and(eq(tenderDocuments.id, id), eq(tenderDocuments.accountId, actor.accountId),
      eq(tenderDocuments.type, current.type), isNull(tenderDocuments.supersededAt)))
    .returning({ id: tenderDocuments.id });
  if (!updated) throw new RequestInputError('Esta via já foi substituída.', 409);
  return readDocumentView(deps, actor, id);
}

/** Apaga o documento (e os avisos dele, por cascata) e, depois, o arquivo no R2. */
export async function deleteDocument(deps: VaultDeps, actor: VaultActor, documentId: number): Promise<void> {
  try {
    const [removed] = await deps.db.transaction((tx) => tx.delete(tenderDocuments)
      .where(and(eq(tenderDocuments.accountId, actor.accountId), eq(tenderDocuments.id, documentId))).returning({ fileKey: tenderDocuments.fileKey }));
    if (!removed) throw new RequestInputError(NOT_FOUND_MESSAGE, 404);
    await removeDocumentFiles(deps.storage, [removed.fileKey]);
  } catch (error) {
    if (isProposalDocumentReferenceError(error)) {
      throw new RequestInputError('Este arquivo faz parte de uma proposta, preparação ou documento finalizado. Preserve o histórico e cadastre uma nova via.', 409);
    }
    throw error;
  }
}

export function isProposalDocumentReferenceError(error: unknown): boolean {
  const source = error as { constraint?: string; cause?: { constraint?: string } } | null;
  return ['proposta_rascunho_documento_documento_fkey','preparacao_documento_fkey','editor_documento_fkey'].includes(source?.constraint ?? source?.cause?.constraint ?? '');
}

export interface DocumentLink {
  url: string;
  expiresInSeconds: number;
  fileName: string;
}

/** O link de abertura do arquivo, de vida curta, direto do R2; a chave não sai. Sem R2, 503. */
export async function documentLink(deps: VaultDeps, actor: VaultActor, documentId: number): Promise<DocumentLink> {
  const current = await findVisibleDocument(deps.db, actor, documentId);
  const link = await signDocumentFileLink(requireDocumentStorage(deps.storage), current.fileKey);
  return { ...link, fileName: current.fileName };
}

export async function readVaultDocumentFile(deps: VaultDeps, actor: VaultActor, documentId: number, signal: AbortSignal) {
  const row = await findVisibleDocument(deps.db, actor, documentId);
  if (row.fileSize <= 0 || row.fileSize > MAX_DOCUMENT_BYTES) {
    throw new RequestInputError('O arquivo está fora do limite de tamanho.', 413);
  }
  const bytes = await requireDocumentStorage(deps.storage).getObject(row.fileKey, signal);
  if (!bytes) throw new RequestInputError('Arquivo do documento não encontrado.', 404);
  if (bytes.length !== row.fileSize) throw new RequestInputError('Não foi possível ler o arquivo completo.', 502);
  return { bytes, fileName: row.fileName, fileType: row.fileType };
}
