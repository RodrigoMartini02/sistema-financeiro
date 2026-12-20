import { z } from 'zod/v4';

// Cliente do PNCP (público, sem autenticação): consultas paginadas da API de
// Consultas (contratações e contratos), usadas pelo coletor; listas de itens e
// arquivos de uma compra da API principal, abertas na tela de detalhe; e os
// termos de um contrato, consultados pelo coletor de contratos. Recebe fetch,
// sleep, random e now por parâmetro, para os testes simularem HTTP e espera
// sem rede nem relógio real.

export const PNCP_ENDPOINTS = ['proposta', 'publicacao', 'atualizacao'] as const;
export type PncpEndpoint = (typeof PNCP_ENDPOINTS)[number];

/** Consultas de contratos da API de Consultas: por data de publicação e por data de atualização global. */
export const PNCP_CONTRACT_ENDPOINTS = ['contratos', 'contratos-atualizacao'] as const;
export type PncpContractEndpoint = (typeof PNCP_CONTRACT_ENDPOINTS)[number];

/** Qualquer consulta paginada da API de Consultas. */
export type PncpQueryEndpoint = PncpEndpoint | PncpContractEndpoint;

const QUERY_PATHS: Record<PncpQueryEndpoint, string> = {
  proposta: 'contratacoes/proposta',
  publicacao: 'contratacoes/publicacao',
  atualizacao: 'contratacoes/atualizacao',
  contratos: 'contratos',
  'contratos-atualizacao': 'contratos/atualizacao',
};

/** Listas da API principal do PNCP (`/v1/orgaos/{cnpj}/compras/{ano}/{sequencial}/...`). */
export const PNCP_DETAIL_LISTS = ['itens', 'arquivos'] as const;
export type PncpDetailList = (typeof PNCP_DETAIL_LISTS)[number];

/** Termos de um contrato na API principal (`/v1/orgaos/{cnpj}/contratos/{ano}/{sequencial}/termos`). */
export const PNCP_CONTRACT_TERMS = 'termos';

/** O que foi pedido ao PNCP, para os erros e o log de repetições. */
export type PncpRequestTarget = PncpQueryEndpoint | PncpDetailList | typeof PNCP_CONTRACT_TERMS;

export type PncpQueryParams = Record<string, string | number>;

export interface PncpPage {
  records: unknown[];
  pageNumber: number;
  totalRecords: number;
  totalPages: number;
  remainingPages: number;
}

/** Compra no PNCP: CNPJ do órgão, ano e sequencial (os mesmos do número de controle). */
export interface PncpPurchaseKey {
  agencyCnpj: string;
  year: number;
  sequence: number;
}

/** Contrato no PNCP: CNPJ do órgão, ano e sequencial do contrato. */
export type PncpContractKey = PncpPurchaseKey;

export interface PncpRetryInfo {
  endpoint: PncpRequestTarget;
  page: number;
  attempt: number;
  delayMs: number;
  reason: string;
}

export interface PncpClientOptions {
  baseUrl: string;
  pageSize: number;
  requestIntervalMs: number;
  timeoutMs: number;
  maxAttempts: number;
  /** Primeira espera depois de um 429 sem Retry-After; dobra a cada tentativa. Padrão: 30 s. */
  rateLimitBackoffMs?: number;
  /** Teto de qualquer espera do Retry-After ou do 429. Padrão: 2 min. */
  maxRetryDelayMs?: number;
  fetch?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  onRetry?: (info: PncpRetryInfo) => void;
}

export class PncpRequestError extends Error {
  constructor(
    message: string,
    readonly details: { endpoint: PncpRequestTarget; page: number; attempts: number; status?: number; pagination?: true; timeout?: true; deadline?: true },
  ) {
    super(message);
    this.name = 'PncpRequestError';
  }
}

export const PNCP_UNAVAILABLE = 'unavailable';
export type PncpQueryIssue = typeof PNCP_UNAVAILABLE | 'pagination' | 'request' | 'time' | 'timeout';

