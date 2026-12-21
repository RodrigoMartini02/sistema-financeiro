import { parseArgs } from 'node:util';
import type { PilotSphere } from '../config/coverage';
import { loadEnvironment } from '../config/environment';
import { BRAZILIAN_STATES, TENDER_MODALITY_IDS, type BrazilianState } from '../domains';
import { PORTAL_API_KEY_VARIABLE, PORTAL_REQUEST_INTERVAL_VARIABLE, readSanctionRequestInterval } from '../services/sanctionSource';
import { ComprasGovClient } from './comprasGovClient';
import { CollectorConfigError, databaseHost, loadComprasGovSettings } from './config';
import { contractDailyWindowCompleted, DAILY_MAX_WINDOW_DAYS, runContractReminders, runContractsBackfill, runContractsDaily } from './contractRuns';
import { addCalendarDays, brasiliaDate, isValidCalendarDate } from './dates';
import { renderFederalProbeReport, runFederalProbe } from './federalProbe';
import { runFederalCycle, runFederalLoad } from './federalRuns';
import { runLocalRecovery } from './localRecovery';
import { errorMessage } from './logger';
import { runMunicipalHistory } from './municipalRuns';
import { runMunicipalRecordsImport } from './municipalRecordRuns';
import { municipalHistoryWindows, municipalSourceProfiles, municipalWindowKey, MunicipalSource, parseMunicipalWindow, type MunicipalDataset, type MunicipalWindow } from './municipalSources';
import { runNoticesPayloadExport } from './noticePayloadExport';
import { renderProbeReport, runResultProbe } from './resultProbe';
import { runResultsBackfill, runResultsDaily } from './resultRuns';
import { renderSanctionProbeReport, runSanctionProbe } from './sanctionProbe';
import { SOURCE_UNAVAILABLE_EXIT_CODE, stoppedBySourceOutage } from './sourceErrors';
import { DEFERRED_EXIT_CODE } from './jobRunner';
import { renderSupplierCheck, runSupplierCheck } from './supplierCheck';
import { runWinnersLookup, DEFAULT_LOOKUP_LIMIT, MAX_LOOKUP_LIMIT } from './winnersLookup';
import {
  readStatus,
  COLLECTOR_LOCK_BUSY,
  noticeDailyWindowCompleted,
  runCleanup,
  runDeadlineReminders,
  runIncremental,
  runManualCollect,
  runReprocessNotifications,
  type CollectorContext,
  type RunOutcome,
} from './runs';
import { createCollectorRuntime } from './runtime';
import { runSupervisedSweep } from './sweepSupervisor';

// Comandos do coletor (Render Cron Jobs e depuração):
//   npm --prefix apps/tenders/api run tenders -- sweep | incremental | deadline-reminders | cleanup | status
//   npm --prefix apps/tenders/api run tenders -- reprocess-notifications --since 2026-10-01
//   npm --prefix apps/tenders/api run tenders -- collect --modality 6 --state MA --max-pages 2
//   npm --prefix apps/tenders/api run tenders -- contracts-daily | contract-reminders
//   npm --prefix apps/tenders/api run tenders -- contracts-backfill --from 2026-09-01 --to 2026-09-30 --max-minutes 60
//   npm --prefix apps/tenders/api run tenders -- notices-payload-export   (JSON dos editais para o R2, antes da 0088)
//   npm --prefix apps/tenders/api run tenders -- winners-probe [--day 2026-09-14] [--max-pages 5]   (sondagem do Compras.gov.br: sem banco e sem R2)
//   npm --prefix apps/tenders/api run tenders -- winners-probe --fornecedor 11222333000181 --from 2026-09-01 --to 2026-09-30   (confere um fornecedor contra a fonte)
//   npm --prefix apps/tenders/api run tenders -- winners-daily | winners-backfill --from 2026-09-01 --to 2026-09-30 --max-minutes 120
//   npm --prefix apps/tenders/api run tenders -- winners-lookup --cnpj 11222333000181 [--limit 20]   (as vitórias de um fornecedor)
//   npm --prefix apps/tenders/api run tenders -- federal-probe [--orgao 26238,52121] [--amostra 8] [--from 2024-01-01 --to 2024-12-31]   (sondagem dos contratos federais: sem banco e sem R2)
//   npm --prefix apps/tenders/api run tenders -- federal-load [--orgao 26238] [--from 2021-01-01] [--max-minutes 60]   (carga dos contratos federais; com --orgao ou --from relê a faixa inteira)
//   npm --prefix apps/tenders/api run tenders -- federal-cycle [--orgao 26238] [--max-minutes 60]   (ciclo de 7 dias: os vigentes e os recentes dos órgãos com contrato)
//   npm --prefix apps/tenders/api run tenders -- sanctions-probe [--cnpj 11222333000181[,...]] [--cpf-env NOME_DA_VARIAVEL]   (sondagem do portal de sanções: sem banco e sem R2; precisa de PORTAL_TRANSPARENCIA_API_KEY no ambiente do processo)
// Só carrega arquivo de ambiente quando DOTENV_CONFIG_PATH está definido
// (script tenders:dev): nunca cai no .env de produção por padrão.

