import type { DuckDBConnection } from '@duckdb/node-api';
import { parquetSource, sqlLiteral } from './duckdb';
import { PART_KEY } from './layout';
import type { ManifestFile, StoreManifest } from './manifest';

function fileRanges(files: readonly ManifestFile[]) {
  const partitions = new Map<string, ManifestFile[]>();
  for (const file of files) {
    const partition = partitions.get(file.partition);
    if (partition) partition.push(file);
    else partitions.set(file.partition, [file]);
  }
  return [...partitions.values()].flatMap((partition) => {
    partition.sort((left, right) => left.from < right.from ? -1 : left.from > right.from ? 1 : 0);
    return partition.map((file, index) => ({ file, until: partition[index + 1]?.from }));
  });
}

export function supplierFilesFor(manifest: StoreManifest, cnpjs: readonly string[]): ManifestFile[] | undefined {
  // The two datasets cover the same contracts when the supplier projection is complete.
  const remainingByYear = new Map<string, number>();
  for (const file of manifest.datasets.contratos) {
    remainingByYear.set(file.partition, (remainingByYear.get(file.partition) ?? 0) + file.rows);
  }
  for (const file of manifest.datasets.fornecedor) {
    remainingByYear.set(file.partition, (remainingByYear.get(file.partition) ?? 0) - file.rows);
  }
  if ([...remainingByYear.values()].some((remaining) => remaining !== 0)) return undefined;
  return fileRanges(manifest.datasets.fornecedor)
    .filter(({ file, until }) => cnpjs.some((cnpj) => file.from <= `${cnpj}|\uffff` && (until === undefined || until > `${cnpj}|`)))
    .map(({ file }) => file);
}

/** Resolve full Parquet files by the supplier rows' exact year, state and contract key. */
export async function contractFilesForSuppliers(
  connection: DuckDBConnection,
  manifest: StoreManifest,
  cnpjs: readonly string[],
  supplierPaths: readonly string[],
): Promise<ManifestFile[]> {
  if (supplierPaths.length === 0) return [];
  const ranges = fileRanges(manifest.datasets.contratos);
  if (ranges.length === 0) return [];
  const boundaries = ranges.map(({ file, until }, index) =>
    `(${index}, ${sqlLiteral(file.partition)}, ${sqlLiteral(file.from)}, ${until === undefined ? 'NULL' : sqlLiteral(until)})`).join(', ');
  const result = await connection.runAndReadAll(`
    WITH supplier_keys AS (
      SELECT CAST(ano_contrato AS VARCHAR) AS year, ${PART_KEY.contratos} AS contract_key
        FROM ${parquetSource(supplierPaths, 'vazio_fornecedor')}
       WHERE fornecedor_documento IN (${cnpjs.map(sqlLiteral).join(', ')})
    )
    SELECT DISTINCT bounds.file_index
      FROM supplier_keys
      JOIN (VALUES ${boundaries}) AS bounds(file_index, year, first_key, next_key)
        ON supplier_keys.year = bounds.year AND supplier_keys.contract_key >= bounds.first_key
       AND (bounds.next_key IS NULL OR supplier_keys.contract_key < bounds.next_key)`);
  return result.getRows().map(([index]) => ranges[Number(index)]!.file);
}
