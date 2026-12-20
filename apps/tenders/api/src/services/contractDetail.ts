import { and, eq } from 'drizzle-orm';
import { pncpPageUrl } from '../pncpEndpoints';
import { RequestInputError } from '../utils/requestInput';
import type { TendersDb } from '../collector/database';
import type { ContractTermSummary } from '../collector/contractMapping';
import { parseMunicipalNoticeReference } from '../collector/municipalSources';
import { domScPurchaseNumber } from '../collector/domScLinks';
import { isSacopDetailLink, readSacopDocuments } from '../collector/tceMaSacopSource';
import { PNCP_CONTRACT_KEY_PATTERN, PURCHASE_CONTROL_NUMBER, contractOriginOf, isContractKey, type ContractOrigin } from '../contractStore/layout';
import { contractExists, readContract } from '../contractStore/queries';
import { ContractStoreTimeoutError, ContractStoreUnavailableError } from '../contractStore/reader';
import { readPncpLiveContract } from './pncpLiveClient';
import { tenderContractFavorites, tenderNotices, tenderNoticeSourceRefs } from '../db/schema';
import type { SupplierPersonType } from '../domains';
import { contractPncpLink, contractTypeLabel, type ContractContext } from './contractSearch';
import { toBrasiliaIso } from './dates';
import type { SearchRequester } from './noticeSearch';
import type { ObjectStorage } from '../objectStorage';
import { municipalCatalogIndex, municipalRecordMatchesContract, type MunicipalArchiveRecord, type MunicipalValueBasis } from '../contractStore/municipalRecords';

// Detalhe do contrato e favoritos (planos .plans/licitacoes-contratos-a-vencer.md,
// Parte B, e .plans/licitacoes-contratos-no-r2.md, Parte R2). O contrato é
// público e mora no armazém do R2, identificado pelo número de controle do PNCP
// (a "chave"); o favorito é só da pessoa, na conta da requisição, e guarda a chave.

export const CONTRACT_NOT_FOUND = 'Contrato não encontrado';

/** Aditivo ou rescisão do contrato, como o PNCP informa (sem os apostilamentos). */
export interface ContractAmendmentView {
  type: string | null;
  number: string | null;
  sequence: number | null;
  signedAt: string | null;
  endDate: string | null;
  addedValue: number | null;
  changesTerm: boolean;
  id?: string;
  effectiveFrom?: string;
  publishedAt?: string;
  reduction?: number;
  periodValue?: number;
  updatedTotal?: number;
  valueBasis?: typeof MunicipalValueBasis[keyof typeof MunicipalValueBasis];
}

export interface ContractDetail {
  /** Número de controle do PNCP: o identificador do contrato nas rotas, nos favoritos e nos avisos. */
  pncpControlNumber: string;
  purchaseControlNumber: string | null;
  contractYear: number;
  contractSequence: number;
  contractNumber: string | null;
  processNumber: string | null;
  agencyCnpj: string | null;
  agencyName: string | null;
  governmentSphere: string | null;
  unitCode: string | null;
  unitName: string | null;
  state: string | null;
  cityName: string | null;
  cityIbgeCode: string | null;
  categoryId: number | null;
  categoryName: string | null;
  contractTypeId: number | null;
  /** Nome curto do tipo (`CONTRACT_TYPES`); tipo fora da lista, o nome que veio. */
  contractTypeName: string | null;
  contractObject: string;
  additionalInformation: string | null;
  supplierPersonType: SupplierPersonType | null;
  /** CNPJ (14 dígitos) ou, na pessoa física, o CPF mascarado. */
  supplierDocument: string | null;
  supplierName: string | null;
  initialValue: number | null;
  globalValue: number | null;
  signedAt: string | null;
  termStart: string | null;
  /** null: sem data de fim, ou com uma fora do normal. */
  originalTermEnd: string | null;
  /** null: sem vencimento. */
  expiresOn: string | null;
  isExtended: boolean;
  /** Termos conferidos no PNCP; null = sem sinal de alteração (termos não consultados). */
  amendments: ContractAmendmentView[] | null;
  refreshAmendments?: boolean;
  archivedOriginFiles?: boolean;
  publishedAt: string | null;
  pncpUpdatedAt: string | null;
  lastCollectedAt: string | null;
  /** Página do contrato no PNCP; null nos contratos federais do Compras.gov.br, que não têm (a tela não mostra o botão). */
  pncpLink: string | null;
  sourceLink?: string;
  sourceDate?: string;
  /** De onde vem o contrato: nos de COMPRASGOV, o vencimento é o da fonte e pode estar sem o último aditivo. */
  origin: ContractOrigin;
  /** Edital de origem na base (mesmo número de controle da compra), para abrir no app. */
  originNoticeId: number | null;
  /** Sem o edital na base: a página da compra no PNCP, montada pelo número de controle. */
  originPncpLink: string | null;
  /** Favorito de quem abriu o contrato (cada pessoa tem os seus). */
  isFavorite: boolean;
}