export const CLI_COMMANDS = [
  'sweep',
  'incremental',
  'notices-repair',
  'municipal-history',
  'municipal-records-import',
  'local-recovery',
  'deadline-reminders',
  'reprocess-notifications',
  'status',
  'collect',
  'cleanup',
  'contracts-daily',
  'contracts-repair',
  'contracts-backfill',
  'contract-reminders',
  'notices-payload-export',
  'winners-probe',
  'winners-daily',
  'winners-backfill',
  'winners-lookup',
  'federal-probe',
  'federal-load',
  'federal-cycle',
  'sanctions-probe',
] as const;
export type CliCommandName = (typeof CLI_COMMANDS)[number];

export type CliCommand =
  | {
      name:
        | 'sweep'
        | 'incremental'
        | 'deadline-reminders'
        | 'status'
        | 'cleanup'
        | 'contracts-daily'
        | 'contract-reminders'
        | 'notices-payload-export'
        | 'winners-daily';
    }
  | { name: 'reprocess-notifications'; since: string }
  | { name: 'contracts-repair' | 'notices-repair'; from: string; to: string }
  | { name: 'municipal-history'; window: MunicipalWindow; dataset: MunicipalDataset }
  | { name: 'municipal-records-import'; input: string; maxMinutes: number }
  | { name: 'local-recovery'; from: string; to: string; apply: boolean; maxMinutes: number; sources: MunicipalSource[]; pilotSphere?: PilotSphere }
  | { name: 'collect'; modality: number; state: BrazilianState | null; maxPages: number | null }
  | { name: 'contracts-backfill' | 'winners-backfill'; from: string | null; to: string | null; maxMinutes: number | null }
  | {
      name: 'winners-probe';
      day: string | null;
      maxPages: number | null;
      /** CNPJ a conferir: com ele, o comando lê os resultados desse fornecedor no período (`from` e `to`, ou o `day`). */
      supplier: string | null;
      from: string | null;
      to: string | null;
    }
  | { name: 'winners-lookup'; cnpj: string; limit: number | null }
  | {
      name: 'federal-probe';
      /** Códigos dos órgãos; sem eles nem `sample`, a UFMG. */
      agencyCodes: string[];
      sample: number | null;
      /** A janela da vigência iniciada (até 365 dias); sem ela, o ano passado inteiro. */
      from: string | null;
      to: string | null;
      maxPages: number | null;
    }
  | {
      name: 'federal-load';
      /** Só este órgão: com ele (ou com `from`), é reparo, e a carga lê todos os anos da faixa, mesmo os já lidos. */
      agencyCode: string | null;
      /** Dia inicial da faixa; só o ano conta. Sem ele, TENDERS_FEDERAL_FROM. */
      from: string | null;
      maxMinutes: number | null;
    }
  | { name: 'federal-cycle'; agencyCode: string | null; maxMinutes: number | null }
  | {
      name: 'sanctions-probe';
      /** CNPJs a consultar nas três bases (14 dígitos); vazio: só a primeira página sem filtro de cada base. */
      cnpjs: string[];
      /** O NOME da variável de ambiente que guarda o CPF a consultar (nunca o CPF, para não ir ao histórico do terminal). */
      cpfEnv: string | null;
    };

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

