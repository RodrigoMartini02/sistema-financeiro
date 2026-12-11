import { access, readdir, rm } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { CollectorResourceBudget } from '../collector/resourceBudget';
import type { ObjectStorage } from '../objectStorage';
import { FILES_FOLDER, STORE_DATASETS, type StoreDataset } from './layout';
import { manifestFiles, type ManifestFile, type StoreManifest } from './manifest';

// Cópia local do armazém de contratos: os arquivos do manifesto numa pasta do
// disco, com o mesmo caminho que têm no bucket. O Cron Job (cópia de trabalho)
// e o Web Service (cópia de leitura) usam a mesma regra. Arquivo que já está na
// pasta não é baixado de novo: o nome tem a versão, e o conteúdo nunca muda.

/** Caminho local de um arquivo do bucket. */
export function localPath(directory: string, key: string): string {
  const root = resolve(directory);
  const target = resolve(root, ...key.split('/'));
  const inside = relative(root, target);
  if (
    !key || key.includes('\\') || key.split('/').includes('..') || isAbsolute(key) || /^[A-Za-z]:/.test(key) ||
    !inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)
  ) {
    throw new Error('Caminho do armazém fora do diretório de trabalho');
  }
  return target;
}

export async function localFileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Baixa os arquivos do manifesto que ainda não estão na pasta; devolve quantos baixou. Só os dos conjuntos
 * indicados (sem a lista, todos): o Web Service e o escritor de contratos não baixam os vencedores.
 */
export async function downloadManifestFiles(
  storage: ObjectStorage,
  manifest: StoreManifest | null,
  directory: string,
  datasets: readonly StoreDataset[] = STORE_DATASETS,
  resourceBudget?: CollectorResourceBudget,
  download: (file: ManifestFile, path: string) => Promise<void> = (file, path) => storage.downloadToFile(file.path, path),
): Promise<number> {
  const missing = [];
  for (const file of manifestFiles(manifest, datasets)) {
    if (!(await localFileExists(localPath(directory, file.path)))) {
      missing.push(file);
    }
  }
  // Recusa antes do primeiro download quando a cópia completa não cabe com
  // a reserva de publicação. O rename do download não duplica o arquivo.
  if (resourceBudget) {
    await resourceBudget.check('download-manifest-preflight', missing.reduce((bytes, file) => bytes + file.bytes, 0), resourceBudget.publicationReserveBytes);
  }
  let downloaded = 0;
  for (const file of missing) {
    const path = localPath(directory, file.path);
    if (resourceBudget) {
      await resourceBudget.check('download-manifest-file', file.bytes, resourceBudget.publicationReserveBytes);
      await resourceBudget.measure('download-manifest-file', () => download(file, path));
    } else {
      await download(file, path);
    }
    downloaded += 1;
  }
  return downloaded;
}

async function listLocalFiles(directory: string): Promise<string[]> {
  const root = localPath(directory, FILES_FOLDER);
  if (!(await localFileExists(root))) {
    return [];
  }
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
}

/** Apaga da pasta os arquivos que nenhum dos manifestos usa; devolve quantos apagou. */
export async function removeUnusedLocalFiles(directory: string, keep: ReadonlyArray<StoreManifest | null>): Promise<number> {
  const used = new Set(keep.flatMap((manifest) => manifestFiles(manifest).map((file) => localPath(directory, file.path))));
  let removed = 0;
  for (const path of await listLocalFiles(directory)) {
    if (!used.has(path)) {
      await rm(path, { force: true });
      removed += 1;
    }
  }
  return removed;
}
