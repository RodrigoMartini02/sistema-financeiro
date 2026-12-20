import { createHash } from 'node:crypto';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import {
  municipalFileKey, publishMunicipalCatalog, type MunicipalArchiveFile, type MunicipalArchiveRecord,
  type MunicipalArchiveTerm, type MunicipalCatalog, type MunicipalFileInput, type MunicipalRecordInput,
} from '../contractStore/municipalRecords';
import type { ObjectStorage } from '../objectStorage';
import { fileFormat, fileName, fetchOfficialDocument, MAX_OFFICIAL_DOCUMENT_BYTES, OFFICIAL_DOCUMENT_TIMEOUT_MS } from '../services/officialDocuments';
import { readMunicipalFile } from './municipalSourceIo';
import type { PncpContractKey } from './pncpClient';
import { isDomScPdfUrl } from './domScLinks';
import { isOfficialPncpUrl } from '../pncpEndpoints';

interface IngestOptions {
  fetcher?: typeof fetch;
  localDirectory?: string;
  deadlineAt?: number;
  officialReferences?: { contract: PncpContractKey | null; origin: PncpContractKey | null };
}

const unique = (values: string[]) => [...new Set(values)].sort();
export function normalizedContractNumber(value: string) {
  return value.replace(/\s+/g, '').replace(/(?:\/\d{4})$/, '').replace(/^0+(?=\d)/, '').toUpperCase();
}

export interface MunicipalContractIdentity {
  contractKey: string;
  supplierCnpj: string | null;
  agencyCnpj: string | null;
  contractNumber: string | null;
  year: number;
  sphere: string | null;
}

export function matchesMunicipalIdentity(input: MunicipalRecordInput, identity: MunicipalContractIdentity): boolean {
  return input.contractKey === identity.contractKey && identity.sphere === 'M'
    && input.supplierCnpj === identity.supplierCnpj && input.year === identity.year
    && (!input.agencyCnpj || input.agencyCnpj === identity.agencyCnpj)
    && (!input.contractNumber || !identity.contractNumber
      || normalizedContractNumber(input.contractNumber) === normalizedContractNumber(identity.contractNumber));
}