const USAGE = [
  'Uso: npm --prefix apps/tenders/api run tenders -- <comando>',
  '  sweep | incremental | deadline-reminders | cleanup | status',
  '  notices-repair --from AAAA-MM-DD --to AAAA-MM-DD',
  '  municipal-history --window fonte:IBGE:ano --dataset notices|contracts',
  '  municipal-records-import --input lote.json [--max-minutes N]',
  '  local-recovery --from AAAA-MM-DD --to AAAA-MM-DD [--mode plan|apply] [--max-minutes N] [--history-source fonte[,fonte]] [--sphere E|F]',
  '  reprocess-notifications --since AAAA-MM-DD',
  '  collect --modality N [--state UF] [--max-pages N]',
  '  contracts-daily | contract-reminders',
  '  contracts-repair --from AAAA-MM-DD --to AAAA-MM-DD',
  '  contracts-backfill [--from AAAA-MM-DD] [--to AAAA-MM-DD] [--max-minutes N]',
  '  notices-payload-export',
  '  winners-probe [--day AAAA-MM-DD] [--max-pages N]',
  '  winners-probe --fornecedor 00000000000000 (--day AAAA-MM-DD | --from AAAA-MM-DD --to AAAA-MM-DD) [--max-pages N]',
  '  winners-daily',
  '  winners-backfill [--from AAAA-MM-DD] [--to AAAA-MM-DD] [--max-minutes N]',
  '  winners-lookup --cnpj 00000000000000 [--limit N]',
  '  federal-probe [--orgao 26238[,52121]] [--amostra N] [--from AAAA-MM-DD --to AAAA-MM-DD] [--max-pages N]',
  '  federal-load [--orgao 26238] [--from AAAA-MM-DD] [--max-minutes N]',
  '  federal-cycle [--orgao 26238] [--max-minutes N]',
  '  sanctions-probe [--cnpj 00000000000000[,11111111111111]] [--cpf-env NOME_DA_VARIAVEL]',
].join('\n');

const CLI_OPTIONS = {
  since: { type: 'string' },
  modality: { type: 'string' },
  state: { type: 'string' },
  'max-pages': { type: 'string' },
  from: { type: 'string' },
  to: { type: 'string' },
  'max-minutes': { type: 'string' },
  day: { type: 'string' },
  cnpj: { type: 'string' },
  limit: { type: 'string' },
  fornecedor: { type: 'string' },
  orgao: { type: 'string' },
  amostra: { type: 'string' },
  'cpf-env': { type: 'string' },
  window: { type: 'string' },
  input: { type: 'string' },
  dataset: { type: 'string' },
  mode: { type: 'string' },
  'history-source': { type: 'string' },
  sphere: { type: 'string' },
} as const;
type CliOptionName = keyof typeof CLI_OPTIONS;

const OPTIONS_BY_COMMAND: Record<CliCommandName, readonly CliOptionName[]> = {
  sweep: [],
  incremental: [],
  'notices-repair': ['from', 'to'],
  'municipal-history': ['window', 'dataset'],
  'municipal-records-import': ['input', 'max-minutes'],
  'local-recovery': ['from', 'to', 'mode', 'max-minutes', 'history-source', 'sphere'],
  'deadline-reminders': [],
  status: [],
  cleanup: [],
  'reprocess-notifications': ['since'],
  collect: ['modality', 'state', 'max-pages'],
  'contracts-daily': [],
  'contracts-repair': ['from', 'to'],
  'contract-reminders': [],
  'contracts-backfill': ['from', 'to', 'max-minutes'],
  'notices-payload-export': [],
  'winners-probe': ['day', 'max-pages', 'fornecedor', 'from', 'to'],
  'winners-daily': [],
  'winners-backfill': ['from', 'to', 'max-minutes'],
  'winners-lookup': ['cnpj', 'limit'],
  'federal-probe': ['orgao', 'amostra', 'from', 'to', 'max-pages'],
  'federal-load': ['orgao', 'from', 'max-minutes'],
  'federal-cycle': ['orgao', 'max-minutes'],
  'sanctions-probe': ['cnpj', 'cpf-env'],
};

const MAX_PAGES_LIMIT = 10_000;
/** Órgãos acrescentados por `federal-probe --amostra`: cada um custa dezenas de pedidos de 1,5 s. */
const MAX_PROBE_SAMPLE = 100;
/** A fonte recusa janelas de contratos em que o fim está a mais de 365 dias do início (medido em 26/10/2026: o ano de 2024 inteiro passa, e 2024-01-01 a 2025-01-01 não). */
const MAX_FEDERAL_WINDOW_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;
/** O mesmo teto de TENDERS_CONTRACTS_BACKFILL_MINUTES. */
const MAX_BACKFILL_MINUTES = 600;

function isCliCommandName(value: string): value is CliCommandName {
  return (CLI_COMMANDS as readonly string[]).includes(value);
}

function readPositiveInteger(value: string, option: string, max: number): number {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max) {
    throw new CliUsageError(`--${option} deve ser um número inteiro de 1 a ${max}`);
  }
  return Number(value);
}

function readRawArgs(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: CLI_OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    throw new CliUsageError(`${errorMessage(error)}\n${USAGE}`);
  }
}

