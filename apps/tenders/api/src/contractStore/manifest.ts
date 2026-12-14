import { z } from 'zod/v4';
import type { CollectorLogger } from '../collector/logger';
import type { ObjectStorage } from '../objectStorage';
import { FILES_FOLDER, MANIFEST_KEY, STORE_DATASETS, type StoreDataset } from './layout';
import { contractFilesVersion, validateInitialPage, type ContractInitialPage } from './initialPage';

// Manifesto do armazém de contratos: a lista dos arquivos em uso de cada
// conjunto e os totais. A gravação envia os arquivos novos antes e o manifesto
// por último, numa escrita só: quem lê vê a versão anterior inteira ou a nova
// inteira, nunca metade. Manifesto fora do formato é recusado, e quem lê fica
// com a versão que já tinha.

const fileSchema = z.object({
  /** Chave do arquivo no bucket, dentro da pasta do ambiente. */
  path: z.string().min(1),
  rows: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  /** Pasta do arquivo: o ano do contrato, ou a faixa de vencimento nos vigentes. */
  partition: z.string().min(1),
  /** Início da faixa da parte (pela chave da faixa, layout.ts); a primeira parte de cada ano começa em "". */
  from: z.string(),
});

const manifestSchema = z.object({
  format: z.literal(1),
  /** Execução que publicou e o número da publicação nela: muda a cada publicação. */
  revision: z.string().min(1),
  publishedAt: z.iso.datetime(),
  /** Dia (Brasília) a partir do qual os vigentes foram calculados. */
  today: z.iso.date(),
  totals: z.object({
    contracts: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    withoutExpiry: z.number().int().nonnegative(),
  }),
  initialPage: z.unknown().optional(),
  datasets: z.object({
    vigentes: z.array(fileSchema),
    contratos: z.array(fileSchema),
    fornecedor: z.array(fileSchema),
    // Chave aditiva (plano .plans/licitacoes-vencedores.md): o manifesto de antes dos vencedores continua válido, e o
    // formato não sobe, para o Web Service antigo continuar lendo o manifesto novo (o schema dele ignora a chave).
    vencedores: z.array(fileSchema).default([]),
  }),
});

export type ManifestFile = z.infer<typeof fileSchema>;
export type StoreManifest = Omit<z.infer<typeof manifestSchema>, 'initialPage'> & { initialPage?: ContractInitialPage };

export class InvalidManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidManifestError';
  }
}

export function parseManifest(body: Uint8Array, logger?: Pick<CollectorLogger, 'warn'>): StoreManifest {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body).toString('utf8'));
  } catch {
    throw new InvalidManifestError('Manifesto do armazém de contratos ilegível');
  }
  const parsed = manifestSchema.safeParse(json);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new InvalidManifestError(`Manifesto do armazém de contratos fora do formato: ${problems}`);
  }
  const { initialPage: candidate, ...manifest } = parsed.data;
  if (candidate === undefined) return manifest;
  const initialPage = validateInitialPage(candidate, contractFilesVersion(manifest.datasets.contratos));
  if (typeof initialPage === 'string') {
    logger?.warn('Primeira página de contratos rejeitada no manifesto', { revision: manifest.revision, reason: initialPage });
    return manifest;
  }
  return { ...manifest, initialPage };
}

/** O manifesto em uso; null quando o armazém ainda não tem nenhuma publicação. */
export async function readManifest(storage: ObjectStorage, logger?: Pick<CollectorLogger, 'warn'>): Promise<StoreManifest | null> {
  const body = await storage.getObject(MANIFEST_KEY);
  return body === null ? null : parseManifest(body, logger);
}

export function serializeManifest(manifest: StoreManifest): Uint8Array {
  return Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
}

/**
 * Os arquivos do manifesto dos conjuntos indicados; sem a lista, de todos. Quem protege arquivos da limpeza usa
 * todos os conjuntos, e quem baixa para ler baixa só os que usa.
 */
export function manifestFiles(manifest: StoreManifest | null, datasets: readonly StoreDataset[] = STORE_DATASETS): ManifestFile[] {
  if (!manifest) {
    return [];
  }
  return datasets.flatMap((dataset) => manifest.datasets[dataset]);
}

export function datasetFiles(manifest: StoreManifest | null, dataset: StoreDataset): ManifestFile[] {
  return manifest?.datasets[dataset] ?? [];
}

/** Ordena as partes por partição e faixa. A primeira parte de cada partição começa em "". */
export function normalizeManifestSlices(files: readonly ManifestFile[]): ManifestFile[] {
  const sorted = [...files].sort((a, b) =>
    a.partition !== b.partition ? (a.partition < b.partition ? -1 : 1) : a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
  );
  return sorted.map((file, index) => (index === 0 || sorted[index - 1]?.partition !== file.partition ? { ...file, from: '' } : file));
}

/** Preserva os arquivos de todos os conjuntos nos manifestos informados. */
export async function removeUnusedRemoteFiles(storage: ObjectStorage, keep: ReadonlyArray<StoreManifest | null>): Promise<number> {
  const used = new Set(keep.flatMap((manifest) => manifestFiles(manifest).map((file) => file.path)));
  let deleted = 0;
  for (const key of await storage.listKeys(`${FILES_FOLDER}/`)) {
    if (!used.has(key)) {
      await storage.deleteObject(key);
      deleted += 1;
    }
  }
  return deleted;
}