export function pncpQueryIssue(error: PncpRequestError): PncpQueryIssue {
  if (error.details.status === 503 || error.details.status === HTTP_TOO_MANY_REQUESTS) return PNCP_UNAVAILABLE;
  if (error.details.deadline) return 'time';
  if (error.details.timeout) return 'timeout';
  return error.details.pagination ? 'pagination' : 'request';
}

const pageEnvelopeSchema = z.object({
  data: z.array(z.unknown()),
  totalRegistros: z.number().int().nonnegative(),
  totalPaginas: z.number().int().nonnegative(),
  numeroPagina: z.number().int().nonnegative(),
  paginasRestantes: z.number().int().nonnegative(),
});

const detailListSchema = z.array(z.unknown());

// Os termos de um contrato costumam caber numa página; o limite só evita laço sem fim.
const MAX_TERM_PAGES = 10;

const BASE_BACKOFF_MS = 1_000;
const BACKOFF_JITTER_RATIO = 0.25;
// Medido na Fase 1: depois de um 429, o PNCP continuou recusando por mais de
// 18 s, sem Retry-After. Esperas curtas (1, 2, 4, 8 s) gastavam as tentativas.
const DEFAULT_RATE_LIMIT_BACKOFF_MS = 30_000;
// Teto do backoff automático e da espera em chamadas avulsas sem orçamento de coleta.
const DEFAULT_MAX_RETRY_DELAY_MS = 120_000;
const ERROR_BODY_PREVIEW_LENGTH = 200;
const HTTP_TOO_MANY_REQUESTS = 429;

const defaultSleep = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** Resposta que vale repetir: limite de taxa e erros do servidor. Os outros 4xx não mudam com nova tentativa. */
function isRetryableStatus(status: number): boolean {
  return status === HTTP_TOO_MANY_REQUESTS || status >= 500;
}

class RetryableFailure extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
    readonly timeout = false,
  ) {
    super(message);
  }
}

export class PncpClient {
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly rateLimitBackoffMs: number;
  private readonly maxRetryDelayMs: number;
  private requests = 0;
  private parallelPacing = Promise.resolve();
  private nextParallelRequestAt = 0;
  private parallelCooldownUntil = 0;

  constructor(private readonly options: PncpClientOptions) {
    this.fetchImpl = options.fetch ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.rateLimitBackoffMs = options.rateLimitBackoffMs ?? DEFAULT_RATE_LIMIT_BACKOFF_MS;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
  }

  /** Requisições HTTP feitas até agora (inclui as repetidas), para o registro da execução. */
  get requestCount(): number {
    return this.requests;
  }

  /** Percorre as páginas de uma consulta até `paginasRestantes = 0` (ou até `maxPages`). */
  async *pages(endpoint: PncpQueryEndpoint, params: PncpQueryParams, options: {
    maxPages?: number;
    verifyComplete?: boolean;
    remainingTime?: () => number;
    concurrency?: number;
  } = {}): AsyncGenerator<PncpPage> {
    let recordsRead = 0;
    let expectedRecords: number | undefined;
    let expectedPages: number | undefined;
    const identifiers = new Set<string>();
    const prefetch = options.verifyComplete && options.concurrency === 2;
    const pending = new Map<number, Promise<PncpPage>>();
    let stopped = false;
    const budget = () => stopped ? 0 : options.remainingTime?.() ?? Infinity;
    try {
      for (let pageNumber = 1; ; pageNumber += 1) {
        const page = await (pending.get(pageNumber) ?? this.fetchPage(endpoint, params, pageNumber, options.remainingTime, prefetch));
        pending.delete(pageNumber);
        recordsRead += page.records.length;
        if (options.verifyComplete) {
          expectedRecords ??= page.totalRecords;
          expectedPages ??= page.totalPages;
          const inconsistent = page.totalRecords !== expectedRecords || page.totalPages !== expectedPages ||
            page.remainingPages !== Math.max(0, page.totalPages - pageNumber) ||
            (page.remainingPages > 0 && page.records.length === 0) ||
            recordsRead > expectedRecords || (page.remainingPages === 0 && recordsRead !== expectedRecords);
          if (inconsistent) {
            throw new PncpRequestError('Paginação incompleta ou total alterado no PNCP', { endpoint, page: pageNumber, attempts: 1, pagination: true });
          }
          for (const item of page.records) {
            if (typeof item !== 'object' || item === null || !('numeroControlePNCP' in item) || typeof item.numeroControlePNCP !== 'string') {
              continue;
            }
            if (identifiers.has(item.numeroControlePNCP)) {
              throw new PncpRequestError('Registro repetido na paginação do PNCP', { endpoint, page: pageNumber, attempts: 1, pagination: true });
            }
            identifiers.add(item.numeroControlePNCP);
          }
        }
        const reachedPageLimit = options.maxPages !== undefined && pageNumber >= options.maxPages;
        const last = page.remainingPages <= 0 || page.records.length === 0 || reachedPageLimit;
        if (prefetch && !last) {
          const lastPrefetch = Math.min(pageNumber + 2, page.totalPages, options.maxPages ?? Infinity);
          for (let candidate = pageNumber + 1; candidate <= lastPrefetch; candidate += 1) {
            if (pending.has(candidate)) continue;
            const request = this.fetchPage(endpoint, params, candidate, budget, true);
            void request.catch(() => undefined);
            pending.set(candidate, request);
          }
        }
        yield page;
        if (last) return;
      }
    } finally {
      stopped = true;
      await Promise.allSettled(pending.values());
    }
  }