export function parseCliArgs(argv: string[]): CliCommand {
  const parsed = readRawArgs(argv);
  const [name, ...extra] = parsed.positionals;
  if (!name || !isCliCommandName(name)) {
    throw new CliUsageError(name ? `Comando desconhecido: ${name}\n${USAGE}` : USAGE);
  }
  if (extra.length > 0) {
    throw new CliUsageError(`Argumentos a mais: ${extra.join(' ')}\n${USAGE}`);
  }

  const values = parsed.values;
  for (const option of Object.keys(values) as CliOptionName[]) {
    if (!OPTIONS_BY_COMMAND[name].includes(option)) {
      throw new CliUsageError(`A opção --${option} não vale para o comando ${name}\n${USAGE}`);
    }
  }

  if (name === 'reprocess-notifications') {
    const since = values.since;
    if (!since || !isValidCalendarDate(since)) {
      throw new CliUsageError('reprocess-notifications exige --since com uma data válida AAAA-MM-DD');
    }
    return { name, since };
  }

  if (name === 'municipal-records-import') {
    const input = values.input?.trim();
    if (!input) throw new CliUsageError('municipal-records-import exige --input com o lote JSON conferido.');
    const maxMinutes = values['max-minutes'] ? readPositiveInteger(values['max-minutes'], 'max-minutes', MAX_BACKFILL_MINUTES) : 15;
    return { name, input, maxMinutes };
  }

  if (name === 'collect') {
    if (!values.modality) {
      throw new CliUsageError('collect exige --modality (1 a 13)');
    }
    const modality = readPositiveInteger(values.modality, 'modality', 13);
    if (!TENDER_MODALITY_IDS.includes(modality)) {
      throw new CliUsageError('--modality deve ser uma modalidade do PNCP (1 a 13)');
    }
    const state = values.state?.toUpperCase() ?? null;
    if (state !== null && !(BRAZILIAN_STATES as readonly string[]).includes(state)) {
      throw new CliUsageError('--state deve ser uma UF (ex.: MA)');
    }
    const maxPages = values['max-pages'] ? readPositiveInteger(values['max-pages'], 'max-pages', MAX_PAGES_LIMIT) : null;
    return { name, modality, state: state as BrazilianState | null, maxPages };
  }

  if (name === 'contracts-backfill' || name === 'winners-backfill') {
    return parseBackfillOptions(name, values);
  }

  if (name === 'contracts-repair' || name === 'notices-repair') {
    const from = readOptionalDate(values.from, 'from');
    const to = readOptionalDate(values.to, 'to');
    if (!from || !to || from > to || to > addCalendarDays(from, DAILY_MAX_WINDOW_DAYS)) {
      throw new CliUsageError('Informe --from e --to em ordem, com até 8 dias corridos incluindo as duas datas.');
    }
    return { name, from, to };
  }

  if (name === 'local-recovery') {
    const from = readOptionalDate(values.from, 'from');
    const to = readOptionalDate(values.to, 'to');
    if (!from || !to || from > to) throw new CliUsageError('Informe --from e --to em ordem.');
    const mode = values.mode ?? 'plan';
    if (mode !== 'plan' && mode !== 'apply') throw new CliUsageError('--mode deve ser plan ou apply.');
    const sphere = values.sphere?.trim().toUpperCase();
    if (sphere !== undefined && sphere !== 'E' && sphere !== 'F') throw new CliUsageError('--sphere do piloto deve ser E ou F.');
    const sources = (values['history-source'] ?? '').split(',').filter(Boolean).map((name) => {
      const source = Object.values(MunicipalSource).find((value) => value === name.trim());
      if (!source) throw new CliUsageError('Fonte histórica desconhecida.');
      if (municipalSourceProfiles[source].requiresAgency) throw new CliUsageError('Configure as janelas por órgão do TCE-RS e do TCE-RN em TENDERS_MUNICIPAL_HISTORY.');
      return source;
    });
    if (sphere && sources.length > 0) throw new CliUsageError('Importe o histórico municipal em uma rodada separada do piloto.');
    if (sphere && to > addCalendarDays(from, DAILY_MAX_WINDOW_DAYS)) throw new CliUsageError('O piloto aceita no máximo oito dias por rodada.');
    const maxMinutes = values['max-minutes'] ? readPositiveInteger(values['max-minutes'], 'max-minutes', 1440) : sphere ? 75 : 1440;
    if (maxMinutes <= 15) throw new CliUsageError('Reserve mais de 15 minutos para o reparo e a publicação.');
    return { name, from, to, apply: mode === 'apply', maxMinutes, sources, pilotSphere: sphere };
  }

  if (name === 'municipal-history') {
    const dataset = values.dataset;
    if (dataset !== 'notices' && dataset !== 'contracts') {
      throw new CliUsageError('--dataset deve ser notices ou contracts.');
    }
    try {
      return { name, window: parseMunicipalWindow(values.window ?? ''), dataset };
    } catch (error) {
      throw new CliUsageError(errorMessage(error));
    }
  }

  if (name === 'winners-probe') {
    const day = readOptionalDate(values.day, 'day');
    const maxPages = values['max-pages'] ? readPositiveInteger(values['max-pages'], 'max-pages', MAX_PAGES_LIMIT) : null;
    const from = readOptionalDate(values.from, 'from');
    const to = readOptionalDate(values.to, 'to');
    const supplier = values.fornecedor ?? null;
    if (supplier === null) {
      if (from !== null || to !== null) {
        throw new CliUsageError('--from e --to só valem com --fornecedor');
      }
      return { name, day, maxPages, supplier: null, from: null, to: null };
    }
    if (!/^\d{14}$/.test(supplier)) {
      throw new CliUsageError('--fornecedor deve ter os 14 dígitos do CNPJ, sem pontos nem barra');
    }
    if (day !== null && (from !== null || to !== null)) {
      throw new CliUsageError('use --day ou --from e --to, não os dois');
    }
    if (day === null && (from === null || to === null)) {
      throw new CliUsageError('--fornecedor exige --day, ou --from e --to');
    }
    if (from !== null && to !== null && from > to) {
      throw new CliUsageError('--from deve ser antes de --to');
    }
    return { name, day, maxPages, supplier, from, to };
  }

  if (name === 'winners-lookup') {
    const cnpj = values.cnpj;
    if (!cnpj || !/^\d{14}$/.test(cnpj)) {
      throw new CliUsageError('winners-lookup exige --cnpj com os 14 dígitos, sem pontos nem barra');
    }
    const limit = values.limit ? readPositiveInteger(values.limit, 'limit', MAX_LOOKUP_LIMIT) : null;
    return { name, cnpj, limit };
  }

  if (name === 'federal-probe') {
    return parseFederalProbeOptions(values);
  }

  if (name === 'federal-load' || name === 'federal-cycle') {
    return parseFederalRunOptions(name, values);
  }

  if (name === 'sanctions-probe') {
    return parseSanctionsProbeOptions(values);
  }

  return { name };
}

