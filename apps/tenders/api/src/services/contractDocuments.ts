import { z } from 'zod/v4';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import { contractExpiryFromTerms } from '../collector/contractMapping';
import { readMunicipalFile } from '../collector/municipalSourceIo';
import type { PncpContractKey } from '../collector/pncpClient';
import { contractOriginOf, PURCHASE_CONTROL_NUMBER } from '../contractStore/layout';
import type { TenderContractRow } from '../collector/contractMapping';
import { RequestInputError } from '../utils/requestInput';
import { mergeMunicipalAmendments, readRequiredContract, toAmendmentView } from './contractDetail';
import { municipalCatalogIndex, municipalFileKey, municipalRecordMatchesContract, type MunicipalArchiveFile } from '../contractStore/municipalRecords';
import type { ObjectStorage } from '../objectStorage';
import type { ContractContext } from './contractSearch';
import { toBrasiliaIso } from './dates';
import { readFederalDocuments } from './federalDocuments';
import { readMunicipalDocuments } from './municipalDocuments';
import { type OfficialDocument } from './officialDocuments';
import { pncpAppReference } from '../collector/pncpAppReferences';
import { createPncpDetailSource } from './pncpDetails';
import { pncpMainApiBaseUrl } from '../pncpEndpoints';

type DocumentContext = Pick<ContractContext, 'contractStore' | 'pncpLiveFetch'> & { userFiles?: ObjectStorage | null };
const FILES_LIST_MAX_BYTES = 2 * 1024 * 1024;
const SOURCE_UNAVAILABLE = 'Não foi possível consultar os arquivos da fonte oficial agora.';
const fileSchema = z.object({
  sequencialDocumento: z.number().int().positive(),
  titulo: z.string().trim().nullish(),
  tipoDocumentoNome: z.string().trim().nullish(),
  dataPublicacaoPncp: z.string().nullish(),
  statusAtivo: z.boolean().nullish(),
});

export async function readArchivedMunicipalContract(context: DocumentContext, key: string, known?: TenderContractRow) {
  const record = (await municipalCatalogIndex(context.userFiles, true))?.contracts.get(key);
  if (!record) return undefined;
  const contract = known ?? await readRequiredContract(context, key);
  return municipalRecordMatchesContract(record, contract) ? record : undefined;
}

export async function sendArchivedMunicipalFile(res: Response, storage: ObjectStorage, file: MunicipalArchiveFile): Promise<void> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  res.once('close', stop);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(file.archiveKey ? 300_000 : 45_000)]);
  try {
    const key = file.archiveKey ?? municipalFileKey(file.digest);
    const stream = storage.openObject ? await storage.openObject(key, signal) : undefined;
    const bytes = stream === undefined ? await storage.getObject(key) : null;
    if (!stream && !bytes) throw new RequestInputError('Arquivo oficial indisponível.', 404);
    res.attachment(file.name);
    res.set({
      'Content-Type': file.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    if (stream) await pipeline(stream, res, { signal });
    else res.send(Buffer.from(bytes!));
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      if (!res.destroyed) res.destroy();
      return;
    }
    if (error instanceof RequestInputError) throw error;
    throw new RequestInputError('Não foi possível baixar o arquivo arquivado agora.', 502);
  } finally {
    res.off('close', stop);
  }
}

function pncpReference(key: string): PncpContractKey | null {
  const match = PURCHASE_CONTROL_NUMBER.exec(key);
  if (!match || Number(match[2]) < 1) return null;
  const [, agencyCnpj, sequence, year] = match;
  return { agencyCnpj: agencyCnpj!, year: Number(year), sequence: Number(sequence) };
}

export async function readPncpContractDocuments(
  reference: PncpContractKey,
  term: number | undefined,
  fetcher: typeof fetch = fetch,
): Promise<OfficialDocument[]> {
  const { agencyCnpj, year, sequence } = reference;
  const termPath = term === undefined ? '' : `/termos/${term}`;
  return readPncpDocuments(`${agencyCnpj}/contratos/${year}/${sequence}${termPath}`, fetcher);
}

export function readPncpOriginDocuments(reference: PncpContractKey, fetcher: typeof fetch = fetch): Promise<OfficialDocument[]> {
  const { agencyCnpj, year, sequence } = reference;
  return readPncpDocuments(`${agencyCnpj}/compras/${year}/${sequence}`, fetcher);
}

