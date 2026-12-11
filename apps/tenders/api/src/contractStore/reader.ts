import { join } from 'node:path';
import type { DuckDBConnection, DuckDBInstance } from '@duckdb/node-api';
import type { CollectorLogger } from '../collector/logger';
import type { CollectorResourceBudget } from '../collector/resourceBudget';
import type { ObjectStorage } from '../objectStorage';
import { isCnpjFormat } from '../cnpj';
import { openDuckDb, parquetSource } from './duckdb';
import { CONTRACT_DATASETS, STORE_DATASETS, columnDefinitions, columnList, type StoreDataset } from './layout';
import { downloadManifestFiles, localFileExists, localPath, removeUnusedLocalFiles } from './localCopy';
import { datasetFiles, readManifest, type ManifestFile, type StoreManifest } from './manifest';
import { contractFilesForSuppliers, supplierFilesFor } from './supplierFiles';
import { setTimeout as delay } from 'node:timers/promises';
import type { CatalogSphere } from '../config/coverage';
import { initialPageRowCounts, type ContractListRow } from './initialPage';
import { untimedRead, type MeasureRead } from '../utils/serverTiming';

// Leitura do armazém de contratos no Web Service (plano
// .plans/licitacoes-contratos-no-r2.md, Parte R1): uma cópia local dos
// arquivos em uso, consultada pelo DuckDB nas visões `vigentes`, `contratos` e
// `fornecedor`. Ao subir, baixa a versão atual sem atrasar o resto do
// servidor; depois confere o manifesto a cada 10 minutos e, com versão nova,
// baixa só os arquivos novos e troca as visões numa transação, sem parar as
// buscas em andamento. Os arquivos da versão anterior ficam até a troca
// seguinte (uma busca ainda pode estar lendo deles).
// As buscas passam por uma fila (poucas ao mesmo tempo, porque o servidor tem
// meia CPU) e têm limite de tempo. Sem cópia pronta, ContractStoreUnavailableError.
// Só os conjuntos pedidos em `datasets` são baixados e abertos (por padrão, os
// de contratos): os vencedores (plano .plans/licitacoes-vencedores.md) ficam de
// fora do Web Service, e o conjunto que não foi pedido tem uma visão vazia,
// porque visão sobre arquivo que não foi baixado falha na criação.

const DEFAULT_POLL_INTERVAL_MS = 10 * 60_000;
const DEFAULT_RETRY_INTERVAL_MS = 30_000;
const DEFAULT_MEMORY_LIMIT_MB = 128;
const DEFAULT_THREADS = 1;
const DEFAULT_MAX_CONCURRENT_QUERIES = 2;
const DEFAULT_QUERY_TIMEOUT_MS = 20_000;
const INITIAL_PAGE_WAIT_MS = 2_000;

export interface ContractStoreReaderOptions {
  storage: ObjectStorage;
  /** Pasta da cópia local (no Render, o disco temporário). */
  directory: string;
  logger: CollectorLogger;
  resourceBudget?: CollectorResourceBudget;
  pollIntervalMs?: number;
  /** Intervalo das novas tentativas enquanto não há cópia pronta. */
  retryIntervalMs?: number;
  memoryLimitMb?: number;
  threads?: number;
  maxConcurrentQueries?: number;
  queryTimeoutMs?: number;
  /** Conjuntos baixados e abertos; sem ele, os de contratos (CONTRACT_DATASETS). */
  datasets?: readonly StoreDataset[];
}

/** Ainda não há cópia pronta (o servidor acabou de subir, ou o R2 não respondeu). */
export class ContractStoreUnavailableError extends Error {
  constructor() {
    super('Os contratos estão sendo atualizados. Tente de novo em instantes.');
    this.name = 'ContractStoreUnavailableError';
  }
}