/** A sondagem do portal de sanções faz 3 pedidos sem filtro e mais 3 por CNPJ (e 2 pelo CPF): o teto de CNPJs a limita. */
const MAX_PROBE_CNPJS = 5;

/** `--cnpj` com um ou mais CNPJs (14 dígitos, separados por vírgula) e `--cpf-env` com o NOME da variável que guarda o CPF. */
function parseSanctionsProbeOptions(values: Partial<Record<CliOptionName, string>>): CliCommand {
  const cnpjs = values.cnpj === undefined ? [] : values.cnpj.split(',').map((cnpj) => cnpj.trim());
  if (values.cnpj !== undefined && (cnpjs.length > MAX_PROBE_CNPJS || cnpjs.some((cnpj) => !/^\d{14}$/.test(cnpj)))) {
    throw new CliUsageError(`--cnpj deve ter de 1 a ${MAX_PROBE_CNPJS} CNPJs de 14 dígitos, sem pontos nem barra, separados por vírgula`);
  }
  const cpfEnv = values['cpf-env'] ?? null;
  if (cpfEnv !== null && !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(cpfEnv)) {
    throw new CliUsageError('--cpf-env deve ser o NOME da variável de ambiente que guarda o CPF (nunca o próprio CPF)');
  }
  return { name: 'sanctions-probe', cnpjs, cpfEnv };
}

/** O órgão da carga e do ciclo: um só código, só dígitos. */
function readAgencyCode(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  if (!/^\d{1,20}$/.test(value)) {
    throw new CliUsageError('--orgao deve ser o código do órgão (só dígitos)');
  }
  return value;
}

function parseFederalRunOptions(name: 'federal-load' | 'federal-cycle', values: Partial<Record<CliOptionName, string>>): CliCommand {
  const agencyCode = readAgencyCode(values.orgao);
  const maxMinutes = values['max-minutes'] ? readPositiveInteger(values['max-minutes'], 'max-minutes', MAX_BACKFILL_MINUTES) : null;
  if (name === 'federal-cycle') {
    return { name, agencyCode, maxMinutes };
  }
  return { name, agencyCode, from: readOptionalDate(values.from, 'from'), maxMinutes };
}

