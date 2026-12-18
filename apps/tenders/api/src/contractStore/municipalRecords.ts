import { randomUUID } from 'node:crypto';
import { z } from 'zod/v4';
import { domScContractEvidence } from '../collector/domScRecord';
import type { ObjectStorage } from '../objectStorage';
import { storedOfficialFileSchema } from './diaryArchives';
import { isContractKey } from './layout';
import type { TenderContractRow } from '../collector/contractMapping';
import { payloadHash } from '../collector/mapping';

const PREFIX = 'contratos/complementos-municipais';
export const MUNICIPAL_RECORDS_KEY = `${PREFIX}/catalogo.json`;
export const municipalFileKey = (digest: string) => `${PREFIX}/arquivos/${digest}`;
const date = z.iso.date();
const number = z.string().trim().min(1).max(160);
const cnpj = z.string().regex(/^\d{14}$/);
const amount = z.string().regex(/^-?\d{1,16}(?:\.\d{1,6})?$/);
const provenance = z.url({ protocol: /^https$/ });
const digest = z.string().regex(/^[\da-f]{64}$/);
const sequence = z.number().int().positive();
export const municipalTermId = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,179}$/;

export const MunicipalActKind = {
  Amendment: 'aditivo',
  Apostille: 'apostilamento',
  Termination: 'rescisao',
  Other: 'outro',
} as const;

export const MunicipalValueBasis = { Global: 'global', Monthly: 'mensal', Period: 'periodo' } as const;

const termFields = {
  id: z.string().regex(municipalTermId),
  pncpSequence: sequence.optional(),
  kind: z.enum(MunicipalActKind),
  label: number,
  description: z.string().trim().max(4000).optional(),
  number: number.optional(),
  signedAt: date.optional(),
  publishedAt: date.optional(),
  effectiveFrom: date.optional(),
  effectiveUntil: date.optional(),
  changesTerm: z.boolean().optional(),
  increase: amount.optional(),
  reduction: amount.optional(),
  periodValue: amount.optional(),
  updatedTotal: amount.optional(),
  valueBasis: z.enum(MunicipalValueBasis).optional(),
  financialEffect: z.boolean().optional(),
  verified: z.boolean().optional(),
  sources: z.array(provenance).min(1),
};

const contractFields = {
  contractKey: z.string().refine(isContractKey),
  sphere: z.enum(['F', 'E', 'M', 'D']).optional(),
  supplierCnpj: cnpj,
  agencyCnpj: cnpj.optional(),
  contractNumber: number.optional(),
  year: z.number().int().min(1900).max(9999),
  sources: z.array(provenance).min(1),
  complete: z.boolean().optional(),
  checkedAt: z.iso.datetime().optional(),
  refreshAfter: z.iso.datetime().optional(),
  sourceRevision: z.string().max(80).optional(),
};

const fileSchema = storedOfficialFileSchema;
const termSchema = z.object({ ...termFields, files: z.array(fileSchema).default([]) });
const recordSchema = z.object({
  ...contractFields,
  supplierCnpj: cnpj.nullable(),
  supplierIdentity: digest.optional(),
  files: z.array(fileSchema).default([]),
  originFiles: z.array(fileSchema).default([]),
  terms: z.array(termSchema).default([]),
}).refine((record) => record.supplierCnpj !== null || Boolean(record.supplierIdentity), 'Identidade do fornecedor pendente.');
const catalogSchema = z.object({ version: z.literal(1), revision: z.string().min(1), records: z.array(recordSchema) });

const fileInput = z.object({
  title: number, typeName: number.optional(), url: provenance.optional(),
  localFile: z.string().min(1).max(600).optional(), expectedDigest: digest.optional(),
})
  .refine((file) => file.url !== undefined || file.localFile !== undefined, 'Informe o endereço oficial ou o arquivo original.');
export const municipalRecordInput = z.object({
  ...contractFields,
  files: z.array(fileInput).default([]),
  originFiles: z.array(fileInput).default([]),
  terms: z.array(z.object({ ...termFields, files: z.array(fileInput).default([]) })).default([]),
});
export const municipalImportSchema = z.object({
  records: z.array(z.object({
    ...municipalRecordInput.shape,
    municipalSource: z.object({ window: z.string().min(1), row: z.record(z.string(), z.unknown()) }).optional(),
    domSc: domScContractEvidence.optional(),
  }).refine((record) => !record.municipalSource || !record.domSc, 'Informe apenas uma evidência para o contrato.')).min(1).max(500),
});

