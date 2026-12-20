import { z } from 'zod/v4';
import { BRAZILIAN_STATES, DEFAULT_COLLECTED_MODALITIES, TENDER_MODALITY_IDS, type BrazilianState } from '../domains';
import { LOG_LEVELS, type LogLevel } from './logger';
import { readTenderCoverage, type PilotSphere, type TenderCoverage, type TenderReadScope } from '../config/coverage';
import { parseMunicipalRefresh, type MunicipalRefreshWindow } from './municipalSchedule';
import { parseMunicipalWindow, type MunicipalWindow } from './municipalSources';
import { DEFAULT_PNCP_ORIGIN, isOfficialPncpUrl } from '../pncpEndpoints';

// Configuração do coletor, só por variáveis de ambiente (seção 6.2 do escopo).
// A URL do banco é obrigatória; as do PNCP têm padrão.

export interface PncpSettings {
  baseUrl: string;
  modalities: number[];
  states: BrazilianState[];
  horizonDays: number;
  pageSize: number;
  requestIntervalMs: number;
  timeoutMs: number;
  maxAttempts: number;
  incrementalConcurrency?: number;
  historyFrom?: string;
}

/** Coleta de contratos (planos .plans/licitacoes-contratos-a-vencer.md e .plans/licitacoes-contratos-no-r2.md). */
export interface ContractsSettings {
  /** Registros por página da consulta de contratos (10 a 500). */
  pageSize: number;
  /** Pausa entre as consultas de termos na API principal do PNCP. */
  termsIntervalMs: number;
  /** Dia de publicação mais antigo da carga inicial (AAAA-MM-DD). */
  backfillFrom: string;
  /** Tempo de cada bloco da carga, em minutos. */
  backfillMinutes: number;
}

/** Leitura dos resultados de licitações no Compras.gov.br (plano .plans/licitacoes-vencedores.md). */
export interface ComprasGovSettings {
  /** Pausa entre os pedidos à fonte. */
  requestIntervalMs: number;
}

/**
 * Coleta dos vencedores das licitações (plano .plans/licitacoes-vencedores.md). Fica fora de `contracts`: o teste da
 * configuração dos contratos compara o objeto inteiro.
 */
export interface WinnersSettings {
  /** Liga as duas etapas da rotina diária. Desligada por padrão; os comandos da CLI funcionam sempre. */
  enabled: boolean;
  /** Dia de resultado mais antigo da carga histórica (AAAA-MM-DD). */
  backfillFrom: string;
  /** Tempo de cada bloco da carga, em minutos. */
  backfillMinutes: number;
}

/**
 * Contratos dos órgãos federais do Compras.gov.br (plano .plans/licitacoes-contratos-federais.md). Fora de `contracts` e
 * de `winners`, como eles: cada uma tem a própria chave de ligar e o próprio tempo de bloco.
 */
export interface FederalSettings {
  /** Liga as duas etapas da rotina diária (ciclo e carga). Desligada por padrão; os comandos da CLI funcionam sempre. */
  enabled: boolean;
  /** Primeiro dia de início de vigência que a carga lê (AAAA-MM-DD); os vigentes de qualquer ano entram pelo ciclo. */
  from: string;
  /** Tempo de cada bloco (da carga e do ciclo), em minutos. */
  minutes: number;
}

/**
 * Memória e disco que a coleta pode usar (plano .plans/coleta-licitacoes-no-pc.md). Só entra o que foi informado: `null`
 * deixa valer o padrão de quem usa o valor (o gravador de contratos e o orçamento de disco), que ficam com um único
 * lugar para o número. Fora de `contracts`, como `winners` e `federal`: o teste da configuração dos contratos compara o
 * objeto inteiro.
 */
export interface ResourceSettings {
  /** Memória do DuckDB do gravador de contratos, em MB. */
  duckDbMemoryMb: number | null;
  /** Limite de ocupação da pasta temporária, em bytes (a variável vem em MB decimais, como o padrão de 1,6 GB). */
  diskLimitBytes: number | null;
}

/**
 * Cloudflare R2: o arquivo bruto (plano .plans/licitacoes-base-nacional.md,
 * parte 1) e o armazém de contratos (plano .plans/licitacoes-contratos-no-r2.md).
 */
export interface StorageSettings {
  /** Endpoint S3 da conta no R2 (https://<conta>.r2.cloudflarestorage.com). */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Pasta do ambiente no bucket (`producao`, `local`): nada de um ambiente encosta no outro. */
  prefix: string;
}

export function collectionScope(config: Pick<CollectorConfig, 'coverage' | 'pilotSphere'>): TenderReadScope {
  return config.pilotSphere ?? config.coverage;
}

