// Limpeza dos dados de teste de documentos, depois da migration 0031 (tipos de documento por conta).
//
// Apaga, por conta (ou só a de --conta):
//   - preparações de edital e seus vínculos (a tela Preparar licitação saiu; o painel de exigências recria do zero);
//   - vínculos de propostas com arquivos do acervo;
//   - modelos e documentos do editor, com todas as revisões (guardavam os códigos da lista fixa). Papéis timbrados e
//     configurações do editor ficam;
//   - arquivos do acervo (documentos da empresa e das pessoas) e, por cascata, vínculos de atestados e avisos de vencimento;
//   - tipos que a migration criou a partir de códigos antigos (nome igual ao código), fora os quatro exemplos;
//   - nas propostas, as exigências de tipos que não existem mais na conta.
// Pessoas, exercícios contábeis, propostas, análises de IA e orçamentos ficam.
//
//   sem --executar      só lê: mostra o que seria apagado em cada conta. Nada é gravado.
//   --executar          apaga numa transação e, depois do COMMIT, remove do R2 os arquivos apagados.
//   --manter-arquivos   com --executar, apaga no banco mesmo sem R2 configurado (os objetos ficam órfãos no R2).
//
// Sempre com --banco local ou producao (mesma régua do scripts/migrations.ts); --conta ID limita a uma conta.
// Produção exige --confirmo, com o ok do usuário. O script não decide quando rodar.
//   npm --prefix apps/tenders/api run documentos:limpar-teste -- --banco local
//   npm --prefix apps/tenders/api run documentos:limpar-teste -- --banco local --executar
import { Client } from 'pg';
import { createCollectorLogger } from '../src/collector/logger';
import { createUserFilesStorageFromEnv } from '../src/objectStorage';
import { DATABASE_NAMES, resolveDatabase, type DatabaseName } from '../src/utils/migrationProjects';
import { MigrationRefusal } from '../src/utils/migrationStatus';
import { readEnvironment } from './migrations';

/** Os exemplos que a migration 0031 cria em cada conta: nunca são apagados aqui. */
const SEED_TYPES = ['PROPOSTA_COMERCIAL', 'CERTIDAO_FEDERAL', 'DECLARACAO_ME_EPP', 'ORCAMENTO'];

interface Args {
  database: DatabaseName;
  accountId: number | null;
  execute: boolean;
  keepFiles: boolean;
  confirmed: boolean;
}

const USAGE = 'Uso: --banco local|producao [--conta ID] [--executar [--manter-arquivos]] (produção grava só com --confirmo).';

export function readArgs(argv: string[]): Args {
  const flags = ['--executar', '--manter-arquivos', '--confirmo'];
  const valueFlags = ['--banco', '--conta'];
  const values = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (flags.includes(arg)) continue;
    const value = argv[index + 1];
    if (!valueFlags.includes(arg) || !value || value.startsWith('--') || values.has(arg)) {
      throw new MigrationRefusal(`Opção inválida ou sem valor: ${arg}. ${USAGE}`);
    }
    values.set(arg, value);
    index += 1;
  }
  const database = values.get('--banco');
  if (!DATABASE_NAMES.includes(database as DatabaseName)) throw new MigrationRefusal(`Informe --banco local ou --banco producao. ${USAGE}`);
  const account = values.get('--conta');
  if (account !== undefined && !/^[1-9]\d{0,9}$/.test(account)) throw new MigrationRefusal(`Conta inválida: ${account}. ${USAGE}`);
  const execute = argv.includes('--executar');
  const keepFiles = argv.includes('--manter-arquivos');
  if (keepFiles && !execute) throw new MigrationRefusal(`--manter-arquivos só vale com --executar. ${USAGE}`);
  return {
    database: database as DatabaseName, accountId: account === undefined ? null : Number(account),
    execute, keepFiles, confirmed: argv.includes('--confirmo'),
  };
}

// $1 é a conta (ou null para todas). Cada consulta conta ou apaga só dentro desse recorte.
const SCOPE = '($1::int IS NULL OR conta_id = $1::int)';
const LEGACY_TYPES = `${SCOPE} AND nome = codigo AND codigo <> ALL($2::text[])`;

const COUNTS = `
  SELECT c.conta_id,
    (SELECT count(*) FROM licitacoes.preparacao p WHERE p.conta_id = c.conta_id) AS preparacoes,
    (SELECT count(*) FROM licitacoes.proposta_rascunho_documento v WHERE v.conta_id = c.conta_id) AS vinculos_proposta,
    (SELECT count(*) FROM licitacoes.documento_editor e WHERE e.conta_id = c.conta_id AND e.tipo = 'template') AS modelos,
    (SELECT count(*) FROM licitacoes.documento_editor e WHERE e.conta_id = c.conta_id AND e.tipo = 'document') AS documentos_editor,
    (SELECT count(*) FROM licitacoes.documento d WHERE d.conta_id = c.conta_id) AS arquivos_acervo,
    (SELECT count(*) FROM licitacoes.tipo_documento t WHERE t.conta_id = c.conta_id AND t.nome = t.codigo
      AND t.codigo <> ALL($2::text[])) AS tipos_antigos
  FROM (
    SELECT conta_id FROM licitacoes.documento WHERE ${SCOPE}
    UNION SELECT conta_id FROM licitacoes.documento_editor WHERE ${SCOPE} AND tipo IN ('template', 'document')
    UNION SELECT conta_id FROM licitacoes.preparacao WHERE ${SCOPE}
    UNION SELECT conta_id FROM licitacoes.tipo_documento WHERE ${LEGACY_TYPES}
  ) c
  ORDER BY c.conta_id`;