  async fetchPage(endpoint: PncpQueryEndpoint, params: PncpQueryParams, pageNumber: number, remainingTime?: () => number, paced = false): Promise<PncpPage> {
    const url = this.buildUrl(endpoint, params, pageNumber);
    return this.withRetries(endpoint, pageNumber, (attempt, timeoutMs) => this.requestPage(url, endpoint, pageNumber, attempt, timeoutMs), remainingTime, paced);
  }

  /**
   * Uma página de itens ou arquivos de uma compra, na API principal do PNCP
   * (`baseUrl` = pncpMainApiBaseUrl(), em src/pncpEndpoints.ts). Compra que o PNCP não conhece
   * (HTTP 404) volta `null`, sem repetir.
   */
  async fetchDetailList(list: PncpDetailList, purchase: PncpPurchaseKey, pageNumber: number): Promise<unknown[] | null> {
    const query = new URLSearchParams({ pagina: String(pageNumber), tamanhoPagina: String(this.options.pageSize) });
    const purchasePath = `${encodeURIComponent(purchase.agencyCnpj)}/compras/${purchase.year}/${purchase.sequence}`;
    const url = `${this.options.baseUrl}/v1/orgaos/${purchasePath}/${list}?${query.toString()}`;
    return this.withRetries(list, pageNumber, (attempt) => this.requestList(url, list, pageNumber, attempt));
  }

  /**
   * Todos os termos de um contrato (aditivos, apostilamentos e rescisões), na
   * API principal do PNCP. HTTP 204 é contrato sem termos (lista vazia);
   * contrato que o PNCP não conhece (404) volta `null`, sem repetir. Página
   * cheia segue para a próxima.
   */
  async fetchContractTerms(contract: PncpContractKey, remainingTime?: () => number): Promise<unknown[] | null> {
    const contractPath = `${encodeURIComponent(contract.agencyCnpj)}/contratos/${contract.year}/${contract.sequence}`;
    const terms: unknown[] = [];
    for (let pageNumber = 1; pageNumber <= MAX_TERM_PAGES; pageNumber += 1) {
      const query = new URLSearchParams({ pagina: String(pageNumber), tamanhoPagina: String(this.options.pageSize) });
      const url = `${this.options.baseUrl}/v1/orgaos/${contractPath}/${PNCP_CONTRACT_TERMS}?${query.toString()}`;
      const page = await this.withRetries(PNCP_CONTRACT_TERMS, pageNumber, (attempt, timeoutMs) =>
        this.requestList(url, PNCP_CONTRACT_TERMS, pageNumber, attempt, timeoutMs), remainingTime,
      );
      if (page === null) {
        return pageNumber === 1 ? null : terms;
      }
      terms.push(...page);
      if (page.length < this.options.pageSize) {
        return terms;
      }
    }
    return terms;
  }