/** A busca passou do limite de tempo e foi interrompida. */
export class ContractStoreTimeoutError extends Error {
  constructor() {
    super('A consulta de contratos demorou mais que o esperado. Tente de novo em instantes.');
    this.name = 'ContractStoreTimeoutError';
  }
}

/** O armazém não pôde responder agora (sem cópia pronta, ou a consulta passou do limite): quem chama pode seguir sem a resposta. */
export function isContractStoreBusy(error: unknown): boolean {
  return error instanceof ContractStoreUnavailableError || error instanceof ContractStoreTimeoutError;
}

export interface ContractStoreStatus {
  ready: boolean;
  /** null: pronto, mas o armazém ainda não tem nenhuma publicação. */
  revision: string | null;
  publishedAt: string | null;
  /** Dia (AAAA-MM-DD, Brasília) em que a publicação contou os vigentes. */
  today: string | null;
  totals: StoreManifest['totals'] | null;
  /** Só quando a versão em uso tem arquivos de vencedores: as linhas do manifesto (a contagem não abre o DuckDB). */
  winners?: { rows: number };
}

/** O que as buscas e os avisos usam do armazém: consultar, e saber se já há cópia pronta. */
export type ContractStoreAccess = Pick<ContractStoreReader, 'query' | 'status'> &
  Partial<Pick<ContractStoreReader, 'readInitialPage' | 'querySupplier'>>;

type ListOperation = 'page' | 'total' | 'full' | 'expiry';

/** Mantém as consultas compatíveis com leitores que só oferecem as visões completas. */
export function querySupplierContracts<T>(
  store: ContractStoreAccess,
  cnpjs: readonly string[],
  run: (connection: DuckDBConnection, source?: string) => Promise<T>,
  measure?: MeasureRead,
  operation?: ListOperation,
): Promise<T> {
  return cnpjs.length && store.querySupplier
    ? store.querySupplier(cnpjs, run, measure, operation)
    : store.query((connection) => run(connection), measure, operation);
}