export interface CollectorConfig {
  databaseUrl: string;
  coverage: TenderCoverage;
  /** Definido pelo comando de piloto. O ambiente diário continua municipal ou nacional. */
  pilotSphere?: PilotSphere;
  pncp: PncpSettings;
  contracts: ContractsSettings;
  comprasGov: ComprasGovSettings;
  winners: WinnersSettings;
  federal: FederalSettings;
  resources: ResourceSettings;
  municipalHistory?: MunicipalWindow[];
  municipalRefresh?: MunicipalRefreshWindow[];
  municipalRefreshMinutes?: number;
  /** Sem as variáveis do R2, o arquivo bruto e o armazém de contratos ficam desligados. */
  storage: StorageSettings | null;
  logLevel: LogLevel;
}

/** Pasta da produção no bucket: nunca usada a partir do banco local. */
export const PRODUCTION_STORAGE_PREFIX = 'producao';

/** MB decimais: 1.600 MB são os 1.600.000.000 bytes do limite de disco padrão (resourceBudget.ts). */
const BYTES_PER_MEGABYTE = 1_000_000;

export class CollectorConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CollectorConfigError';
  }
}

const splitList = (raw: string): string[] =>
  raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

const collectorEnvSchema = z.object({
  TENDERS_COLLECTOR_DATABASE_URL: z
    .string({ error: 'obrigatória' })
    .regex(/^postgres(ql)?:\/\//, 'deve ser uma URL postgres://'),
  PNCP_BASE_URL: z
    .url()
    .default(`${DEFAULT_PNCP_ORIGIN}/api/consulta`)
    .refine((raw) => isOfficialPncpUrl(new URL(raw)), 'deve ser um endereço https oficial do PNCP'),
  PNCP_MODALITIES: z
    .string()
    .default(DEFAULT_COLLECTED_MODALITIES.join(','))
    .transform((raw) => splitList(raw).map(Number))
    .pipe(
      z
        .array(
          z
            .number()
            .int()
            .refine((id) => TENDER_MODALITY_IDS.includes(id), 'modalidade desconhecida (1 a 13)'),
        )
        .min(1, 'informe ao menos uma modalidade'),
    ),
  PNCP_STATES: z
    .string()
    .default('')
    .transform((raw) => splitList(raw).map((state) => state.toUpperCase()))
    .pipe(z.array(z.enum(BRAZILIAN_STATES))),
  PNCP_HORIZON_DAYS: z.coerce.number().int().min(1).max(365).default(60),
  PNCP_PAGE_SIZE: z.coerce.number().int().min(10).max(50).default(50),
  TENDERS_NOTICES_BACKFILL_FROM: z.iso.date('deve ser uma data AAAA-MM-DD').optional(),
  TENDERS_MUNICIPAL_HISTORY: z.string().optional(),
  TENDERS_MUNICIPAL_REFRESH: z.string().optional(),
  TENDERS_MUNICIPAL_REFRESH_MINUTES: z.coerce.number().int().min(1).max(60).default(20),
  // Medido na Fase 1: a 400 ms e a 1 s o PNCP responde 429 depois de poucas
  // requisições; a 4 s, nenhum 429 numa varredura inteira.
  PNCP_REQUEST_INTERVAL_MS: z.coerce.number().int().min(0).max(60_000).default(4000),
  PNCP_INCREMENTAL_CONCURRENCY: z.coerce.number().int().min(1).max(2).optional(),
  PNCP_TIMEOUT_S: z.coerce.number().int().min(1).max(300).default(30),
  PNCP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
  PNCP_CONTRACTS_PAGE_SIZE: z.coerce.number().int().min(10).max(500).default(500),
  // Medido no piloto (14/10/2026): mais de 10 mil consultas de termos a 0,5 s,
  // sem nenhum 429. A 4 s, só a coleta diária passaria de 2 h.
  PNCP_TERMS_INTERVAL_MS: z.coerce.number().int().min(0).max(60_000).default(500),
  TENDERS_CONTRACTS_BACKFILL_FROM: z.iso.date('deve ser uma data AAAA-MM-DD').default('2021-01-01'),
  // Blocos de 8 h: a carga completa (~70 h no piloto) termina em ~10 dias, e a
  // rotina fica abaixo do limite de 12 h do Cron Job do Render.
  TENDERS_CONTRACTS_BACKFILL_MINUTES: z.coerce.number().int().min(1).max(600).default(480),
  // Vencedores (plano .plans/licitacoes-vencedores.md). Só "1" liga as etapas da rotina diária; qualquer outro valor é erro.
  TENDERS_WINNERS_ENABLED: z
    .enum(['0', '1'], { error: 'deve ser 0 ou 1' })
    .default('0')
    .transform((value) => value === '1'),
  // A fonte tem resultados desde 2021-08 (sondagem de 25/10/2026): o dia mais antigo da carga começa aí.
  TENDERS_WINNERS_BACKFILL_FROM: z.iso.date('deve ser uma data AAAA-MM-DD').default('2021-08-01'),
  TENDERS_WINNERS_BACKFILL_MINUTES: z.coerce.number().int().min(1).max(600).default(120),
  // Contratos federais (plano .plans/licitacoes-contratos-federais.md). Só "1" liga as etapas da rotina diária.
  TENDERS_FEDERAL_ENABLED: z
    .enum(['0', '1'], { error: 'deve ser 0 ou 1' })
    .default('0')
    .transform((value) => value === '1'),
  TENDERS_FEDERAL_FROM: z.iso.date('deve ser uma data AAAA-MM-DD').default('2021-01-01'),
  TENDERS_FEDERAL_MINUTES: z.coerce.number().int().min(1).max(600).default(60),
  // Máquina própria (plano .plans/coleta-licitacoes-no-pc.md). Sem a variável, valem os padrões do gravador de contratos
  // (memória do DuckDB) e do orçamento de disco (1,6 GB, para o disco temporário de 2 GB do Render).
  TENDERS_DUCKDB_MEMORY_MB: z.coerce.number().int().min(128).max(16_384).optional(),
  TENDERS_DISK_LIMIT_MB: z.coerce.number().int().min(512).max(1_000_000).optional(),
  TENDERS_COLLECTOR_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
});

const comprasGovEnvSchema = z.object({
  // Palpite até o piloto medir (plano dos vencedores, S10): o intervalo é o que não provoca 429.
  COMPRASGOV_REQUEST_INTERVAL_MS: z.coerce.number().int().min(0).max(60_000).default(1500),
});

const storageEnvSchema = z.object({
  R2_ENDPOINT: z.url({ protocol: /^https$/, error: 'deve ser uma URL https://' }).optional(),
  // Regra de nome de bucket do R2: minúsculas, números e hífen, de 3 a 63 caracteres.
  R2_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'nome de bucket inválido (minúsculas, números e hífen)')
    .optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_STORAGE_PREFIX: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,30}$/, 'pasta inválida (minúsculas, números e hífen, até 31 caracteres)')
    .optional(),
});

