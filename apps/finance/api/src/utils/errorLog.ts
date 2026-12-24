import { DrizzleQueryError } from 'drizzle-orm';

// O que um erro inesperado deixa no log (auditoria /limpar de 24/12/2026). A mensagem do Drizzle traz a consulta com os
// valores gravados (CPF, e-mail, hash de senha) e o `detail` do Postgres repete o valor que violou a restrição: de erro de
// banco ficam só o código, a restrição e a tabela. Os demais (falha de programa, rede, serviço externo) ficam com o nome,
// a mensagem e a pilha, que servem para achar o defeito. Cópia do `utils/errorLog.ts` de Licitações (backends independentes).

const SQLSTATE = /^[0-9A-Z]{5}$/;
const MAX_CAUSE_DEPTH = 4;

interface PostgresErrorFields {
  code?: unknown;
  constraint?: unknown;
  table?: unknown;
  severity?: unknown;
}

function asPostgresError(value: unknown): PostgresErrorFields | null {
  if (typeof value !== 'object' || value === null) return null;
  const fields = value as PostgresErrorFields;
  return typeof fields.code === 'string' && SQLSTATE.test(fields.code) && typeof fields.severity === 'string' ? fields : null;
}

/** O erro, ou algum da cadeia de `cause`, veio do banco (Drizzle ou Postgres). */
function databaseErrorIn(error: unknown): { found: boolean; postgres: PostgresErrorFields | null } {
  let current: unknown = error;
  let found = false;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof current === 'object' && current !== null; depth += 1) {
    const postgres = asPostgresError(current);
    if (postgres) return { found: true, postgres };
    if (current instanceof DrizzleQueryError) found = true;
    current = (current as { cause?: unknown }).cause;
  }
  return { found, postgres: null };
}

export interface ErrorLogDetails {
  name: string;
  message?: string;
  stack?: string;
  code?: string;
  constraint?: string;
  table?: string;
}

export function errorLogDetails(error: unknown): ErrorLogDetails {
  const database = databaseErrorIn(error);
  if (database.found) {
    const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
    return {
      name: 'DatabaseError',
      code: text(database.postgres?.code),
      constraint: text(database.postgres?.constraint),
      table: text(database.postgres?.table),
    };
  }
  if (error instanceof Error) return { name: error.name, message: error.message, stack: error.stack };
  return { name: typeof error };
}