interface Waiter {
  resolve: (connection: DuckDBConnection) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class ContractStoreReader {
  private ready = false;
  private manifest: StoreManifest | null = null;
  private incomingManifest: StoreManifest | null = null;
  private readingManifest: Promise<StoreManifest | null> | null = null;
  private previousManifest: StoreManifest | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private refreshing: Promise<boolean> | null = null;
  private activeQueries = 0;
  private refreshFailed = false;
  private readonly idle: DuckDBConnection[];
  private readonly waiters: Waiter[] = [];
  private readonly downloading = new Map<string, Promise<void>>();

  private constructor(
    private readonly options: ContractStoreReaderOptions,
    private readonly instance: DuckDBInstance,
    private readonly admin: DuckDBConnection,
    connections: DuckDBConnection[],
  ) {
    this.idle = connections;
  }

  static async create(options: ContractStoreReaderOptions): Promise<ContractStoreReader> {
    const { instance, connection } = await openDuckDb({
      memoryLimitMb: options.memoryLimitMb ?? DEFAULT_MEMORY_LIMIT_MB,
      threads: options.threads ?? DEFAULT_THREADS,
      tempDirectory: join(options.directory, 'tmp'),
    });
    for (const dataset of STORE_DATASETS) {
      await connection.run(`CREATE TABLE vazio_${dataset} (${columnDefinitions(dataset)})`);
    }
    const connections: DuckDBConnection[] = [];
    for (let index = 0; index < (options.maxConcurrentQueries ?? DEFAULT_MAX_CONCURRENT_QUERIES); index += 1) {
      connections.push(await instance.connect());
    }
    return new ContractStoreReader(options, instance, connection, connections);
  }

  /** Conjuntos baixados e abertos por este leitor. */
  private get datasets(): readonly StoreDataset[] {
    return this.options.datasets ?? CONTRACT_DATASETS;
  }

  /** Começa a cópia em segundo plano: a primeira agora, depois a cada intervalo. */
  start(): void {
    void this.refreshAndSchedule();
  }

  status(): ContractStoreStatus {
    const winnerFiles = datasetFiles(this.manifest, 'vencedores');
    return {
      ready: this.ready,
      revision: this.manifest?.revision ?? null,
      publishedAt: this.manifest?.publishedAt ?? null,
      today: this.manifest?.today ?? null,
      totals: this.manifest?.totals ?? null,
      ...(winnerFiles.length > 0 ? { winners: { rows: winnerFiles.reduce((total, file) => total + file.rows, 0) } } : {}),
    };
  }

  /**
   * Confere o manifesto e, com versão nova, baixa os arquivos que faltam e
   * troca as visões. Devolve true quando trocou. Erro do R2 ou manifesto
   * inválido: a versão em uso continua.
   */
  async refresh(): Promise<boolean> {
    if (!this.refreshing) {
      this.refreshing = this.doRefresh().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  async readInitialPage(sphere: CatalogSphere | undefined): Promise<readonly ContractListRow[] | undefined> {
    if (sphere && !this.ready && !this.incomingManifest && this.readingManifest) {
      await Promise.race([this.readingManifest.catch(() => null), delay(INITIAL_PAGE_WAIT_MS, undefined, { ref: false })]);
    }
    // Once a complete revision is in use, expose its first page until the views switch.
    const manifest = this.ready ? this.manifest : this.incomingManifest;
    const rows = sphere ? manifest?.initialPage?.spheres[sphere] : undefined;
    this.options.logger.info('Caminho da busca paginada de contratos', {
      revision: manifest?.revision ?? null,
      sphere: sphere ?? null,
      initialPageRows: initialPageRowCounts(manifest?.initialPage),
      path: rows ? 'initial_page' : this.ready ? 'duckdb' : 'unavailable',
      reason: rows ? undefined : sphere ? 'initial_page_unavailable' : 'incompatible_query',
    });
    return rows;
  }

  /** Roda uma consulta numa das conexões da fila, com o limite de tempo. */
  async query<T>(
    run: (connection: DuckDBConnection) => Promise<T>, measure: MeasureRead = untimedRead, operation?: ListOperation,
  ): Promise<T> {
    if (!this.ready) {
      throw new ContractStoreUnavailableError();
    }
    return this.runQuery(run, measure, operation);
  }

  /** Lê apenas os arquivos que podem conter os contratos dos fornecedores consultados. */
  async querySupplier<T>(
    cnpjs: readonly string[],
    run: (connection: DuckDBConnection, source?: string) => Promise<T>,
    measure: MeasureRead = untimedRead,
    operation?: ListOperation,
  ): Promise<T> {
    if (!cnpjs.length || !cnpjs.every(isCnpjFormat) || !this.datasets.includes('fornecedor') ||
      !this.datasets.includes('contratos') || this.options.resourceBudget) {
      return this.query((connection) => run(connection), measure, operation);
    }
    if (!this.ready && !this.incomingManifest && this.readingManifest) {
      await Promise.race([this.readingManifest.catch(() => null), delay(INITIAL_PAGE_WAIT_MS, undefined, { ref: false })]);
    }
    if (!this.ready && !this.incomingManifest) throw new ContractStoreUnavailableError();

    return this.runQuery(async (connection, signal) => {
      // Captura a revisão com a conexão já reservada. A limpeza aguarda leitores ativos.
      const manifest = this.manifest ?? this.incomingManifest;
      const suppliers = manifest && supplierFilesFor(manifest, cnpjs);
      if (!manifest || !suppliers) {
        if (!this.ready) throw new ContractStoreUnavailableError();
        return run(connection);
      }
      const supplierPaths = await measure('supplier_files', () => this.ensureLocalFiles(suppliers, signal));
      const contracts = await measure('supplier_scope', () => contractFilesForSuppliers(connection, manifest, cnpjs, supplierPaths));
      const contractPaths = await measure('contract_files', () => this.ensureLocalFiles(contracts, signal));
      return run(connection, parquetSource(contractPaths, 'vazio_contratos'));
    }, measure, operation);
  }

  private async ensureLocalFiles(files: readonly ManifestFile[], signal: AbortSignal): Promise<string[]> {
    const paths: string[] = [];
    signal.throwIfAborted();
    let onTimeout = () => {};
    const timedOut = new Promise<never>((_resolve, reject) => {
      onTimeout = () => reject(signal.reason);
      signal.addEventListener('abort', onTimeout, { once: true });
    });
    try {
      for (const file of files) {
        signal.throwIfAborted();
        const path = localPath(this.options.directory, file.path);
        try {
          // A cópia pode ser compartilhada com a atualização em segundo plano.
          await Promise.race([this.downloadFile(file, path), timedOut]);
        } catch (error) {
          signal.throwIfAborted();
          this.options.logger.warn('Arquivo do acervo por fornecedor indisponível', { error });
          throw new ContractStoreUnavailableError();
        }
        paths.push(path);
      }
      signal.throwIfAborted();
      return paths;
    } finally {
      signal.removeEventListener('abort', onTimeout);
    }
  }

  private downloadFile = (file: ManifestFile, path: string): Promise<void> => {
    const running = this.downloading.get(path);
    if (running) return running;
    const download = (async () => {
      if (!(await localFileExists(path))) await this.options.storage.downloadToFile(file.path, path);
    })().finally(() => this.downloading.delete(path));
    this.downloading.set(path, download);
    return download;
  };

  private async runQuery<T>(
    run: (connection: DuckDBConnection, signal: AbortSignal) => Promise<T>,
    measure: MeasureRead,
    operation?: ListOperation,
  ): Promise<T> {
    const timeoutMs = this.options.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
    const startedAt = Date.now();
    const connection = await measure('duckdb_queue', () => this.acquire(timeoutMs));
    const acquiredAt = Date.now();
    this.activeQueries += 1;
    const deadline = new AbortController();
    const timer = setTimeout(() => {
      deadline.abort(new ContractStoreTimeoutError());
      connection.interrupt();
    }, Math.max(1, timeoutMs - (Date.now() - startedAt)));
    try {
      const result = await measure('duckdb', () => run(connection, deadline.signal));
      deadline.signal.throwIfAborted();
      return result;
    } catch (error) {
      if (deadline.signal.aborted) {
        throw deadline.signal.reason;
      }
      throw error;
    } finally {
      const finishedAt = Date.now();
      if (finishedAt - startedAt >= 1_000) {
        this.options.logger.info('Consulta ao acervo de contratos', {
          operation,
          queueMs: acquiredAt - startedAt,
          queryMs: finishedAt - acquiredAt,
          timedOut: deadline.signal.aborted,
          rssMb: Math.round(process.memoryUsage.rss() / 1024 / 1024),
        });
      }
      clearTimeout(timer);
      this.activeQueries -= 1;
      this.release(connection);
    }
  }

  async close(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearTimeout(this.timer);
    }
    await this.refreshing?.catch(() => false);
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new ContractStoreUnavailableError());
    }
    for (const connection of this.idle) {
      connection.closeSync();
    }
    this.admin.closeSync();
    this.instance.closeSync();
  }

