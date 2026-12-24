import type { Pool } from 'pg';
import type { TenderCoverage } from '../config/coverage';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { TendersDb } from '../collector/database';
import type { ContractStoreAccess } from '../contractStore/reader';
import * as tendersTables from '../db/schema';
import type { ObjectStorage } from '../objectStorage';
import { readTendersAuthConfig, type TendersAuthConfig } from '../services/authTokens';
import { createBrasilApiCompanySource, type CompanyLookupSource } from '../services/companyLookup';
import { createGoogleProfileReader, type GoogleProfileReader } from '../services/googleAuth';
import { createPncpDetailSource, type PncpDetailSource } from '../services/pncpDetails';
import { createProfileEmailChangeSender, createRecoveryEmailSender, type ProfileEmailChangeSender, type RecoveryEmailSender } from '../services/recoveryEmail';

/**
 * O que as rotas do módulo usam; os testes trocam o banco (transação desfeita),
 * o PNCP (simulado), a consulta do CNPJ (simulada) e o armazém de contratos (um armazém de exemplo).
 */
export interface TendersApiDeps {
  db: TendersDb;
  coverage?: TenderCoverage;
  pncpDetails: PncpDetailSource;
  pncpLiveFetch?: typeof fetch;
  proposalOfficialFetch?: typeof fetch;
  proposalProviderFetch?: typeof fetch;
  /** A consulta cadastral do CNPJ do perfil da empresa. */
  companyLookup: CompanyLookupSource;
  /** Os contratos, no R2 (contractStore): consulta e se há cópia pronta. */
  contractStore: ContractStoreAccess;
  /** O R2 dos arquivos dos usuários (foto de perfil); null sem as variáveis `R2_*`: o envio de foto fica indisponível. */
  userFiles: ObjectStorage | null;
  now: () => Date;
  /**
   * Bloqueio por documento obrigatório pendente (task F). Ligado se ausente; os testes de rota que não tratam dos
   * obrigatórios o desligam para não precisar anexá-los em cada conta de teste.
   */
  requiredDocumentsGate?: boolean;
}

/**
 * No servidor: o pool do app (fuso de Brasília e datas como texto), o PNCP e a consulta do CNPJ de verdade, o armazém
 * do Web Service e o R2 dos arquivos dos usuários.
 */
export function tendersApiDepsFromPool(
  pool: Pool,
  contractStore: ContractStoreAccess,
  userFiles: ObjectStorage | null,
): TendersApiDeps {
  return {
    db: drizzle(pool, { schema: tendersTables }),
    pncpDetails: createPncpDetailSource(),
    pncpLiveFetch: fetch,
    companyLookup: createBrasilApiCompanySource(),
    contractStore,
    userFiles,
    now: () => new Date(),
  };
}

/**
 * O que o acesso (login, cadastro, recuperação de senha, Google) usa: o banco do módulo, o segredo do token e os
 * serviços externos, que os testes trocam por versões simuladas.
 */
export interface TendersAuthDeps {
  db: TendersDb;
  config: TendersAuthConfig;
  now: () => Date;
  sendRecoveryEmail: RecoveryEmailSender;
  sendProfileEmailChange?: ProfileEmailChangeSender;
  readGoogleProfile: GoogleProfileReader;
}

/** No servidor: segredo e validade do ambiente, EmailJS e Google de verdade. Sem TENDERS_JWT_SECRET o servidor não sobe. */
export function tendersAuthDepsFromEnv(db: TendersDb, env: NodeJS.ProcessEnv): TendersAuthDeps {
  return {
    db,
    config: readTendersAuthConfig(env),
    now: () => new Date(),
    sendRecoveryEmail: createRecoveryEmailSender(env),
    ...(env['EMAILJS_SERVICE_ID'] && env['EMAILJS_USER_ID'] && env['EMAILJS_PROFILE_EMAIL_TEMPLATE_ID']
      ? { sendProfileEmailChange: createProfileEmailChangeSender(env) }
      : {}),
    readGoogleProfile: createGoogleProfileReader(env),
  };
}