/** Página da compra de origem no PNCP, pelo número de controle; formato desconhecido: null. */
export function purchasePncpLink(purchaseControlNumber: string | null): string | null {
  const match = purchaseControlNumber?.trim().match(PURCHASE_CONTROL_NUMBER);
  if (!match) {
    return null;
  }
  const [, cnpj, sequence, year] = match;
  return pncpPageUrl(`/app/editais/${cnpj}/${year}/${sequence}`);
}

/** A chave do contrato vinda da URL; fora do formato, "não encontrado", sem consultar nada. */
export function parseContractKey(value: unknown): string {
  if (!isContractKey(value)) {
    throw new RequestInputError(CONTRACT_NOT_FOUND, 404);
  }
  return value;
}

/** Favorito da pessoa na conta, para o contrato informado. */
function favoriteOf(requester: SearchRequester, key: string) {
  return and(
    eq(tenderContractFavorites.accountId, requester.accountId),
    eq(tenderContractFavorites.userId, requester.userId),
    eq(tenderContractFavorites.contractKey, key),
  );
}

/** Compra de origem do contrato na base de editais, pela referência oficial da fonte. */
async function readOriginNoticeId(db: TendersDb, purchaseControlNumber: string | null,
  municipalReference: ReturnType<typeof parseMunicipalNoticeReference>,
): Promise<number | null> {
  if (municipalReference) {
    const [reference] = await db.select({ id: tenderNoticeSourceRefs.noticeId }).from(tenderNoticeSourceRefs)
      .where(and(eq(tenderNoticeSourceRefs.source, municipalReference.source), eq(tenderNoticeSourceRefs.nativeId, municipalReference.nativeId)))
      .limit(1);
    return reference?.id ?? null;
  }
  if (purchaseControlNumber === null) {
    return null;
  }
  const [notice] = await db
    .select({ id: tenderNotices.id })
    .from(tenderNotices)
    .where(eq(tenderNotices.pncpControlNumber, purchaseControlNumber))
    .limit(1);
  return notice?.id ?? null;
}

async function isFavoriteOf(db: TendersDb, requester: SearchRequester, key: string): Promise<boolean> {
  const [favorite] = await db
    .select({ createdAt: tenderContractFavorites.createdAt })
    .from(tenderContractFavorites)
    .where(favoriteOf(requester, key))
    .limit(1);
  return favorite !== undefined;
}

export function toAmendmentView(term: ContractTermSummary): ContractAmendmentView {
  return { ...term, addedValue: term.addedValue === null ? null : Number(term.addedValue) };
}

