import { SYSTEM_DOCUMENT_TYPES, type DocumentTypeDefinition } from '../domains';
import type { TendersDb } from '../collector/database';
import { tenderDocumentTypes } from '../db/schema';

// Tipos dos testes: os tipos padrão do sistema (como em toda conta) e tipos livres que imitam os códigos usados antes da
// migration 0031, cada um com o grupo da conta. Nenhum tipo livre repete o nome de um tipo padrão (o nome é único por conta).
const type = (id: string, name: string, page: DocumentTypeDefinition['page'], group: DocumentTypeDefinition['group'] = 'EMPRESA') =>
  ({ id, name, page, group, system: false, archived: false }) satisfies DocumentTypeDefinition;

export const TEST_DOCUMENT_TYPES: readonly DocumentTypeDefinition[] = [
  ...SYSTEM_DOCUMENT_TYPES,
  type('PROPOSTA_COMERCIAL', 'Proposta comercial', 'proposta'),
  type('ORCAMENTO', 'Orçamento', 'orcamento'),
  type('DECLARACAO', 'Declaração', 'declaracoes'),
  type('DECLARACAO_ME_EPP', 'Declaração de ME/EPP', 'declaracoes'),
  type('DECLARACAO_UNIFICADA', 'Declaração unificada', 'declaracoes'),
  type('DECLARACAO_HABILITACAO', 'Declaração de cumprimento dos requisitos de habilitação', 'declaracoes'),
  type('DECLARACAO_CONJUNTA', 'Declaração conjunta', 'declaracoes'),
  type('DECLARACAO_ISENCAO', 'Declaração de isenção tributária', 'declaracoes'),
  type('CREDENCIAMENTO', 'Credenciamento', 'declaracoes'),
  type('CERTIDAO_FEDERAL', 'Certidão de Regularidade Fiscal Federal', 'habilitacao', 'CERTIDOES'),
  type('CERTIDAO_ESTADUAL', 'Certidão de Regularidade Fiscal Estadual', 'habilitacao', 'CERTIDOES'),
  type('CERTIDAO_MUNICIPAL', 'Certidão de Regularidade Fiscal Municipal', 'habilitacao', 'CERTIDOES'),
  type('CERTIDAO_FGTS', 'Certificado de Regularidade do FGTS', 'habilitacao', 'CERTIDOES'),
  type('CERTIDAO_TRABALHISTA', 'Certidão Negativa de Débitos Trabalhistas', 'habilitacao', 'CERTIDOES'),
  type('CERTIDAO_FALENCIA', 'Certidão Negativa de Falência', 'habilitacao', 'CERTIDOES'),
  type('BALANCO_PATRIMONIAL', 'Balanço patrimonial consolidado', 'habilitacao', 'CONTABEIS'),
  type('DRE', 'Demonstração do Resultado do Exercício', 'habilitacao', 'CONTABEIS'),
  type('CPF_SOCIO', 'CPF do sócio', 'habilitacao'),
  type('CONTRATO_ATESTADO', 'Contrato da própria empresa', 'habilitacao'),
  type('REGISTRO_CONSELHO', 'Registro no conselho profissional', 'habilitacao', 'CERTIDOES'),
  type('OUTRO_EMPRESA', 'Outro documento da empresa', 'habilitacao'),
  type('DOCUMENTO_IDENTIDADE', 'Documento de identidade', 'habilitacao', 'PESSOAIS'),
  type('OUTRO_PESSOA', 'Outro documento da pessoa', 'habilitacao', 'PESSOAIS'),
];

export function testDocumentType(id: string): DocumentTypeDefinition {
  const found = TEST_DOCUMENT_TYPES.find((entry) => entry.id === id);
  if (!found) throw new Error('Tipo de teste desconhecido: ' + id);
  return found;
}

/** Grava os tipos de teste na conta (testes de banco). */
export async function seedTestDocumentTypes(db: TendersDb, accountId: number): Promise<void> {
  await db.insert(tenderDocumentTypes)
    .values(TEST_DOCUMENT_TYPES.map(({ archived: _archived, ...entry }) => ({ ...entry, accountId })))
    .onConflictDoNothing();
}