export type MunicipalFileInput = z.infer<typeof fileInput>;
export type MunicipalArchiveFile = z.infer<typeof fileSchema>;
export type MunicipalArchiveTerm = z.infer<typeof termSchema>;
export type MunicipalArchiveRecord = z.infer<typeof recordSchema>;
export type MunicipalRecordInput = z.infer<typeof municipalRecordInput>;
export type MunicipalCatalog = z.infer<typeof catalogSchema>;
export type MunicipalFileScope = 'contract' | 'origin' | { pncpSequence: number } | { termId: string };

const EMPTY: MunicipalCatalog = { version: 1, revision: 'empty', records: [] };

export async function readMunicipalCatalog(storage: ObjectStorage, signal?: AbortSignal): Promise<MunicipalCatalog> {
  const payload = await storage.getObject(MUNICIPAL_RECORDS_KEY, signal);
  return payload === null ? EMPTY : catalogSchema.parse(JSON.parse(Buffer.from(payload).toString('utf8')));
}

/** The catalog is a single atomic R2 object. Writers hold the contracts collector lock. */
export async function publishMunicipalCatalog(storage: ObjectStorage, records: MunicipalArchiveRecord[]): Promise<MunicipalCatalog> {
  const next = catalogSchema.parse({ version: 1, revision: randomUUID(), records });
  await storage.putObject(MUNICIPAL_RECORDS_KEY, Buffer.from(JSON.stringify(next)), 'application/json', { cacheControl: 'private, no-store' });
  return next;
}

function catalogIndex(catalog: MunicipalCatalog) {
  const contracts = new Map(catalog.records.map((record) => [record.contractKey, record]));
  const suppliers = new Map<string, { count: number; checked: number }>();
  for (const record of catalog.records) {
    if (!record.supplierCnpj || (!record.checkedAt && !record.terms.length)) continue;
    const summary = suppliers.get(record.supplierCnpj) ?? { count: 0, checked: 0 };
    summary.count += record.terms.filter(isFinancialAmendment).length;
    if (record.complete) summary.checked += 1;
    suppliers.set(record.supplierCnpj, summary);
  }
  return { revision: catalog.revision, contracts, suppliers };
}

type CatalogIndex = ReturnType<typeof catalogIndex>;
interface CachedCatalog {
  index?: CatalogIndex;
  nextRead: number;
  pending?: Promise<CatalogIndex | undefined>;
}
const cache = new WeakMap<ObjectStorage, CachedCatalog>();
const REFRESH_MS = 30_000;

export async function municipalCatalogIndex(storage: ObjectStorage | null | undefined, waitForRefresh = false): Promise<CatalogIndex | undefined> {
  if (!storage) return undefined;
  let state = cache.get(storage);
  if (!state) {
    state = { nextRead: 0 };
    cache.set(storage, state);
  }
  if (!state.pending && state.nextRead <= Date.now()) {
    const entry = state;
    entry.nextRead = Date.now() + REFRESH_MS;
    entry.pending = readMunicipalCatalog(storage, AbortSignal.timeout(waitForRefresh ? 5_000 : 1_000)).then(catalogIndex).then((index) => {
      entry.index = index;
      return index;
    }).catch(() => entry.index).finally(() => { delete entry.pending; });
  }
  return waitForRefresh && state.pending ? state.pending : state.index ?? state.pending;
}

export function isFinancialAmendment(term: MunicipalArchiveTerm): boolean {
  return term.kind === MunicipalActKind.Amendment && Boolean(
    term.financialEffect ?? ((term.increase !== undefined && Number(term.increase) !== 0)
      || (term.reduction !== undefined && Number(term.reduction) !== 0)),
  );
}

export function municipalFilesFor(record: MunicipalArchiveRecord | undefined, scope: MunicipalFileScope): MunicipalArchiveFile[] {
  if (!record) return [];
  if (scope === 'contract') return record.files;
  if (scope === 'origin') return record.originFiles;
  return record.terms.find((term) => 'pncpSequence' in scope
    ? term.pncpSequence === scope.pncpSequence : term.id === scope.termId)?.files ?? [];
}

export function municipalRecordMatchesContract(record: MunicipalArchiveRecord, contract: TenderContractRow): boolean {
  const sameSupplier = record.supplierCnpj !== null ? contract.supplierDocument === record.supplierCnpj
    : record.supplierIdentity === payloadHash(contract.supplierDocument) || record.supplierIdentity === payloadHash(null);
  return record.contractKey === contract.pncpControlNumber && contract.governmentSphere === (record.sphere ?? 'M') && sameSupplier
    && contract.contractYear === record.year && (!record.agencyCnpj || record.agencyCnpj === contract.agencyCnpj);
}
