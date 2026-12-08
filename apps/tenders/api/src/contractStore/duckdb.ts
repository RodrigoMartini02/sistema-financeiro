import { mkdir } from 'node:fs/promises';
import { sphereForScope, type TenderReadScope } from '../config/coverage';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';

// DuckDB do armazém de contratos: a gravação no Cron Job (writer.ts) e a
// leitura no Web Service (reader.ts). Lê só arquivos locais, com as extensões
// que vêm embutidas (parquet, json, icu): nada é baixado da internet, e o
// httpfs não é usado (os arquivos chegam pelo cliente do R2, objectStorage.ts).

export interface DuckDbOptions {
  /** Arquivo do banco; sem ele, na memória. */
  path?: string;
  memoryLimitMb: number;
  threads: number;
  /** Onde o DuckDB grava o que não cabe na memória. */
  tempDirectory: string;
  /** Teto dos temporários, separado do espaço ocupado pelo banco e pelos Parquets. */
  maxTempDirectoryBytes?: number;
}

export interface OpenedDuckDb {
  instance: DuckDBInstance;
  connection: DuckDBConnection;
}

export async function openDuckDb(options: DuckDbOptions): Promise<OpenedDuckDb> {
  await mkdir(options.tempDirectory, { recursive: true });
  const instance = await DuckDBInstance.create(options.path ?? ':memory:', {
    memory_limit: `${options.memoryLimitMb}MB`,
    threads: String(options.threads),
    temp_directory: toDuckDbPath(options.tempDirectory),
    ...(options.maxTempDirectoryBytes === undefined ? {} : { max_temp_directory_size: `${Math.max(1, Math.floor(options.maxTempDirectoryBytes))}B` }),
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
  });
  const connection = await instance.connect();
  // Os metadados dos arquivos ficam na memória entre as consultas (o rodapé de cada Parquet).
  await connection.run('SET parquet_metadata_cache = true');
  return { instance, connection };
}

/** Caminho no formato que o DuckDB aceita em qualquer sistema (barras normais). */
export function toDuckDbPath(path: string): string {
  return path.replaceAll('\\', '/');
}

/**
 * Texto como literal SQL do DuckDB, com as aspas dobradas. Só para valores
 * internos (caminhos de arquivos, números de controle vindos do PNCP e chaves
 * das faixas): o que vem da pessoa vai sempre como parâmetro ($nome). Com
 * literais, o DuckDB usa os mínimos e máximos dos arquivos para pular os que
 * não têm o valor.
 */
export function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function contractCoverageCondition(coverage?: TenderReadScope): string {
  const sphere = sphereForScope(coverage);
  return sphere ? `upper(trim(esfera)) = ${sqlLiteral(sphere)}` : 'true';
}

/** O conjunto ordenado por fornecedor não tem a coluna esfera. */
export function supplierContractDataset(coverage?: TenderReadScope): 'contratos' | 'fornecedor' {
  return sphereForScope(coverage) ? 'contratos' : 'fornecedor';
}

/** Número de uma linha lida do DuckDB (contagens saem com `::INTEGER`, nunca BigInt); vazio vira 0. */
export const integerOf = (value: unknown): number => Number(value ?? 0);

/** Texto de uma linha lida do DuckDB; nulo continua nulo. */
export const textOrNull = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

/** Lista de caminhos para read_parquet. */
export function parquetList(paths: readonly string[]): string {
  return `[${paths.map((path) => sqlLiteral(toDuckDbPath(path))).join(', ')}]`;
}

/** A typed empty relation supplies columns missing from older published Parquet files. */
export function parquetSource(paths: readonly string[], emptyRelation: string): string {
  if (paths.length === 0) return emptyRelation;
  return `(SELECT * FROM ${emptyRelation} UNION ALL BY NAME SELECT * FROM read_parquet(${parquetList(paths)}, union_by_name = true))`;
}