function parseFederalProbeOptions(values: Partial<Record<CliOptionName, string>>): CliCommand {
  const agencyCodes = (values.orgao ?? '').split(',').map((code) => code.trim()).filter((code) => code !== '');
  if (values.orgao !== undefined && (agencyCodes.length === 0 || agencyCodes.some((code) => !/^\d{1,20}$/.test(code)))) {
    throw new CliUsageError('--orgao deve ser um ou mais códigos de órgão (só dígitos), separados por vírgula');
  }
  const sample = values.amostra ? readPositiveInteger(values.amostra, 'amostra', MAX_PROBE_SAMPLE) : null;
  const from = readOptionalDate(values.from, 'from');
  const to = readOptionalDate(values.to, 'to');
  if ((from === null) !== (to === null)) {
    throw new CliUsageError('use --from e --to juntos');
  }
  if (from !== null && to !== null) {
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
    if (days < 0) {
      throw new CliUsageError('--from deve ser antes de --to');
    }
    if (days > MAX_FEDERAL_WINDOW_DAYS) {
      throw new CliUsageError(`--to pode ter no máximo ${MAX_FEDERAL_WINDOW_DAYS} dias depois de --from`);
    }
  }
  const maxPages = values['max-pages'] ? readPositiveInteger(values['max-pages'], 'max-pages', MAX_PAGES_LIMIT) : null;
  return { name: 'federal-probe', agencyCodes, sample, from, to, maxPages };
}

function readOptionalDate(value: string | undefined, option: string): string | null {
  if (value === undefined) {
    return null;
  }
  if (!isValidCalendarDate(value)) {
    throw new CliUsageError(`--${option} deve ser uma data válida AAAA-MM-DD`);
  }
  return value;
}

function parseBackfillOptions(name: 'contracts-backfill' | 'winners-backfill', values: Partial<Record<CliOptionName, string>>): CliCommand {
  const from = readOptionalDate(values.from, 'from');
  const to = readOptionalDate(values.to, 'to');
  if (from !== null && to !== null && from > to) {
    throw new CliUsageError('--from deve ser antes de --to');
  }
  const maxMinutes = values['max-minutes'] ? readPositiveInteger(values['max-minutes'], 'max-minutes', MAX_BACKFILL_MINUTES) : null;
  return { name, from, to, maxMinutes };
}

/** Comandos que não precisam do runtime do coletor (URL do banco, conexão e R2): saem antes de criá-lo. */
type CommandWithoutRuntime = Extract<CliCommand, { name: 'winners-probe' | 'federal-probe' | 'sanctions-probe' }>;

function needsNoRuntime(command: CliCommand): command is CommandWithoutRuntime {
  return command.name === 'winners-probe' || command.name === 'federal-probe' || command.name === 'sanctions-probe';
}

/**
 * Sondagem do portal de sanções: lê só a fonte (a chave vem do ambiente do processo, o CPF de uma variável que o próprio
 * usuário nomeia) e imprime o relatório de ESTRUTURA na saída padrão; o andamento vai para a saída de erro. Nunca o banco nem o R2.
 */
async function runSanctionsProbe(command: Extract<CommandWithoutRuntime, { name: 'sanctions-probe' }>): Promise<void> {
  const apiKey = process.env[PORTAL_API_KEY_VARIABLE]?.trim();
  if (!apiKey) {
    throw new CliUsageError(`Defina ${PORTAL_API_KEY_VARIABLE} no ambiente do processo para rodar a sondagem (a chave nunca vai para o relatório).`);
  }
  let cpf: string | null = null;
  if (command.cpfEnv !== null) {
    const digits = (process.env[command.cpfEnv] ?? '').replace(/\D/g, '');
    if (!/^\d{11}$/.test(digits)) {
      throw new CliUsageError(`A variável ${command.cpfEnv} precisa guardar um CPF de 11 dígitos.`);
    }
    cpf = digits;
  }
  const report = await runSanctionProbe(
    {
      apiKey,
      requestIntervalMs: readSanctionRequestInterval(process.env[PORTAL_REQUEST_INTERVAL_VARIABLE]),
      progress: (message) => console.error(message),
    },
    { cnpjs: command.cnpjs, cpf },
  );
  console.log(renderSanctionProbeReport(report));
  // Alguma base sem filtro que não entregou uma lista: a sondagem não serve de base para ligar a consulta.
  if (!report.ok) {
    process.exitCode = 1;
  }
}