async function localBytes(root: string, path: string): Promise<Buffer> {
  const directory = await realpath(root);
  const absolute = await realpath(resolve(directory, path));
  const location = relative(directory, absolute);
  if (!location || location === '..' || /^\.\.[\\/]/.test(location) || isAbsolute(location)) {
    throw new Error('Arquivo original fora da pasta do lote.');
  }
  const handle = await open(absolute, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size <= 0 || info.size > MAX_OFFICIAL_DOCUMENT_BYTES) {
      throw new Error('O arquivo excede o limite ou está vazio.');
    }
    const bytes = Buffer.alloc(info.size);
    for (let offset = 0; offset < bytes.length;) {
      const part = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!part.bytesRead) throw new Error('O arquivo mudou durante a leitura.');
      offset += part.bytesRead;
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

async function readFile(input: MunicipalFileInput, options: IngestOptions) {
  if (input.localFile) {
    if (!options.localDirectory) throw new Error('Pasta do lote não informada.');
    return { bytes: await localBytes(options.localDirectory, input.localFile), mime: '', disposition: null };
  }
  const remaining = Math.min(OFFICIAL_DOCUMENT_TIMEOUT_MS, (options.deadlineAt ?? Infinity) - Date.now());
  if (remaining <= 0) throw new Error('Prazo de coleta atingido.');
  const response = await fetchOfficialDocument(input.url!, AbortSignal.timeout(remaining), options.fetcher ?? fetch);
  return {
    bytes: await readMunicipalFile(response, MAX_OFFICIAL_DOCUMENT_BYTES),
    mime: (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(),
    disposition: response.headers.get('content-disposition'),
  };
}

export function mergeFiles(previous: MunicipalArchiveFile[], next: MunicipalArchiveFile[]) {
  return [...new Map([...previous, ...next].map((file) => [file.digest, file])).values()];
}

function linkedPncpFile(
  url: URL, input: MunicipalRecordInput, scope: 'contract' | 'origin' | number | undefined, options: IngestOptions,
): boolean {
  if (!isOfficialPncpUrl(url) || scope === undefined) return false;
  const match = /^\/api\/pncp\/v1\/orgaos\/(\d{14})\/(compras|contratos)\/(\d{4})\/(\d+)(?:\/termos\/(\d+))?\/arquivos\/\d+$/.exec(url.pathname);
  if (!match || match[2] !== (scope === 'origin' ? 'compras' : 'contratos')) return false;
  if (typeof scope === 'number' ? Number(match[5]) !== scope : match[5] !== undefined) return false;
  const key = /^(\d{14})-2-(\d+)\/(\d{4})$/.exec(input.contractKey);
  const direct = key ? { agencyCnpj: key[1], sequence: Number(key[2]), year: Number(key[3]) } : null;
  const reference = scope === 'origin' ? options.officialReferences?.origin : direct ?? options.officialReferences?.contract;
  return Boolean(reference && reference.agencyCnpj === match[1] && reference.year === Number(match[3]) && reference.sequence === Number(match[4]));
}

export function mergeTerms(previous: MunicipalArchiveTerm[], next: MunicipalArchiveTerm[]) {
  const terms = [...previous];
  for (const incoming of next) {
    let indexes = terms.flatMap((term, index) => term.id === incoming.id || (
      incoming.pncpSequence !== undefined && term.pncpSequence === incoming.pncpSequence
    ) ? [index] : []);
    if (indexes.length === 0 && incoming.number && incoming.signedAt) {
      const matchingEvidence = terms.flatMap((term, index) => term.kind === incoming.kind && term.number && term.signedAt === incoming.signedAt
        && normalizedContractNumber(term.number) === normalizedContractNumber(incoming.number!)
        && term.id.split(':', 1)[0] !== incoming.id.split(':', 1)[0] ? [index] : []);
      if (matchingEvidence.length === 1) indexes = matchingEvidence;
    }
    const index = indexes[0];
    if (index === undefined) {
      terms.push(incoming);
      continue;
    }
    const aliases = indexes.map((position) => terms[position]!);
    const first = terms[index]!;
    let merged = incoming;
    for (const previousTerm of aliases) {
      const preferential = previousTerm.verified && !incoming.verified ? previousTerm : incoming;
      // Values from a reviewed document stay authoritative, including a field left blank.
      merged = {
        ...merged, ...preferential, id: first.id,
        pncpSequence: merged.pncpSequence ?? previousTerm.pncpSequence ?? first.pncpSequence,
        sources: unique([...previousTerm.sources, ...merged.sources]),
        files: mergeFiles(previousTerm.files, merged.files),
        increase: preferential.increase,
        reduction: preferential.reduction,
        periodValue: preferential.periodValue,
        updatedTotal: preferential.updatedTotal,
        valueBasis: preferential.valueBasis,
        financialEffect: preferential.financialEffect,
      };
    }
    terms[index] = merged;
    for (const duplicate of indexes.slice(1).reverse()) terms.splice(duplicate, 1);
  }
  return terms;
}

export async function ingestMunicipalRecords(
  storage: ObjectStorage, catalog: MunicipalCatalog, inputs: MunicipalRecordInput[], options: IngestOptions = {},
) {
  const records = new Map(catalog.records.map((record) => [record.contractKey, record]));
  const stored = new Set(catalog.records.flatMap((record) => [
    ...record.files, ...record.originFiles, ...record.terms.flatMap((term) => term.files),
  ].map((file) => file.digest)));
  let archived = 0;
  let failures = 0;
  let pendingReview = 0;
  let updated = 0;
  const failedRecords = new Set<string>();
  for (const input of inputs) {
    const previous = records.get(input.contractKey);
    if (previous && (previous.supplierCnpj !== input.supplierCnpj
      || (input.agencyCnpj && previous.agencyCnpj && previous.agencyCnpj !== input.agencyCnpj))) {
      failedRecords.add(input.contractKey);
      continue;
    }
    const fileList = async (
      files: MunicipalFileInput[], scope: 'contract' | 'origin' | number | undefined, previousFiles: MunicipalArchiveFile[] = [],
    ) => {
      const accepted: MunicipalArchiveFile[] = [];
      for (const source of files) {
        // Municipal document indexes can point to another vendor's file. A reviewed digest
        // keeps the published copy tied to the document whose identity was checked.
        const url = source.localFile ? null : URL.parse(source.url ?? '');
        if (!source.expectedDigest) {
          if (!url || !isOfficialPncpUrl(url)) {
            if (!source.localFile && previousFiles.some((file) => file.sourceUrl === source.url)) continue;
            pendingReview += 1;
            continue;
          }
          if (!linkedPncpFile(url, input, scope, options)) {
            failures += 1;
            failedRecords.add(input.contractKey);
            continue;
          }
        }
        try {
          if (options.deadlineAt && Date.now() >= options.deadlineAt) throw new Error('Prazo de coleta atingido.');
          const reusable = source.expectedDigest && url && isDomScPdfUrl(url)
            ? previousFiles.find((file) => file.digest === source.expectedDigest && file.sourceUrl === source.url)
            : undefined;
          if (reusable) {
            const key = municipalFileKey(reusable.digest);
            const existing = storage.openObject ? await storage.openObject(key) : await storage.getObject(key);
            if (existing) {
              if ('destroy' in existing) existing.destroy();
              accepted.push({ ...reusable, typeName: source.typeName });
              continue;
            }
            stored.delete(reusable.digest);
          }
          const payload = await readFile(source, options);
          const format = fileFormat(payload.bytes.subarray(0, 512), payload.mime);
          const digest = createHash('sha256').update(payload.bytes).digest('hex');
          if (source.expectedDigest && source.expectedDigest !== digest) throw new Error('O documento não corresponde à cópia conferida.');
          if (!stored.has(digest)) {
            await storage.putObject(municipalFileKey(digest), payload.bytes, format.contentType, { cacheControl: 'private, no-store' });
            stored.add(digest);
            archived += 1;
          }
          const name = fileName({ sequence: 1, title: source.title }, format.extension, payload.disposition);
          accepted.push({ digest, name, typeName: source.typeName, contentType: format.contentType, bytes: payload.bytes.length, sourceUrl: source.url });
        } catch {
          failures += 1;
          failedRecords.add(input.contractKey);
        }
      }
      return accepted;
    };
    const files = await fileList(input.files, 'contract', previous?.files);
    const originFiles = await fileList(input.originFiles, 'origin', previous?.originFiles);
    const terms: MunicipalArchiveTerm[] = [];
    for (const term of input.terms) {
      const existing = previous?.terms.find((entry) => entry.id === term.id
        || (term.pncpSequence !== undefined && entry.pncpSequence === term.pncpSequence));
      const byEvidence = !existing && term.number ? previous?.terms.filter((entry) => entry.verified && entry.number
        && normalizedContractNumber(entry.number) === normalizedContractNumber(term.number!)
        && entry.files.some((archived) => archived.sourceUrl !== undefined
          && term.files.some((candidate) => candidate.url === archived.sourceUrl))) ?? [] : [];
      const linked = existing ?? (byEvidence.length === 1 ? byEvidence[0] : undefined);
      terms.push({
        ...term,
        id: linked?.id ?? term.id,
        pncpSequence: term.pncpSequence ?? linked?.pncpSequence,
        files: await fileList(term.files, term.pncpSequence, linked?.files),
      });
    }
    const {
      files: _files, originFiles: _originFiles, terms: _terms, ...metadata
    } = input;
    const result: MunicipalArchiveRecord = {
      ...previous, ...metadata,
      sources: unique([...(previous?.sources ?? []), ...input.sources]),
      files: mergeFiles(previous?.files ?? [], files),
      originFiles: mergeFiles(previous?.originFiles ?? [], originFiles),
      terms: mergeTerms(previous?.terms ?? [], terms),
    };
    if (failedRecords.has(input.contractKey)) {
      result.refreshAfter = new Date(Date.now() + 60 * 60_000).toISOString();
      result.sourceRevision = previous?.sourceRevision;
    }
    if (JSON.stringify(result) !== JSON.stringify(previous)) {
      records.set(input.contractKey, result);
      updated += 1;
    }
  }
  const published = updated ? await publishMunicipalCatalog(storage, [...records.values()]) : catalog;
  return { archived, failures, pendingReview, updated, failedRecords, catalog: published };
}