async function readPncpDocuments(path: string, fetcher: typeof fetch): Promise<OfficialDocument[]> {
  const url = `${pncpMainApiBaseUrl()}/v1/orgaos/${path}/arquivos`;
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(8_000), redirect: 'error' });
    if (response.status === 204 || response.status === 404) {
      await response.body?.cancel();
      return [];
    }
    const raw: unknown = JSON.parse((await readMunicipalFile(response, FILES_LIST_MAX_BYTES)).toString('utf8'));
    if (!Array.isArray(raw)) throw new Error('Formato de lista inesperado.');
    const unique = new Map<number, OfficialDocument>();
    for (const entry of raw) {
      const parsed = fileSchema.safeParse(entry);
      if (!parsed.success || parsed.data.statusAtivo === false) continue;
      const file = parsed.data;
      unique.set(file.sequencialDocumento, {
        sequence: file.sequencialDocumento,
        title: file.titulo || null,
        typeName: file.tipoDocumentoNome || null,
        publishedAt: toBrasiliaIso(file.dataPublicacaoPncp),
        url: `${url}/${file.sequencialDocumento}`,
      });
    }
    return [...unique.values()];
  } catch {
    throw new RequestInputError(SOURCE_UNAVAILABLE, 503);
  }
}

/** O edital pode ter sido publicado mesmo que a compra ainda não esteja no catálogo local. */
export async function getContractOriginDocuments(
  context: DocumentContext,
  key: string,
  fetcher: typeof fetch = fetch,
): Promise<OfficialDocument[]> {
  const { purchaseControlNumber } = await readRequiredContract(context, key);
  if (purchaseControlNumber?.slice(14, 17) !== '-1-') return [];
  const reference = pncpReference(purchaseControlNumber);
  if (!reference) return [];
  return readPncpOriginDocuments(reference, fetcher);
}

async function readSupplementalContractDocuments(contract: TenderContractRow): Promise<OfficialDocument[]> {
  if (contractOriginOf(contract.pncpControlNumber) === 'FEDERAL' || contract.governmentSphere?.trim().toUpperCase() === 'F') {
    return readFederalDocuments(contract);
  }
  const files = await readMunicipalDocuments(contract.sourceLink ?? null, 'contracts');
  return files.map((file, index) => ({
    sequence: index + 1, title: file.title ?? file.kind, typeName: file.kind, url: file.url, publishedAt: file.publishedAt ?? null,
  }));
}

export async function getContractDocuments(
  context: DocumentContext,
  key: string,
  term?: number,
  fetcher: typeof fetch = fetch,
): Promise<OfficialDocument[]> {
  const contract = await readRequiredContract(context, key);
  const reference = pncpReference(key) ?? pncpAppReference(contract.sourceLink ?? null, 'contratos');
  if (term !== undefined) return reference ? readPncpContractDocuments(reference, term, fetcher) : [];
  if (!reference) return readSupplementalContractDocuments(contract);

  const official = await readPncpContractDocuments(reference, undefined, fetcher).then(
    (files) => ({ files, error: null }),
    (error: unknown) => ({ files: [], error }),
  );
  if (official.files.length) return official.files;
  const supplemental = await readSupplementalContractDocuments(contract);
  if (!supplemental.length && official.error) throw official.error;
  return supplemental;
}

export async function getCurrentContractAmendments(context: DocumentContext, key: string) {
  const contract = await readRequiredContract(context, key);
  const municipal = await readArchivedMunicipalContract(context, key, contract);
  const reference = pncpReference(key) ?? pncpAppReference(contract.sourceLink ?? null, 'contratos');
  if (!reference || municipal?.complete) return mergeMunicipalAmendments(contract.amendments?.map(toAmendmentView) ?? [], municipal);
  let terms: unknown[] | null;
  const deadline = Date.now() + 10_000;
  try {
    terms = await createPncpDetailSource().fetchContractTerms(reference, () => deadline - Date.now());
  } catch {
    if (municipal?.terms.length) return mergeMunicipalAmendments(contract.amendments?.map(toAmendmentView) ?? [], municipal);
    throw new RequestInputError('Não foi possível consultar os aditivos da fonte oficial agora.', 503);
  }
  return mergeMunicipalAmendments(contractExpiryFromTerms(contract.originalTermEnd, terms ?? []).amendments.map(toAmendmentView), municipal);
}
