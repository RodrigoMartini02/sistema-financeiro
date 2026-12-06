import type { DuckDBConnection } from '@duckdb/node-api';
import { requireCnpjFormat } from '../cnpj';
import { SqlParameters, activeContractCondition, contractCriteriaCondition, type PhrasedContractCriteria } from './criteria';
import { addCalendarDays } from '../collector/dates';
import { MUNICIPAL_SPHERE, sphereForScope, type TenderReadScope } from '../config/coverage';
import { contractCoverageCondition, integerOf, sqlLiteral, textOrNull } from './duckdb';
import { isContractKey } from './layout';

// Consultas do armazém para os concorrentes monitorados (plano .plans/licitacoes-4-concorrentes-monitorados.md): o
// resumo de cada CNPJ como fornecedor e os contratos publicados desde um dia. Leem o conjunto `fornecedor` (ordenado pelo
// CNPJ do fornecedor), com os CNPJs como literais, conferidos antes contra o formato: com literais o DuckDB usa os mínimos
// e máximos dos arquivos e pula os que não têm o CNPJ (com parâmetro, não). As datas entram como parâmetro. Contagens
// saem com `::INTEGER` (nunca BigInt). Rodam numa conexão do leitor (reader.ts); sem cópia pronta, o leitor lança o erro
// que a rota responde como 503.

/** CNPJs por consulta: o aviso diário junta os de todas as contas e os manda em lotes. */
export const COMPETITOR_CNPJS_PER_QUERY = 500;

/** Os CNPJs como literais SQL; um fora do formato lança `InvalidCnpjError` e nenhuma consulta é feita. */
function cnpjLiterals(cnpjs: readonly string[]): string {
  return cnpjs.map((cnpj) => sqlLiteral(requireCnpjFormat(cnpj))).join(', ');
}

/** Os contratos de um concorrente como fornecedor. */
export interface CompetitorContractSummary {
  cnpj: string;
  /** O nome no contrato mais recente; null se nenhum contrato tem nome. */
  name: string | null;
  total: number;
  /** Os vigentes: vencimento de hoje em diante (sem vencimento não conta). */
  active: number;
  expiring90Days: number;
  activeValue: number;
  /** Os publicados de `recentSince` em diante. */
  recent: number;
  /** Data e hora da publicação mais recente, como estão nos arquivos (AAAA-MM-DDTHH:mm:ss, Brasília). */
  lastPublishedAt: string | null;
}

/**
 * O resumo dos CNPJs pedidos, numa consulta só. Só voltam os CNPJs que têm contrato como fornecedor; quem chama
 * completa os outros com zeros. `today` e `recentSince` são dias AAAA-MM-DD de Brasília.
 */
export async function queryCompetitorSummaries(
  connection: DuckDBConnection,
  cnpjs: readonly string[],
  today: string,
  recentSince: string,
  coverage?: TenderReadScope,
): Promise<CompetitorContractSummary[]> {
  if (cnpjs.length === 0) {
    return [];
  }
  const params = new SqlParameters();
  const active = activeContractCondition(today, params);
  const recent = `data_publicacao_pncp >= ${params.add(recentSince)}`;
  const limit = params.add(addCalendarDays(today, 90));
  const result = await connection.runAndReadAll(
    `SELECT fornecedor_documento AS cnpj, count(*)::INTEGER AS total,
            count(*) FILTER (WHERE ${active})::INTEGER AS vigentes,
            count(*) FILTER (WHERE ${active} AND vencimento <= ${limit}::DATE)::INTEGER AS vencendo,
            coalesce(sum(valor_global) FILTER (WHERE ${active}), 0) AS valor_vigente,
            count(*) FILTER (WHERE ${recent})::INTEGER AS recentes,
            max(data_publicacao_pncp) AS ultima,
            arg_max(fornecedor_nome, data_publicacao_pncp) AS nome
       FROM ${sphereForScope(coverage) === MUNICIPAL_SPHERE ? 'contratos' : 'fornecedor'}
      WHERE fornecedor_documento IN (${cnpjLiterals(cnpjs)}) AND ${contractCoverageCondition(coverage)}
      GROUP BY fornecedor_documento`,
    params.values,
  );
  return result.getRowObjectsJson().map((row) => ({
    cnpj: String(row['cnpj']),
    name: textOrNull(row['nome']),
    total: integerOf(row['total']),
    active: integerOf(row['vigentes']),
    expiring90Days: integerOf(row['vencendo']),
    activeValue: Number(row['valor_vigente'] ?? 0),
    recent: integerOf(row['recentes']),
    lastPublishedAt: textOrNull(row['ultima']),
  }));
}