// Os objetos do R2: arquivos do acervo e PDFs emitidos no editor (o PDF registrado no acervo usa a mesma chave).
const FILE_KEYS = `
  SELECT arquivo_chave AS chave FROM licitacoes.documento WHERE ${SCOPE}
  UNION
  SELECT 'editor/' || conta_id || '/pdf/' || arquivo_pdf FROM licitacoes.documento_editor
  WHERE ${SCOPE} AND tipo IN ('template', 'document') AND arquivo_pdf IS NOT NULL`;

// `seeds`: a consulta também usa $2 (os exemplos que nunca saem). O pg recusa parâmetro que a consulta não usa.
const DELETES: Array<[label: string, sql: string, seeds?: true]> = [
  ['vínculos da preparação', `DELETE FROM licitacoes.preparacao_documento WHERE ${SCOPE}`],
  ['preparações', `DELETE FROM licitacoes.preparacao WHERE ${SCOPE}`],
  ['vínculos de propostas com o acervo', `DELETE FROM licitacoes.proposta_rascunho_documento WHERE ${SCOPE}`],
  ['modelos e documentos do editor (todas as revisões)',
    `DELETE FROM licitacoes.documento_editor WHERE ${SCOPE} AND tipo IN ('template', 'document')`],
  ['arquivos do acervo', `DELETE FROM licitacoes.documento WHERE ${SCOPE}`],
  ['tipos criados de códigos antigos', `DELETE FROM licitacoes.tipo_documento t WHERE ${LEGACY_TYPES}
    AND NOT EXISTS (SELECT 1 FROM licitacoes.documento d WHERE d.conta_id = t.conta_id AND d.tipo = t.codigo)`, true],
  ['propostas com exigências de tipos que saíram', `UPDATE licitacoes.proposta_rascunho p SET exigencias = COALESCE((
      SELECT jsonb_agg(e) FROM jsonb_array_elements(p.exigencias) e
      WHERE EXISTS (SELECT 1 FROM licitacoes.tipo_documento t
        WHERE t.conta_id = p.conta_id AND t.codigo = e->>'type' AND t.arquivado_em IS NULL)), '[]'::jsonb)
    WHERE ${SCOPE} AND jsonb_array_length(p.exigencias) > 0
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(p.exigencias) e WHERE NOT EXISTS (
        SELECT 1 FROM licitacoes.tipo_documento t
        WHERE t.conta_id = p.conta_id AND t.codigo = e->>'type' AND t.arquivado_em IS NULL))`],
];

async function main(): Promise<void> {
  const args = readArgs(process.argv.slice(2));
  if (args.execute && args.database === 'producao' && !args.confirmed) {
    throw new MigrationRefusal('Apagar na produção exige --confirmo, com o ok do usuário.');
  }
  const env = readEnvironment('tenders', args.database);
  const resolved = resolveDatabase('tenders', args.database, env);
  const storage = args.execute && !args.keepFiles
    ? createUserFilesStorageFromEnv(env as NodeJS.ProcessEnv, createCollectorLogger('warn'))
    : null;
  const client = new Client({ connectionString: resolved.url, ...(resolved.ssl ? { ssl: { rejectUnauthorized: false } } : {}) });
  const account = [args.accountId];
  const withSeeds = [args.accountId, SEED_TYPES];
  let keys: string[] = [];
  await client.connect();
  try {
    await client.query(args.execute ? 'BEGIN' : 'BEGIN TRANSACTION READ ONLY');
    const ready = await client.query<{ ok: boolean }>(`SELECT to_regclass('licitacoes.tipo_documento') IS NOT NULL AS ok`);
    if (ready.rows[0]?.ok !== true) throw new MigrationRefusal('A migration 0031 (tipos de documento) ainda não foi aplicada neste banco.');

    const counts = await client.query(COUNTS, withSeeds);
    keys = (await client.query<{ chave: string }>(FILE_KEYS, account)).rows.map(({ chave }) => chave);
    console.log(`Banco ${args.database}${args.accountId ? ` · conta ${args.accountId}` : ' · todas as contas'}`);
    if (!counts.rows.length) console.log('Nada a limpar.');
    else console.table(counts.rows);
    console.log(`Arquivos no R2: ${keys.length}`);

    if (!args.execute) {
      await client.query('ROLLBACK');
      console.log('Só leitura: nada foi apagado. Repita com --executar para limpar.');
      return;
    }
    if (keys.length && !storage && !args.keepFiles) {
      throw new MigrationRefusal('R2 não configurado: os arquivos ficariam órfãos. Configure as variáveis R2_* ou use --manter-arquivos.');
    }
    for (const [label, sql, seeds] of DELETES) {
      const result = await client.query(sql, seeds ? withSeeds : account);
      console.log(`${label}: ${result.rowCount ?? 0}`);
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      console.error('Não foi possível confirmar o rollback da limpeza.');
    }
    throw error;
  } finally {
    await client.end();
  }

  // Depois do COMMIT: um objeto que falhar fica órfão no R2, mas o banco já não aponta para ele.
  if (!storage || !keys.length) {
    if (keys.length) console.log(`Arquivos mantidos no R2 (órfãos): ${keys.length}`);
    return;
  }
  let failed = 0;
  for (let index = 0; index < keys.length; index += 20) {
    const results = await Promise.allSettled(keys.slice(index, index + 20).map((key) => storage.deleteObject(key)));
    failed += results.filter(({ status }) => status === 'rejected').length;
  }
  storage.close();
  console.log(`Arquivos removidos do R2: ${keys.length - failed}${failed ? ` · falharam ${failed} (ficam órfãos)` : ''}`);
}

if (require.main === module) main().catch((error: unknown) => {
  if (error instanceof MigrationRefusal) console.error(`Recusado: ${error.message}`);
  else console.error('Erro (nada foi apagado no banco):', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