export function mergeMunicipalAmendments(existing: ContractAmendmentView[], record?: MunicipalArchiveRecord): ContractAmendmentView[] {
  if (!record) return existing;
  const bySequence = new Map(existing.filter((term) => term.sequence !== null).map((term) => [term.sequence, term]));
  const coveredSequences = new Set(record.terms.flatMap((term) => term.pncpSequence === undefined ? [] : [term.pncpSequence]));
  const municipal = record.terms.map((term): ContractAmendmentView => {
    const previous = bySequence.get(term.pncpSequence ?? null);
    return {
      id: term.id,
      type: term.label,
      number: term.number ?? previous?.number ?? null,
      sequence: term.pncpSequence ?? null,
      signedAt: term.signedAt ?? previous?.signedAt ?? null,
      endDate: term.effectiveUntil ?? previous?.endDate ?? null,
      addedValue: term.increase === undefined ? (term.verified ? null : previous?.addedValue ?? null) : Number(term.increase),
      changesTerm: term.changesTerm ?? previous?.changesTerm ?? false,
      ...(term.effectiveFrom === undefined ? {} : { effectiveFrom: term.effectiveFrom }),
      ...(term.publishedAt === undefined ? {} : { publishedAt: term.publishedAt }),
      ...(term.reduction === undefined ? {} : { reduction: Number(term.reduction) }),
      ...(term.periodValue === undefined ? {} : { periodValue: Number(term.periodValue) }),
      ...(term.updatedTotal === undefined ? {} : { updatedTotal: Number(term.updatedTotal) }),
      ...(term.valueBasis === undefined ? {} : { valueBasis: term.valueBasis }),
    };
  });
  return [...existing.filter((term) => term.sequence === null || !coveredSequences.has(term.sequence)), ...municipal];
}

export async function readRequiredContract(context: Pick<ContractContext, 'contractStore' | 'pncpLiveFetch'>, key: string, preferPncp = false) {
  const fetcher = PNCP_CONTRACT_KEY_PATTERN.test(key) ? context.pncpLiveFetch : undefined;
  if (preferPncp && fetcher) return readPncpLiveContract(key, fetcher);
  try {
    const data = await context.contractStore.query((connection) => readContract(connection, key));
    if (data) return data;
  } catch (error) {
    if (!fetcher || !(error instanceof ContractStoreUnavailableError || error instanceof ContractStoreTimeoutError)) throw error;
  }
  if (fetcher) return readPncpLiveContract(key, fetcher);
  throw new RequestInputError(CONTRACT_NOT_FOUND, 404);
}