  private async refreshAndSchedule(): Promise<void> {
    await this.refresh();
    if (this.stopped) {
      return;
    }
    const delay = this.ready && !this.refreshFailed
      ? (this.options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS)
      : (this.options.retryIntervalMs ?? DEFAULT_RETRY_INTERVAL_MS);
    this.timer = setTimeout(() => void this.refreshAndSchedule(), delay);
    // O servidor pode encerrar sem esperar a próxima conferência.
    this.timer.unref();
  }

  private async doRefresh(): Promise<boolean> {
    const startedAt = Date.now();
    try {
      let next = await this.readNextManifest();
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (this.ready && next?.revision === this.manifest?.revision) {
          this.refreshFailed = false;
          await this.removeOldFiles();
          return false;
        }
        let downloaded: number;
        try {
          downloaded = await downloadManifestFiles(this.options.storage, next, this.options.directory, this.datasets,
            this.options.resourceBudget, this.downloadFile);
          if (this.options.resourceBudget) {
            const available = await this.options.resourceBudget.availableTempBytes();
            await this.admin.run(`SET max_temp_directory_size = '${Math.max(1, available)}B'`);
          }
        } catch (error) {
          // Duas publicações podem tornar os arquivos deste manifesto obsoletos
          // durante o download. Tenta a versão atual uma vez, mantendo a cópia válida.
          if (attempt === 0) {
            const latest = await this.readNextManifest();
            if (latest?.revision !== next?.revision) {
              next = latest;
              continue;
            }
          }
          throw error;
        }
        await this.swapViews(next);
        this.previousManifest = this.ready ? this.manifest : null;
        this.manifest = next;
        this.ready = true;
        this.refreshFailed = false;
        this.options.logger.info('Cópia dos contratos atualizada', {
          revision: next?.revision ?? null,
          initialPageRows: initialPageRowCounts(next?.initialPage),
          downloaded,
          durationMs: Date.now() - startedAt,
        });
        await this.removeOldFiles();
        return true;
      }
      return false;
    } catch (error) {
      this.refreshFailed = true;
      this.options.logger.warn('Cópia dos contratos não atualizada agora', { error, ready: this.ready });
      return false;
    }
  }

  private async readNextManifest(): Promise<StoreManifest | null> {
    const reading = readManifest(this.options.storage, this.options.logger);
    this.readingManifest = reading;
    try {
      const manifest = await reading;
      this.incomingManifest = manifest;
      return manifest;
    } finally {
      this.readingManifest = null;
    }
  }

  private async swapViews(manifest: StoreManifest | null): Promise<void> {
    await this.admin.run('BEGIN TRANSACTION');
    try {
      for (const dataset of STORE_DATASETS) {
        const files = this.datasets.includes(dataset)
          ? datasetFiles(manifest, dataset).map((file) => localPath(this.options.directory, file.path))
          : [];
        const source = parquetSource(files, `vazio_${dataset}`);
        await this.admin.run(`CREATE OR REPLACE VIEW ${dataset} AS SELECT ${columnList(dataset)} FROM ${source}`);
      }
      await this.admin.run('COMMIT');
    } catch (error) {
      await this.admin.run('ROLLBACK');
      throw error;
    }
  }

  /** Fica a versão em uso e a anterior; no Windows, arquivo ainda aberto fica para a próxima troca. */
  private async removeOldFiles(): Promise<void> {
    // Uma consulta pode atravessar mais de duas trocas. Só limpar sem leitores
    // ativos; as novas consultas usam a versão corrente, que continua protegida.
    if (this.activeQueries > 0 || this.downloading.size > 0) {
      return;
    }
    try {
      await removeUnusedLocalFiles(this.options.directory, [this.manifest, this.previousManifest]);
    } catch (error) {
      this.options.logger.warn('Cópia dos contratos: arquivos antigos não apagados agora', { error });
    }
  }

  private acquire(timeoutMs: number): Promise<DuckDBConnection> {
    const connection = this.idle.pop();
    if (connection) {
      return Promise.resolve(connection);
    }
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          this.options.logger.info('Tempo limite na fila do acervo de contratos', { timeoutMs });
          reject(new ContractStoreTimeoutError());
        }, timeoutMs),
      };
      this.waiters.push(waiter);
    });
  }

  private release(connection: DuckDBConnection): void {
    const waiter = this.waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(connection);
      return;
    }
    this.idle.push(connection);
  }
}
