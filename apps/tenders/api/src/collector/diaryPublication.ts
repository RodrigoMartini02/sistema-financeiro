import { createHash } from 'node:crypto';
import { and, eq, or, type SQL } from 'drizzle-orm';
import { tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import type { DiaryArchive, StoredOfficialFile } from '../contractStore/diaryArchives';
import { publishDiaryNoticeFiles, readDiaryNoticeFiles } from '../contractStore/diaryArchives';
import { MUNICIPAL_CONTRACT_KEY_PREFIX } from '../contractStore/layout';
import {
  MunicipalActKind, municipalFileKey, type MunicipalArchiveRecord, type MunicipalArchiveTerm,
} from '../contractStore/municipalRecords';
import type { ContractStoreWriter } from '../contractStore/writer';
import { TENDER_MODALITIES, type GovernmentSphere } from '../domains';
import type { ObjectStorage } from '../objectStorage';
import { MAX_OFFICIAL_DOCUMENT_BYTES, fetchOfficialDocument } from '../services/officialDocuments';
import { readPncpLiveContract, readPncpLiveNotice } from '../services/pncpLiveClient';
import { RequestInputError } from '../utils/requestInput';
import type { ContractTermSummary, TenderContractRow } from './contractMapping';
import type { TendersDb } from './database';
import { DIARY_NOTICE_SOURCE, type DiaryEvidence } from './diaryEvidence';
import { domScPublishedFile, normalizeDiaryLabel, type DiaryActKind } from './domScArchive';
import { DOM_SC_ACT_ID, domScActLink } from './domScLinks';
import { payloadHash } from './mapping';
import { mergeFiles, mergeTerms, normalizedContractNumber } from './municipalRecordIngest';
import { upsertMunicipalNotices } from './municipalRuns';
import { readMunicipalFile } from './municipalSourceIo';

const actLabels: Record<DiaryActKind, string> = {
  edital: 'Edital', contrato: 'Contrato', aditivo: 'Aditivo', apostilamento: 'Apostilamento',
  retificacao: 'Retificação', rescisao: 'Rescisão', resultado: 'Resultado', outro: 'Publicação oficial',
};

export function primaryReference(act: DiaryEvidence, kind: 'edital' | 'contrato' | 'processo') {
  const candidates = [...new Set(act.references.filter((ref) => ref.kind === kind).map((ref) => ref.number))];
  if (candidates.length !== 1) return null;
  const [number, year] = candidates[0]!.split('/');
  return number && year ? { number, year: Number(year), full: candidates[0]! } : null;
}

export function officialControls(act: DiaryEvidence, kind: 'edital' | 'contrato') {
  return [...new Set(act.references.filter((ref) => ref.kind === 'pncp'
    && ref.number.slice(14, 17) === (kind === 'edital' ? '-1-' : '-2-')).map((ref) => ref.number))];
}

const numberMatches = (value: string | null, reference: ReturnType<typeof primaryReference>) =>
  Boolean(value && reference && normalizedContractNumber(value).replace(/\./g, '') === reference.number);

function authority(value: string) {
  return normalizeDiaryLabel(value).replace(/^municipio de /, 'prefeitura de ')
    .replace(/^(prefeitura|camara) municipal de /, '$1 de ');
}

export function matchesDiaryAuthority(act: DiaryEvidence, candidate: { agencyCnpj: string | null; agencyName: string | null; cityCode: string | null }, exactControl = false) {
  if (act.cityCode && candidate.cityCode && act.cityCode !== candidate.cityCode) return false;
  if (act.agencyCnpj && candidate.agencyCnpj && act.agencyCnpj !== candidate.agencyCnpj) return false;
  if (exactControl) return true;
  if (act.agencyCnpj && candidate.agencyCnpj === act.agencyCnpj) return true;
  return Boolean(act.cityCode && candidate.cityCode === act.cityCode && act.agency && candidate.agencyName
    && authority(act.agency) === authority(candidate.agencyName));
}

export function diaryTarget(act: DiaryEvidence): 'edital' | 'contrato' | null {
  if (['contrato', 'aditivo', 'apostilamento', 'rescisao'].includes(act.kind)) return 'contrato';
  if (act.kind === 'retificacao' && (officialControls(act, 'contrato').length || primaryReference(act, 'contrato'))) return 'contrato';
  if (['edital', 'retificacao', 'resultado'].includes(act.kind)) return 'edital';
  if (act.kind === 'outro') {
    const contract = officialControls(act, 'contrato').length;
    const notice = officialControls(act, 'edital').length;
    if (contract === 1 && !notice) return 'contrato';
    if (notice === 1 && !contract) return 'edital';
  }
  return null;
}

function explicitSphere(act: DiaryEvidence): GovernmentSphere | null {
  return act.cityCode && act.agency && /^(?:prefeitura|camara|municipio)\b/.test(authority(act.agency)) ? 'M' : null;
}

function originalIdentity(act: DiaryEvidence, reference: NonNullable<ReturnType<typeof primaryReference>>) {
  return payloadHash([act.state, act.cityCode, act.agencyCnpj ?? authority(act.agency ?? ''),
    reference.number, reference.year, act.kind === 'edital' ? act.modalityId : act.supplierCnpj]);
}

async function readDomScDocument(act: DiaryEvidence, fetcher: typeof fetch) {
  if (!DOM_SC_ACT_ID.test(act.code)) throw new Error('Identificador de publicação inválido.');
  const document = act.pdfUrl ? { url: act.pdfUrl, scope: 'publicacao' as const } : null;
  // Prefer the original published PDF. The fallback is the official edition and its page.
  const page = await fetcher(domScActLink(act.code), { signal: AbortSignal.timeout(15_000), redirect: 'error' })
    .then((response) => readMunicipalFile(response, 1024 * 1024)).catch((error) => {
      if (!document) throw error;
      return null;
    });
  const resolved = (page ? domScPublishedFile(page.toString('utf8')) : null) ?? document;
  if (!resolved) return null;
  const signal = AbortSignal.timeout(90_000);
  let response: Response;
  if (resolved.scope === 'edicao') {
    response = await fetcher(resolved.url, { signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const expected = 'https://s3cache.dom.sc.gov.br/edicoes' + new URL(resolved.url).pathname;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (location !== expected) throw new Error('Redirecionamento da edição fora da fonte oficial.');
      response = await fetcher(expected, { signal, redirect: 'error' });
    }
  } else {
    response = await fetchOfficialDocument(resolved.url, signal, fetcher);
  }
  const data = await readMunicipalFile(response, MAX_OFFICIAL_DOCUMENT_BYTES);
  if (data.subarray(0, 5).toString('ascii') !== '%PDF-' || !data.subarray(-8192).includes('%%EOF')) {
    throw new Error('A cópia publicada não passou na validação de PDF.');
  }
  return { data, url: resolved.url, page: 'page' in resolved ? resolved.page : undefined };
}

export async function diaryAttachment(
  storage: ObjectStorage, archive: DiaryArchive, bytes: number, act: DiaryEvidence,
  previous: StoredOfficialFile[], fetcher: typeof fetch = fetch,
): Promise<StoredOfficialFile | null> {
  const typeName = actLabels[act.kind];
  if (archive.format === 'pdf') return {
    name: archive.key.split('/').at(-1)!.slice(0, 160), digest: archive.sha256, contentType: 'application/pdf',
    bytes, archiveKey: archive.key, ...(act.page ? { page: act.page } : {}), sourceUrl: act.publicationUrl, typeName,
  };
  const reused = act.pdfUrl && previous.find((file) => file.sourceUrl === act.pdfUrl);
  if (reused) return reused;
  const document = await readDomScDocument(act, fetcher);
  if (!document) return null;
  const digest = createHash('sha256').update(document.data).digest('hex');
  if (!previous.some((file) => file.digest === digest)) {
    await storage.putObject(municipalFileKey(digest), document.data, 'application/pdf');
  }
  return {
    digest, name: `${act.title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 140)}.pdf`, contentType: 'application/pdf',
    bytes: document.data.length, sourceUrl: document.url, typeName, ...(document.page ? { page: document.page } : {}),
  };
}

const noticeProjection = {
  id: tenderNotices.id, agencyCnpj: tenderNotices.agencyCnpj, agencyName: tenderNotices.agencyName, cityCode: tenderNotices.cityIbgeCode,
  state: tenderNotices.state, purchaseNumber: tenderNotices.purchaseNumber, processNumber: tenderNotices.processNumber,
  purchaseYear: tenderNotices.purchaseYear, modalityId: tenderNotices.modalityId, control: tenderNotices.pncpControlNumber,
};

function noticeMatches(act: DiaryEvidence, row: { agencyCnpj: string | null; agencyName: string | null; cityCode: string | null;
  purchaseNumber: string | null; processNumber: string | null; purchaseYear: number | null; modalityId: number | null; state: string | null }) {
  const reference = primaryReference(act, 'edital');
  const process = primaryReference(act, 'processo');
  return row.state === act.state && matchesDiaryAuthority(act, row)
    && (reference ? row.purchaseYear === reference.year && numberMatches(row.purchaseNumber, reference)
      : process && row.purchaseYear === process.year && numberMatches(row.processNumber, process))
    && (!act.modalityId || row.modalityId === act.modalityId);
}

/**
 * Resultado da busca do edital de um ato: o edital encontrado, ou se o ato permite criar um edital
 * municipal novo (o que exige a trava da coleta, porque grava um edital que o PNCP poderia gravar junto).
 */
export type DiaryNoticeLookup = { id: number; creatable: false } | { id: null; creatable: boolean };

const notFound: DiaryNoticeLookup = { id: null, creatable: false };

/** Identidade do edital municipal que o ato criaria, quando ele traz tudo o que um edital novo precisa. */
function diaryNoticeIdentity(act: DiaryEvidence) {
  const reference = primaryReference(act, 'edital');
  const sphere = explicitSphere(act);
  if (act.kind !== 'edital' || !reference || !act.object || !act.modalityId || !sphere) return null;
  return { reference, sphere, object: act.object, modalityId: act.modalityId, nativeId: originalIdentity(act, reference) };
}

/**
 * Localiza o edital do ato sem criar edital municipal: só leituras, e a inclusão de um edital do PNCP pelo
 * número de controle (idempotente pela chave única, segura com a coleta do PNCP rodando). Roda sem a trava da coleta.
 */
export async function findDiaryNotice(db: TendersDb, act: DiaryEvidence, fetcher: typeof fetch = fetch): Promise<DiaryNoticeLookup> {
  const controls = officialControls(act, 'edital');
  if (controls.length > 1) return notFound;
  const control = controls[0];
  if (control) {
    const [existing] = await db.select(noticeProjection).from(tenderNotices).where(eq(tenderNotices.pncpControlNumber, control)).limit(1);
    if (existing) return existing.state === act.state && matchesDiaryAuthority(act, existing, true) ? { id: existing.id, creatable: false } : notFound;
    try {
      const row = await readPncpLiveNotice(control, fetcher);
      if (row.state !== act.state || !matchesDiaryAuthority(act, {
        agencyCnpj: row.agencyCnpj ?? null, agencyName: row.agencyName ?? null, cityCode: row.cityIbgeCode ?? null,
      }, true)) return notFound;
      await db.insert(tenderNotices).values(row).onConflictDoNothing({ target: tenderNotices.pncpControlNumber });
      const [saved] = await db.select({ id: tenderNotices.id }).from(tenderNotices).where(eq(tenderNotices.pncpControlNumber, control)).limit(1);
      return saved ? { id: saved.id, creatable: false } : notFound;
    } catch (error) {
      if (error instanceof RequestInputError && error.status === 404) return notFound;
      throw error;
    }
  }
  const ref = primaryReference(act, 'edital') ?? primaryReference(act, 'processo');
  const scope: SQL | undefined = or(act.cityCode ? eq(tenderNotices.cityIbgeCode, act.cityCode) : undefined,
    act.agencyCnpj ? eq(tenderNotices.agencyCnpj, act.agencyCnpj) : undefined);
  if (!ref || !scope) return notFound;
  const candidates = await db.select(noticeProjection).from(tenderNotices).where(and(scope, eq(tenderNotices.purchaseYear, ref.year),
    eq(tenderNotices.state, act.state))).limit(2001);
  if (candidates.length > 2000) return notFound;
  const matches = candidates.filter((row) => noticeMatches(act, row));
  if (matches.length) return matches.length === 1 ? { id: matches[0]!.id, creatable: false } : notFound;
  const identity = diaryNoticeIdentity(act);
  if (!identity) return notFound;
  // Edital municipal já criado por este ato numa passada anterior.
  const [created] = await db.select({ id: tenderNoticeSourceRefs.noticeId }).from(tenderNoticeSourceRefs)
    .where(and(eq(tenderNoticeSourceRefs.source, DIARY_NOTICE_SOURCE), eq(tenderNoticeSourceRefs.nativeId, identity.nativeId))).limit(1);
  return created ? { id: created.id, creatable: false } : { id: null, creatable: true };
}

/** Cria o edital municipal do ato. Exige a trava da coleta. */
export async function createDiaryNotice(db: TendersDb, act: DiaryEvidence): Promise<number | null> {
  const identity = diaryNoticeIdentity(act);
  if (!identity) return null;
  const { reference, sphere, object, modalityId, nativeId } = identity;
  const row = {
    procurementObject: object, agencyCnpj: act.agencyCnpj, agencyName: act.agency, governmentSphere: sphere,
    state: act.state, cityName: act.city, cityIbgeCode: act.cityCode, modalityId,
    modalityName: TENDER_MODALITIES.find(({ id }) => id === modalityId)?.name ?? null,
    purchaseYear: reference.year, purchaseNumber: reference.full, processNumber: primaryReference(act, 'processo')?.full ?? null,
    publishedAt: `${act.publishedAt}T00:00:00-03:00`, proposalClosesAt: act.proposalClosesAt, estimatedTotalValue: act.value,
    situationId: act.proposalClosesAt ? 1 : null, sourceSystemLink: act.publicationUrl,
    payloadHash: payloadHash([nativeId, object, act.proposalClosesAt, act.publishedAt]),
  };
  await upsertMunicipalNotices(db, DIARY_NOTICE_SOURCE, [{ nativeId, sourceDate: act.publishedAt, row }]);
  const [created] = await db.select({ id: tenderNoticeSourceRefs.noticeId }).from(tenderNoticeSourceRefs)
    .where(and(eq(tenderNoticeSourceRefs.source, DIARY_NOTICE_SOURCE), eq(tenderNoticeSourceRefs.nativeId, nativeId))).limit(1);
  return created?.id ?? null;
}

/** Localiza o edital e, se o ato permitir, cria o edital municipal (com a trava da coleta). */
export async function resolveDiaryNotice(db: TendersDb, act: DiaryEvidence, fetcher: typeof fetch = fetch): Promise<number | null> {
  const found = await findDiaryNotice(db, act, fetcher);
  if (found.id !== null) return found.id;
  return found.creatable ? createDiaryNotice(db, act) : null;
}

/** Liga o diário ao edital `id`: guarda o arquivo oficial na lista do edital no R2 (trava do acervo). */
export async function attachNoticeDiary(
  storage: ObjectStorage, archive: DiaryArchive, bytes: number, act: DiaryEvidence, id: number,
): Promise<boolean> {
  const files = await readDiaryNoticeFiles(storage, id);
  const file = await diaryAttachment(storage, archive, bytes, act, files);
  if (!file) return false;
  await publishDiaryNoticeFiles(storage, id, [file]);
  return true;
}

export async function publishNoticeDiary(
  db: TendersDb, storage: ObjectStorage, archive: DiaryArchive, bytes: number, act: DiaryEvidence,
): Promise<boolean> {
  const id = await resolveDiaryNotice(db, act);
  if (!id) return false;
  return attachNoticeDiary(storage, archive, bytes, act, id);
}

export async function diaryOriginNotice(db: TendersDb, act: DiaryEvidence): Promise<string | null> {
  const id = await resolveDiaryNotice(db, act);
  if (!id) return null;
  const [notice] = await db.select({ control: tenderNotices.pncpControlNumber }).from(tenderNotices).where(eq(tenderNotices.id, id)).limit(1);
  if (notice?.control) return notice.control;
  const [reference] = await db.select({ nativeId: tenderNoticeSourceRefs.nativeId }).from(tenderNoticeSourceRefs)
    .where(and(eq(tenderNoticeSourceRefs.noticeId, id), eq(tenderNoticeSourceRefs.source, DIARY_NOTICE_SOURCE))).limit(1);
  return reference ? `${DIARY_NOTICE_SOURCE}:${reference.nativeId}` : null;
}

export type DiaryContractCandidate = Awaited<ReturnType<ContractStoreWriter['readDiaryEvidenceTargets']>>[number];
export type DiaryContractTarget = Pick<TenderContractRow, 'pncpControlNumber' | 'contractNumber' | 'contractYear' |
  'agencyCnpj' | 'agencyName' | 'governmentSphere' | 'cityIbgeCode' | 'supplierDocument' | 'sourceLink'>;

export function chooseDiaryContract(act: DiaryEvidence, candidates: DiaryContractCandidate[]): DiaryContractTarget | null {
  const controls = officialControls(act, 'contrato');
  if (controls.length > 1) return null;
  const ref = primaryReference(act, 'contrato');
  const matches = candidates.filter((row) => {
    if (row.uf !== act.state) return false;
    if (act.supplierCnpj && row.fornecedor_documento && row.fornecedor_documento !== act.supplierCnpj) return false;
    const authority = { agencyCnpj: row.orgao_cnpj, agencyName: row.orgao_razao_social, cityCode: row.municipio_ibge };
    if (controls.length) return row.numero_controle_pncp === controls[0] && matchesDiaryAuthority(act, authority, true);
    return ref && ref.year === row.ano_contrato && numberMatches(row.numero_contrato, ref) && matchesDiaryAuthority(act, authority);
  });
  if (matches.length !== 1) return null;
  const row = matches[0]!;
  return { pncpControlNumber: row.numero_controle_pncp, contractNumber: row.numero_contrato, contractYear: row.ano_contrato,
    agencyCnpj: row.orgao_cnpj, agencyName: row.orgao_razao_social, governmentSphere: row.esfera, cityIbgeCode: row.municipio_ibge,
    supplierDocument: row.fornecedor_documento, sourceLink: row.link_fonte };
}

export function newDiaryContract(act: DiaryEvidence): TenderContractRow | null {
  const reference = primaryReference(act, 'contrato');
  const sphere = explicitSphere(act);
  if (act.kind !== 'contrato' || !reference || !act.object || !sphere
    || officialControls(act, 'contrato').length) return null;
  const key = MUNICIPAL_CONTRACT_KEY_PREFIX + originalIdentity(act, reference).slice(0, 40);
  return {
    pncpControlNumber: key, purchaseControlNumber: officialControls(act, 'edital')[0] ?? null,
    contractYear: reference.year, contractNumber: reference.full, contractSequence: 0,
    processNumber: primaryReference(act, 'processo')?.full ?? null, agencyCnpj: act.agencyCnpj, agencyName: act.agency,
    governmentSphere: sphere, unitCode: null, unitName: null, state: act.state, cityName: act.city, cityIbgeCode: act.cityCode,
    categoryId: null, categoryName: null, contractObject: act.object, additionalInformation: null, supplierPersonType: act.supplierCnpj ? 'PJ' : null,
    supplierDocument: act.supplierCnpj, supplierName: act.supplierName, initialValue: act.value, globalValue: act.value,
    signedAt: act.signedAt, termStart: act.termStart, originalTermEnd: act.termEnd, expiresOn: act.termEnd, contractTypeId: null, contractTypeName: 'Contrato',
    publishedAt: `${act.publishedAt}T00:00:00-03:00`, pncpUpdatedAt: null, pncpGlobalUpdatedAt: null,
    amendments: null, amendmentsReference: null, sourceLink: act.publicationUrl, sourceDate: act.publishedAt,
    payloadHash: payloadHash([key, act.object, act.signedAt, act.publishedAt]),
  };
}

export async function publishContractDiary(
  storage: ObjectStorage, archive: DiaryArchive, bytes: number, act: DiaryEvidence, target: DiaryContractTarget, old?: MunicipalArchiveRecord,
  officialTerms?: ContractTermSummary[] | null,
): Promise<MunicipalArchiveRecord | null> {
  if (!['F', 'E', 'M', 'D'].includes(target.governmentSphere ?? '')) return null;
  const cnpj = target.supplierDocument && /^\d{14}$/.test(target.supplierDocument) ? target.supplierDocument : null;
  const identity = payloadHash(target.supplierDocument);
  const record: MunicipalArchiveRecord = old ?? {
    contractKey: target.pncpControlNumber, supplierCnpj: cnpj, ...(cnpj ? {} : { supplierIdentity: identity }), agencyCnpj: target.agencyCnpj ?? undefined,
    contractNumber: target.contractNumber ?? undefined, year: target.contractYear, sphere: target.governmentSphere as GovernmentSphere,
    sources: [act.publicationUrl], files: [], originFiles: [], terms: [],
  };
  if ((record.supplierCnpj ? record.supplierCnpj !== cnpj : record.supplierIdentity !== identity && record.supplierIdentity !== payloadHash(null))
    || record.year !== target.contractYear
    || (record.agencyCnpj && record.agencyCnpj !== target.agencyCnpj)) return null;
  const seen = [...record.files, ...record.terms.flatMap((term) => term.files)];
  const file = await diaryAttachment(storage, archive, bytes, act, seen);
  if (!file) return null;
  const kind = act.kind === 'aditivo' ? MunicipalActKind.Amendment : act.kind === 'apostilamento' ? MunicipalActKind.Apostille
    : act.kind === 'rescisao' ? MunicipalActKind.Termination : MunicipalActKind.Other;
  const base = { ...record, supplierCnpj: cnpj, supplierIdentity: cnpj ? undefined : identity, sources: [...new Set([...record.sources, act.publicationUrl])] };
  if (act.kind === 'contrato') return { ...base, files: mergeFiles(record.files, [file]) };
  const compatibleTerms = act.termNumber && act.signedAt ? (officialTerms ?? []).filter((summary) =>
    summary.sequence !== null && summary.number && summary.signedAt === act.signedAt
    && normalizedContractNumber(summary.number) === normalizedContractNumber(act.termNumber!)
    && normalizeDiaryLabel(summary.type ?? '').includes(normalizeDiaryLabel(actLabels[act.kind]))) : [];
  const sequence = compatibleTerms.length === 1 ? compatibleTerms[0]!.sequence ?? undefined : undefined;
  const stableTerm = act.termNumber && act.signedAt
    ? payloadHash([record.contractKey, kind, normalizedContractNumber(act.termNumber), act.signedAt]) : act.code;
  const term: MunicipalArchiveTerm = {
    id: archive.publisher === 'dom-sc' ? `dom-sc:${act.code}` : `diario:${stableTerm}`,
    ...(sequence !== undefined ? { pncpSequence: sequence } : {}),
    kind, label: actLabels[act.kind], number: act.termNumber ?? undefined, signedAt: act.signedAt ?? undefined,
    description: act.object ?? undefined,
    publishedAt: act.publishedAt, sources: [act.publicationUrl], files: [file],
    effectiveFrom: act.termStart ?? undefined, effectiveUntil: act.termEnd ?? undefined,
    changesTerm: act.termEnd !== null || undefined,
    increase: act.increase ?? undefined, reduction: act.reduction ?? undefined,
    financialEffect: Boolean(act.increase || act.reduction) || undefined,
  };
  return { ...base, terms: mergeTerms(record.terms, [term]) };
}

export async function loadDiaryPncpContract(act: DiaryEvidence): Promise<TenderContractRow | null> {
  const [control, ...others] = officialControls(act, 'contrato');
  if (!control || others.length) return null;
  try {
    const row = await readPncpLiveContract(control);
    return row.state === act.state && matchesDiaryAuthority(act, {
      agencyCnpj: row.agencyCnpj, agencyName: row.agencyName, cityCode: row.cityIbgeCode,
    }, true) && (!act.supplierCnpj || row.supplierDocument === act.supplierCnpj) ? row : null;
  } catch (error) {
    if (error instanceof RequestInputError && error.status === 404) return null;
    throw error;
  }
}