export async function querySuppliers(
  connection: DuckDBConnection,
  filter: { name?: string; criteria?: PhrasedContractCriteria; excluded?: readonly string[] },
  coverage?: TenderReadScope,
): Promise<Array<{ cnpj: string; name: string | null; contracts: number }>> {
  const params = new SqlParameters();
  const condition = filter.criteria ? contractCriteriaCondition(filter.criteria, params)
    : `(contains(lower(fornecedor_nome), lower(${params.add(filter.name ?? '')})) OR fornecedor_documento = ${params.add(filter.name ?? '')})`;
  const notMonitored = filter.excluded?.length ? `AND fornecedor_documento NOT IN (${cnpjLiterals(filter.excluded)})` : '';
  const result = await connection.runAndReadAll(
    `SELECT fornecedor_documento AS cnpj, arg_max(fornecedor_nome, data_publicacao_pncp) AS nome, count(*)::INTEGER AS contratos
       FROM contratos
      WHERE regexp_full_match(fornecedor_documento, '[0-9]{14}') AND ${contractCoverageCondition(coverage)}
        AND (${condition}) ${notMonitored}
      GROUP BY fornecedor_documento ORDER BY contratos DESC, cnpj LIMIT 10`,
    params.values,
  );
  return result.getRowObjectsJson().map((row) => ({
    cnpj: String(row['cnpj']), name: textOrNull(row['nome']), contracts: integerOf(row['contratos']),
  }));
}

export async function queryCompetitorTrends(connection: DuckDBConnection, cnpj: string, since: string, coverage?: TenderReadScope) {
  const result = await connection.runAndReadAll(
    `SELECT grouping(uf) = 0 AS por_uf, uf, substr(data_publicacao_pncp, 1, 7) AS mes, count(*)::INTEGER AS contratos
       FROM ${sphereForScope(coverage) === MUNICIPAL_SPHERE ? 'contratos' : 'fornecedor'}
      WHERE fornecedor_documento IN (${cnpjLiterals([cnpj])}) AND ${contractCoverageCondition(coverage)}
      GROUP BY GROUPING SETS ((uf), (substr(data_publicacao_pncp, 1, 7)))`,
  );
  const rows = result.getRowObjectsJson();
  const byState = rows.filter((row) => row['por_uf'] === true).map((row) => ({
    label: textOrNull(row['uf']) ?? 'Sem UF', count: integerOf(row['contratos']),
  })).sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));
  const byMonth = rows.filter((row) => row['por_uf'] === false && typeof row['mes'] === 'string' && row['mes'] >= since)
    .map((row) => ({ label: String(row['mes']), count: integerOf(row['contratos']) }))
    .sort((left, right) => left.label.localeCompare(right.label));
  return { byState, byMonth };
}

/** Um contrato publicado, o bastante para o aviso. */
export interface PublishedContract {
  /** A chave do contrato (número de controle). */
  controlNumber: string;
  contractObject: string;
  supplierCnpj: string;
  supplierName: string | null;
  agencyName: string | null;
  state: string | null;
  value: number | null;
  /** O dia da publicação (AAAA-MM-DD, Brasília). */
  publishedOn: string;
}

/**
 * Os contratos dos CNPJs pedidos publicados de `sinceDay` (AAAA-MM-DD, Brasília) em diante, por CNPJ e pela publicação.
 * A publicação está nos arquivos como AAAA-MM-DDTHH:mm:ss, então comparar com o dia inclui o dia inteiro.
 */
export async function queryContractsPublishedSince(
  connection: DuckDBConnection,
  cnpjs: readonly string[],
  sinceDay: string,
  coverage?: TenderReadScope,
): Promise<PublishedContract[]> {
  if (cnpjs.length === 0) {
    return [];
  }
  const params = new SqlParameters();
  const since = params.add(sinceDay);
  const result = await connection.runAndReadAll(
    `SELECT numero_controle_pncp AS chave, objeto, fornecedor_documento AS cnpj, fornecedor_nome AS nome,
            orgao_razao_social AS orgao, uf, valor_global, substr(data_publicacao_pncp, 1, 10) AS dia
       FROM ${sphereForScope(coverage) === MUNICIPAL_SPHERE ? 'contratos' : 'fornecedor'}
      WHERE fornecedor_documento IN (${cnpjLiterals(cnpjs)}) AND data_publicacao_pncp >= ${since}
        AND ${contractCoverageCondition(coverage)}
      ORDER BY fornecedor_documento, data_publicacao_pncp, numero_controle_pncp`,
    params.values,
  );
  return result.getRowObjectsJson().flatMap((row) => {
    const controlNumber = String(row['chave']);
    // Só a chave no formato vira link e aviso (como nos avisos de vencimento).
    if (!isContractKey(controlNumber)) {
      return [];
    }
    return [
      {
        controlNumber,
        contractObject: String(row['objeto'] ?? ''),
        supplierCnpj: String(row['cnpj']),
        supplierName: textOrNull(row['nome']),
        agencyName: textOrNull(row['orgao']),
        state: textOrNull(row['uf']),
        value: row['valor_global'] === null || row['valor_global'] === undefined ? null : Number(row['valor_global']),
        publishedOn: String(row['dia']),
      },
    ];
  });
}
