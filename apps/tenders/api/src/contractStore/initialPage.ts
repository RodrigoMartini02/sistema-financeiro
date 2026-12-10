import { createHash } from 'node:crypto';
import { z } from 'zod/v4';
import { isContractKey } from './layout';

export const INITIAL_CONTRACT_PAGE_ROWS = 51;
const INITIAL_PAGE_MAX_BYTES = 512 * 1024;

// DECIMAL and DATE arrive as strings from DuckDB.
const textOrNull = z.string().nullable();
const intOrNull = z.number().int().nullable();
export const contractListRowSchema = z.object({
  numero_controle_pncp: z.string().refine(isContractKey),
  objeto: z.string(),
  orgao_cnpj: textOrNull,
  orgao_razao_social: textOrNull,
  uf: textOrNull,
  municipio_nome: textOrNull,
  municipio_ibge: textOrNull,
  categoria_id: intOrNull,
  categoria_nome: textOrNull,
  tipo_contrato_id: intOrNull,
  tipo_contrato_nome: textOrNull,
  fornecedor_nome: textOrNull,
  fornecedor_documento: textOrNull,
  valor_global: textOrNull,
  vigencia_inicio: textOrNull,
  vigencia_fim_original: textOrNull,
  vencimento: textOrNull,
  data_publicacao_pncp: textOrNull,
  ano_contrato: z.number().int(),
  sequencial_contrato: z.number().int(),
});

export type ContractListRow = z.infer<typeof contractListRowSchema>;

const rows = z.array(contractListRowSchema).max(INITIAL_CONTRACT_PAGE_ROWS);
const initialPageSchema = z.object({
  contractsVersion: z.string().regex(/^[0-9a-f]{64}$/),
  spheres: z.object({ M: rows, E: rows, F: rows }),
});

export type ContractInitialPage = z.infer<typeof initialPageSchema>;

/** Publishing winners alone leaves the identity of the contract files intact. */
export function contractFilesVersion(files: readonly { path: string }[]): string {
  return createHash('sha256').update(JSON.stringify(files.map(({ path }) => path).sort())).digest('hex');
}

export function validateInitialPage(value: unknown, contractsVersion: string) {
  if (value === null || typeof value !== 'object') return 'invalid_shape';
  if (Buffer.byteLength(JSON.stringify(value)) > INITIAL_PAGE_MAX_BYTES) return 'too_large';
  const parsed = initialPageSchema.safeParse(value);
  if (!parsed.success) return 'invalid_shape';
  if (parsed.data.contractsVersion !== contractsVersion) return 'files_mismatch';
  return parsed.data;
}

export function initialPageRowCounts(page: ContractInitialPage | undefined): Record<'M' | 'E' | 'F', number> | null {
  if (!page) return null;
  const { M, E, F } = page.spheres;
  return { M: M.length, E: E.length, F: F.length };
}