const STORAGE_ENV_KEYS = Object.keys(storageEnvSchema.shape) as Array<keyof z.infer<typeof storageEnvSchema>>;
const STORAGE_ENV_ALIASES = {
  R2_ENDPOINT: 'TENDERS_ARCHIVE_ENDPOINT',
  R2_BUCKET: 'TENDERS_ARCHIVE_BUCKET',
  R2_ACCESS_KEY_ID: 'TENDERS_ARCHIVE_ACCESS_KEY_ID',
  R2_SECRET_ACCESS_KEY: 'TENDERS_ARCHIVE_SECRET_ACCESS_KEY',
  R2_STORAGE_PREFIX: 'TENDERS_STORAGE_PREFIX',
} as const;

const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Variável vazia vale como não informada. */
function readEnv(env: NodeJS.ProcessEnv, keys: readonly string[]): Record<string, string | undefined> {
  return Object.fromEntries(
    keys.map((key) => {
      const value = env[key]?.trim();
      return [key, value === '' ? undefined : value];
    }),
  );
}

function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new CollectorConfigError(`Configuração do coletor inválida: ${problems}`);
  }
  return parsed.data;
}

/**
 * Configuração da leitura do Compras.gov.br: só o intervalo entre pedidos. Separada do resto para a sondagem
 * (`winners-probe`) rodar sem URL de banco e sem R2.
 */
export function loadComprasGovSettings(env: NodeJS.ProcessEnv): ComprasGovSettings {
  const values = parseOrThrow(comprasGovEnvSchema, readEnv(env, Object.keys(comprasGovEnvSchema.shape)));
  return { requestIntervalMs: values.COMPRASGOV_REQUEST_INTERVAL_MS };
}

function isLocalDatabase(databaseUrl: string): boolean {
  try {
    return LOCAL_DATABASE_HOSTS.has(new URL(databaseUrl).hostname);
  } catch {
    return false;
  }
}

/**
 * As 5 variáveis do R2 (as 4 da conta e a pasta do ambiente), todas ou
 * nenhuma: sem nenhuma, o R2 fica desligado; parte delas é erro de
 * configuração. Com o banco local, a pasta da produção é recusada: um teste
 * local nunca grava nos dados da produção. As mensagens só citam nomes de
 * variáveis, nunca os valores.
 */