  /** Pausa entre requisições, repetição das falhas passageiras e erro tipado ao desistir. */
  private async withRetries<T>(
    target: PncpRequestTarget,
    pageNumber: number,
    run: (attempt: number, timeoutMs: number) => Promise<T>,
    remainingTime?: () => number,
    paced = false,
  ): Promise<T> {
    const availableTime = (attempts: number, waitMs = 0, status?: number): number => {
      const remaining = remainingTime?.() ?? Number.POSITIVE_INFINITY;
      if (remaining < waitMs + 1) {
        throw new PncpRequestError('Tempo da consulta ao PNCP esgotado', {
          endpoint: target, page: pageNumber, attempts, deadline: true,
          ...(status === HTTP_TOO_MANY_REQUESTS || (status === 503 && attempts > 1) ? { status } : {}),
        });
      }
      return Math.min(this.options.timeoutMs, Math.floor(remaining));
    };
    for (let attempt = 1; ; attempt += 1) {
      if (paced) {
        const slot = this.parallelPacing.then(async () => {
          let wake = Math.max(this.now(), this.nextParallelRequestAt, this.parallelCooldownUntil);
          let delay = wake - this.now();
          availableTime(attempt - 1, delay);
          if (delay > 0) await this.sleep(delay);
          while (this.parallelCooldownUntil > wake) {
            delay = this.parallelCooldownUntil - wake;
            availableTime(attempt - 1, delay, HTTP_TOO_MANY_REQUESTS);
            wake = this.parallelCooldownUntil;
            await this.sleep(delay);
          }
          this.nextParallelRequestAt = Math.max(wake, this.now()) + this.options.requestIntervalMs;
        });
        this.parallelPacing = slot.catch(() => undefined);
        await slot;
      } else if (attempt === 1 && this.requests > 0 && this.options.requestIntervalMs > 0) {
        availableTime(0, this.options.requestIntervalMs);
        await this.sleep(this.options.requestIntervalMs);
      }

      try {
        return await run(attempt, availableTime(attempt - 1));
      } catch (error) {
        if (!(error instanceof RetryableFailure)) {
          throw error;
        }
        const delayMs = remainingTime && error.retryAfterMs !== undefined ? error.retryAfterMs : this.retryDelay(error, attempt);
        if (paced && error.status === HTTP_TOO_MANY_REQUESTS) {
          this.parallelCooldownUntil = Math.max(this.parallelCooldownUntil, this.now() + delayMs);
        }
        availableTime(attempt, 0, error.status);
        if (attempt >= this.options.maxAttempts) {
          // As mensagens vão para os detalhes da execução, que Configurações › Coleta mostra: sem o nome da fonte.
          throw new PncpRequestError(`A consulta falhou após ${attempt} tentativa(s): ${error.message}`, {
            endpoint: target,
            page: pageNumber,
            attempts: attempt,
            ...(error.status !== undefined ? { status: error.status } : {}),
            ...(error.timeout ? { timeout: true } : {}),
          });
        }
        availableTime(attempt, delayMs, error.status);
        this.options.onRetry?.({ endpoint: target, page: pageNumber, attempt, delayMs, reason: error.message });
        await this.sleep(delayMs);
      }
    }
  }

  private async requestPage(url: string, endpoint: PncpQueryEndpoint, pageNumber: number, attempt: number, timeoutMs: number): Promise<PncpPage> {
    const response = await this.send(url, timeoutMs);

    if (response.status === 204) {
      return { records: [], pageNumber, totalRecords: 0, totalPages: 0, remainingPages: 0 };
    }

    await this.rejectFailedResponse(response, endpoint, pageNumber, attempt);

    // Corpo cortado ou fora do formato costuma ser falha passageira: vale repetir.
    const envelope = pageEnvelopeSchema.safeParse(await this.readJson(response));
    if (!envelope.success) {
      throw new RetryableFailure('resposta fora do formato de página', response.status);
    }

    return {
      records: envelope.data.data,
      pageNumber,
      totalRecords: envelope.data.totalRegistros,
      totalPages: envelope.data.totalPaginas,
      remainingPages: envelope.data.paginasRestantes,
    };
  }