export async function getContractDetail(
  context: ContractContext & { userFiles?: ObjectStorage | null }, requester: SearchRequester, key: string, preferPncp = false,
): Promise<ContractDetail> {
  const [data, catalog] = await Promise.all([
    readRequiredContract(context, key, preferPncp), municipalCatalogIndex(context.userFiles, true),
  ]);
  const stored = catalog?.contracts.get(key);
  const municipal = stored && municipalRecordMatchesContract(stored, data) ? stored : undefined;
  const origin = contractOriginOf(data.pncpControlNumber);
  const municipalReference = origin === 'MUNICIPAL' ? parseMunicipalNoticeReference(data.purchaseControlNumber) : null;
  const sourcePurchaseNumber = origin === 'MUNICIPAL' ? domScPurchaseNumber(data.purchaseControlNumber) : null;
  const purchaseControlNumber = municipalReference || sourcePurchaseNumber ? null : data.purchaseControlNumber;
  const sacopLink = isSacopDetailLink(data.sourceLink, 'contracts') ? data.sourceLink : null;
  const [originNoticeId, isFavorite, originalFile] = await Promise.all([
    readOriginNoticeId(context.db, purchaseControlNumber, municipalReference),
    isFavoriteOf(context.db, requester, key),
    sacopLink && !municipal ? readSacopDocuments(sacopLink, 'contracts')
      .then((files) => files.find(({ kind }) => /^(?:contrato|termo de contrato|instrumento contratual|carta-contrato)$/i.test(kind?.trim() ?? ''))?.url)
      .catch(() => undefined) : undefined,
  ]);
  const sourceLink = originalFile ?? data.sourceLink;
  const toNumber = (value: string | null) => (value === null ? null : Number(value));
  return {
    pncpControlNumber: data.pncpControlNumber,
    purchaseControlNumber: sourcePurchaseNumber ?? purchaseControlNumber,
    contractYear: data.contractYear,
    contractSequence: data.contractSequence,
    contractNumber: municipal?.contractNumber ?? data.contractNumber,
    processNumber: data.processNumber,
    agencyCnpj: data.agencyCnpj,
    agencyName: data.agencyName,
    governmentSphere: data.governmentSphere,
    unitCode: data.unitCode,
    unitName: data.unitName,
    state: data.state,
    cityName: data.cityName,
    cityIbgeCode: data.cityIbgeCode,
    categoryId: data.categoryId,
    categoryName: data.categoryName,
    contractTypeId: data.contractTypeId,
    contractTypeName: contractTypeLabel(data.contractTypeId, data.contractTypeName),
    contractObject: data.contractObject,
    additionalInformation: data.additionalInformation,
    supplierPersonType: data.supplierPersonType,
    supplierDocument: data.supplierDocument,
    supplierName: data.supplierName,
    initialValue: toNumber(data.initialValue),
    globalValue: toNumber(data.globalValue),
    signedAt: data.signedAt,
    termStart: data.termStart,
    originalTermEnd: data.originalTermEnd,
    expiresOn: data.expiresOn,
    isExtended: data.expiresOn !== data.originalTermEnd,
    amendments: municipal || data.amendments ? mergeMunicipalAmendments(data.amendments?.map(toAmendmentView) ?? [], municipal) : null,
    ...(municipal ? {
      refreshAmendments: !municipal.complete && data.amendments === null,
      archivedOriginFiles: municipal.originFiles.length > 0,
    } : {}),
    publishedAt: toBrasiliaIso(data.publishedAt),
    pncpUpdatedAt: toBrasiliaIso(data.pncpUpdatedAt),
    lastCollectedAt: toBrasiliaIso(data.lastCollectedAt),
    pncpLink: contractPncpLink(data.pncpControlNumber, data.agencyCnpj, data.contractYear, data.contractSequence),
    ...(sourceLink ? { sourceLink } : {}),
    ...(data.sourceDate ? { sourceDate: data.sourceDate } : {}),
    origin,
    originNoticeId,
    originPncpLink: originNoticeId === null ? purchasePncpLink(purchaseControlNumber) : null,
    isFavorite,
  };
}

/**
 * Marca o contrato como favorito da pessoa na conta. Repetir não duplica;
 * contrato que não está no armazém: 404 (o favorito só guarda a chave, então a
 * conferência é aqui).
 */
export async function addContractFavorite(
  context: ContractContext,
  requester: SearchRequester,
  key: string,
): Promise<{ pncpControlNumber: string; isFavorite: true }> {
  if (!(await context.contractStore.query((connection) => contractExists(connection, key)))) {
    throw new RequestInputError('O contrato precisa estar no acervo para ser monitorado.', 404);
  }
  await context.db
    .insert(tenderContractFavorites)
    .values({ accountId: requester.accountId, userId: requester.userId, contractKey: key })
    .onConflictDoNothing();
  return { pncpControlNumber: key, isFavorite: true };
}

/**
 * Tira o contrato dos favoritos da pessoa na conta. Se não era favorito, nada
 * muda. Não consulta o armazém: tirar o favorito vale mesmo enquanto os
 * contratos estão sendo atualizados.
 */
export async function removeContractFavorite(
  db: TendersDb,
  requester: SearchRequester,
  key: string,
): Promise<{ pncpControlNumber: string; isFavorite: false }> {
  await db.delete(tenderContractFavorites).where(favoriteOf(requester, key));
  return { pncpControlNumber: key, isFavorite: false };
}