/** O ano passado inteiro (a janela da `federal-probe` sem --from e --to): o que a sondagem de 26/10/2026 mediu. */
function lastYearWindow(now: Date): { from: string; to: string } {
  const year = Number(brasiliaDate(now).slice(0, 4)) - 1;
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/**
 * Sondagem do Compras.gov.br: lê só a fonte pública e imprime o relatório (JSON) na saída padrão; o andamento vai
 * para a saída de erro. Só precisa de COMPRASGOV_REQUEST_INTERVAL_MS (opcional), nunca do banco nem do R2.
 */
async function runWithoutRuntime(command: CommandWithoutRuntime): Promise<void> {
  if (command.name === 'sanctions-probe') {
    await runSanctionsProbe(command);
    return;
  }
  const settings = loadComprasGovSettings(process.env);
  const client = new ComprasGovClient({ requestIntervalMs: settings.requestIntervalMs });
  if (command.name === 'federal-probe') {
    const report = await runFederalProbe(
      { client, now: () => new Date(), progress: (message) => console.error(message) },
      {
        agencyCodes: command.agencyCodes,
        sample: command.sample,
        window: command.from !== null && command.to !== null ? { from: command.from, to: command.to } : lastYearWindow(new Date()),
        maxPages: command.maxPages,
      },
    );
    console.log(renderFederalProbeReport(report));
    // Lista de órgãos incompleta ou janela que a fonte não entregou: a sondagem não serve de base para os padrões.
    if (!report.agenciesList.complete || report.totals.windowsIncomplete > 0 || report.agencies.some((agency) => agency.failure !== null)) {
      process.exitCode = 1;
    }
    return;
  }
  if (command.supplier !== null) {
    // Conferência de um fornecedor: o período é o dia, ou de --from a --to (a leitura do comando já os validou).
    const window = { from: command.day ?? command.from ?? '', to: command.day ?? command.to ?? '' };
    const check = await runSupplierCheck(
      { client, now: () => new Date(), progress: (message) => console.error(message) },
      { cnpj: command.supplier, window, ...(command.maxPages !== null ? { maxPages: command.maxPages } : {}) },
    );
    console.log(renderSupplierCheck(check));
    if (check.stoppedBy === 'error' || check.stoppedBy === 'rateLimit') {
      process.exitCode = 1;
    }
    return;
  }
  const report = await runResultProbe(
    { client, now: () => new Date(), requestIntervalMs: settings.requestIntervalMs, progress: (message) => console.error(message) },
    { ...(command.day !== null ? { day: command.day } : {}), ...(command.maxPages !== null ? { maxPages: command.maxPages } : {}) },
  );
  console.log(renderProbeReport(report));
  if (report.structure['endpointOk'] !== true) {
    process.exitCode = 1;
  }
}

async function runCommand(context: CollectorContext, command: Exclude<CliCommand, CommandWithoutRuntime>): Promise<RunOutcome | null> {
  switch (command.name) {
    case 'sweep':
      await runSupervisedSweep(context, process.env, Infinity);
      return null;
    case 'incremental':
      return runIncremental(context);
    case 'notices-repair':
      return runIncremental(context, { historicalWindow: { from: command.from, to: command.to } });
    case 'municipal-history':
      return runMunicipalHistory(context, command.window, command.dataset);
    case 'municipal-records-import':
      return runMunicipalRecordsImport(context, command.input, command.maxMinutes);
    case 'local-recovery': {
      const year = Number(brasiliaDate(context.now()).slice(0, 4));
      const historyWindows = command.pilotSphere ? [] : [...new Map([
        ...(context.config.municipalHistory ?? []),
        ...municipalHistoryWindows(command.sources, year),
      ].map((window) => [municipalWindowKey(window), window])).values()];
      const complete = await runLocalRecovery(context, {
        window: { from: command.from, to: command.to },
        apply: command.apply,
        maxMinutes: command.maxMinutes,
        pilotSphere: command.pilotSphere,
        historyWindows,
      });
      if (!complete) process.exitCode = 1;
      return null;
    }
    case 'deadline-reminders':
      return runDeadlineReminders(context);
    case 'cleanup':
      return runCleanup();
    case 'reprocess-notifications':
      return runReprocessNotifications(context, command.since);
    case 'collect':
      return runManualCollect(context, command);
    case 'contracts-daily':
      return runContractsDaily(context);
    case 'contracts-repair':
      return runContractsDaily(context, { repairWindow: { from: command.from, to: command.to } });
    case 'notices-payload-export':
      return runNoticesPayloadExport(context);
    case 'contract-reminders':
      return runContractReminders(context);
    case 'contracts-backfill':
      return runContractsBackfill(context, {
        ...(command.from !== null ? { from: command.from } : {}),
        ...(command.to !== null ? { to: command.to } : {}),
        ...(command.maxMinutes !== null ? { maxMinutes: command.maxMinutes } : {}),
      });
    case 'winners-daily':
      return runResultsDaily(context);
    case 'winners-backfill':
      // Com --from ou --to é reparo: relê a faixa inteira, mesmo os dias já marcados.
      return runResultsBackfill(context, {
        ...(command.from !== null ? { from: command.from } : {}),
        ...(command.to !== null ? { to: command.to } : {}),
        ...(command.maxMinutes !== null ? { maxMinutes: command.maxMinutes } : {}),
      });
    case 'federal-load':
      return runFederalLoad(context, {
        ...(command.agencyCode !== null ? { agencyCode: command.agencyCode } : {}),
        ...(command.from !== null ? { from: command.from } : {}),
        ...(command.maxMinutes !== null ? { maxMinutes: command.maxMinutes } : {}),
      });
    case 'federal-cycle':
      return runFederalCycle(context, {
        ...(command.agencyCode !== null ? { agencyCode: command.agencyCode } : {}),
        ...(command.maxMinutes !== null ? { maxMinutes: command.maxMinutes } : {}),
      });
    case 'winners-lookup': {
      const report = await runWinnersLookup(context, command.cnpj, command.limit ?? DEFAULT_LOOKUP_LIMIT);
      console.log(JSON.stringify(report, null, 2));
      return null;
    }
    case 'status': {
      const status = await readStatus(context);
      console.log(JSON.stringify(status, null, 2));
      return null;
    }
  }
}

async function main(): Promise<void> {
  loadEnvironment();

  const command = parseCliArgs(process.argv.slice(2));
  if (needsNoRuntime(command)) {
    await runWithoutRuntime(command);
    return;
  }

  const { context, close } = createCollectorRuntime(process.env);
  context.logger.info('Coletor de licitações', { command: command.name, database: databaseHost(context.config.databaseUrl) });

  try {
    const outcome = await runCommand(context, command);
    if (outcome && (
      (!outcome.skipped && outcome.status === 'FALHA') ||
      ((command.name === 'incremental' || command.name === 'notices-repair') && !noticeDailyWindowCompleted(outcome)) ||
      (command.name === 'municipal-history' && (outcome.skipped || outcome.details['completed'] !== true)) ||
      (command.name === 'municipal-records-import' && (outcome.skipped || outcome.status !== 'SUCESSO')) ||
      ((command.name === 'contracts-daily' || command.name === 'contracts-repair') && !contractDailyWindowCompleted(outcome))
    )) {
      process.exitCode = 1;
    }
    // Fonte fora do ar: a fila adia a tarefa sem gastar tentativa e põe a fonte em espera.
    if (command.name === 'municipal-history' && outcome && !outcome.skipped && stoppedBySourceOutage(outcome.details)) {
      process.exitCode = SOURCE_UNAVAILABLE_EXIT_CODE;
    }
    if (deferredByBusyLock(command.name, outcome)) {
      process.exitCode = DEFERRED_EXIT_CODE;
    }
    // A exportação pedida à mão que não pôde rodar (sem R2 ou depois da 0088) não é sucesso.
    if (outcome?.skipped && command.name === 'notices-payload-export') {
      process.exitCode = 1;
    }
  } finally {
    await close();
  }
}

/**
 * Histórico municipal que pegou a trava ocupada: os contratos do PNCP (PNCP_CONTRATOS) rodam ao lado dos TCEs, então a
 * parte de contratos de um TCE pode esbarrar na trava deles. Sai com 75 para a fila adiar sem gastar tentativa.
 */
export function deferredByBusyLock(commandName: CliCommand['name'], outcome: RunOutcome | null | undefined): boolean {
  return commandName === 'municipal-history' && outcome?.skipped === true && outcome.reason === COLLECTOR_LOCK_BUSY;
}

if (require.main === module) {
  main().catch((error: unknown) => {
    if (error instanceof CliUsageError || error instanceof CollectorConfigError) {
      console.error(error.message);
    } else {
      console.error(JSON.stringify({ level: 'error', time: new Date().toISOString(), msg: 'O coletor parou com erro', error: errorMessage(error) }));
    }
    process.exitCode = 1;
  });
}