  /** Lista da API principal: 204 = vazia; 404 = não encontrado (`null`, sem repetir). */
  private async requestList(url: string, target: PncpRequestTarget, pageNumber: number, attempt: number, timeoutMs = this.options.timeoutMs): Promise<unknown[] | null> {
    const response = await this.send(url, timeoutMs);

    if (response.status === 204) {
      return [];
    }
    if (response.status === 404) {
      await response.text().catch(() => '');
      return null;
    }

    await this.rejectFailedResponse(response, target, pageNumber, attempt);

    const records = detailListSchema.safeParse(await this.readJson(response));
    if (!records.success) {
      throw new RetryableFailure('resposta que não é lista', response.status);
    }
    return records.data;
  }

  private async send(url: string, timeoutMs: number): Promise<Response> {
    this.requests += 1;
    try {
      return await this.fetchImpl(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timeout = error instanceof Error && error.name === 'TimeoutError';
      throw new RetryableFailure(timeout ? 'tempo esgotado' : 'erro de conexão', undefined, undefined, timeout);
    }
  }

  /** Resposta de erro: repete limite de taxa e 5xx; os outros viram erro tipado. */
  private async rejectFailedResponse(response: Response, target: PncpRequestTarget, pageNumber: number, attempt: number): Promise<void> {
    if (response.ok) {
      return;
    }
    const body = await response.text().catch(() => '');
    if (isRetryableStatus(response.status)) {
      throw new RetryableFailure(`HTTP ${response.status}`, response.status, this.retryAfterDelay(response.headers.get('retry-after')));
    }
    throw new PncpRequestError(`A consulta recebeu HTTP ${response.status}: ${body.slice(0, ERROR_BODY_PREVIEW_LENGTH)}`, {
      endpoint: target,
      page: pageNumber,
      attempts: attempt,
      status: response.status,
    });
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new RetryableFailure('resposta que não é JSON', response.status);
    }
  }

  private buildUrl(endpoint: PncpQueryEndpoint, params: PncpQueryParams, pageNumber: number): string {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      query.set(key, String(value));
    }
    query.set('pagina', String(pageNumber));
    query.set('tamanhoPagina', String(this.options.pageSize));
    return `${this.options.baseUrl}/v1/${QUERY_PATHS[endpoint]}?${query.toString()}`;
  }

  /** Retry-After quando vier; senão, espera longa no 429 e backoff curto nas outras falhas. */
  private retryDelay(failure: RetryableFailure, attempt: number): number {
    if (failure.retryAfterMs !== undefined) {
      return Math.min(failure.retryAfterMs, this.maxRetryDelayMs);
    }
    if (failure.status === HTTP_TOO_MANY_REQUESTS) {
      return Math.min(this.withJitter(this.rateLimitBackoffMs * 2 ** (attempt - 1)), this.maxRetryDelayMs);
    }
    return this.withJitter(BASE_BACKOFF_MS * 2 ** (attempt - 1));
  }

  /** Acrescenta até 25% de variação aleatória à espera. */
  private withJitter(milliseconds: number): number {
    return milliseconds + Math.floor(this.random() * milliseconds * BACKOFF_JITTER_RATIO);
  }

  /** Retry-After em segundos ou como data HTTP; inválido ou ausente cai no backoff. */
  private retryAfterDelay(header: string | null): number | undefined {
    if (!header) {
      return undefined;
    }
    const trimmed = header.trim();
    const milliseconds = /^\d+$/.test(trimmed) ? Number(trimmed) * 1000 : Date.parse(trimmed) - this.now();
    if (!Number.isFinite(milliseconds)) {
      return undefined;
    }
    return Math.max(milliseconds, 0);
  }
}