export function loadStorageSettings(env: NodeJS.ProcessEnv, databaseUrl: string): StorageSettings | null {
  const values = parseOrThrow(storageEnvSchema, Object.fromEntries(STORAGE_ENV_KEYS.map((key) => [
    key, env[key]?.trim() || env[STORAGE_ENV_ALIASES[key]]?.trim() || undefined,
  ])));
  const {
    R2_ENDPOINT: endpoint,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
    R2_STORAGE_PREFIX: prefix,
  } = values;
  if (!(endpoint && bucket && accessKeyId && secretAccessKey && prefix)) {
    const missing = STORAGE_ENV_KEYS.filter((key) => !values[key]);
    if (missing.length === STORAGE_ENV_KEYS.length) {
      return null;
    }
    throw new CollectorConfigError(
      `Configuração do coletor inválida: o R2 precisa das 5 variáveis (todas ou nenhuma); faltam ${missing.join(', ')}`,
    );
  }
  if (prefix === PRODUCTION_STORAGE_PREFIX && isLocalDatabase(databaseUrl)) {
    throw new CollectorConfigError(
      `Configuração do coletor inválida: R2_STORAGE_PREFIX=${PRODUCTION_STORAGE_PREFIX} com o banco local; use outra pasta (ex.: local)`,
    );
  }
  return { endpoint: endpoint.replace(/\/+$/, ''), bucket, accessKeyId, secretAccessKey, prefix };
}

/** Lê e valida as variáveis do coletor. Variável vazia vale como não informada. */
export function loadCollectorConfig(env: NodeJS.ProcessEnv): CollectorConfig {
  const values = parseOrThrow(collectorEnvSchema, readEnv(env, Object.keys(collectorEnvSchema.shape)));
  const storage = loadStorageSettings(env, values.TENDERS_COLLECTOR_DATABASE_URL);
  return {
    databaseUrl: values.TENDERS_COLLECTOR_DATABASE_URL,
    coverage: readTenderCoverage(env, storage?.prefix === PRODUCTION_STORAGE_PREFIX ? 'municipal' : 'national'),
    ...(values.TENDERS_MUNICIPAL_HISTORY ? { municipalHistory: splitList(values.TENDERS_MUNICIPAL_HISTORY).map(parseMunicipalWindow) } : {}),
    ...(values.TENDERS_MUNICIPAL_REFRESH ? { municipalRefresh: parseMunicipalRefresh(values.TENDERS_MUNICIPAL_REFRESH, new Date()) } : {}),
    municipalRefreshMinutes: values.TENDERS_MUNICIPAL_REFRESH_MINUTES,
    pncp: {
      baseUrl: values.PNCP_BASE_URL.replace(/\/+$/, ''),
      modalities: values.PNCP_MODALITIES,
      states: values.PNCP_STATES,
      horizonDays: values.PNCP_HORIZON_DAYS,
      pageSize: values.PNCP_PAGE_SIZE,
      ...(values.TENDERS_NOTICES_BACKFILL_FROM ? { historyFrom: values.TENDERS_NOTICES_BACKFILL_FROM } : {}),
      requestIntervalMs: values.PNCP_REQUEST_INTERVAL_MS,
      ...(values.PNCP_INCREMENTAL_CONCURRENCY ? { incrementalConcurrency: values.PNCP_INCREMENTAL_CONCURRENCY } : {}),
      timeoutMs: values.PNCP_TIMEOUT_S * 1000,
      maxAttempts: values.PNCP_MAX_ATTEMPTS,
    },
    contracts: {
      pageSize: values.PNCP_CONTRACTS_PAGE_SIZE,
      termsIntervalMs: values.PNCP_TERMS_INTERVAL_MS,
      backfillFrom: values.TENDERS_CONTRACTS_BACKFILL_FROM,
      backfillMinutes: values.TENDERS_CONTRACTS_BACKFILL_MINUTES,
    },
    comprasGov: loadComprasGovSettings(env),
    winners: {
      enabled: values.TENDERS_WINNERS_ENABLED,
      backfillFrom: values.TENDERS_WINNERS_BACKFILL_FROM,
      backfillMinutes: values.TENDERS_WINNERS_BACKFILL_MINUTES,
    },
    federal: {
      enabled: values.TENDERS_FEDERAL_ENABLED,
      from: values.TENDERS_FEDERAL_FROM,
      minutes: values.TENDERS_FEDERAL_MINUTES,
    },
    resources: {
      duckDbMemoryMb: values.TENDERS_DUCKDB_MEMORY_MB ?? null,
      diskLimitBytes: values.TENDERS_DISK_LIMIT_MB === undefined ? null : values.TENDERS_DISK_LIMIT_MB * BYTES_PER_MEGABYTE,
    },
    storage,
    logLevel: values.TENDERS_COLLECTOR_LOG_LEVEL,
  };
}

/** Host do banco para o log de partida, sem usuário nem senha. */
export function databaseHost(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl);
    return `${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname}`;
  } catch {
    return 'URL do banco ilegível';
  }
}
