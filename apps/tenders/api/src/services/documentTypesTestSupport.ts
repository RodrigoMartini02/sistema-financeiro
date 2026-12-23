import type { DocumentTypeDefinition } from '../domains';
import type { TendersDb } from '../collector/database';
import { tenderDocumentTypes } from '../db/schema';

// Tipos de exemplo dos testes: imitam os códigos usados antes da migration 0031, cada um com os atributos da conta.
const base = {
  owner: 'EMPRESA', validityRequired: false, defaultValidityDays: null, latestOnly: false, accountingYear: false,
  linksContract: false, issuerUrl: null, archived: false,
} as const;
const type = (id: string, name: string, page: DocumentTypeDefinition['page'], extra: Partial<DocumentTypeDefinition> = {}) =>
  ({ ...base, id, name, page, ...extra }) satisfies DocumentTypeDefinition;
const certificate = { validityRequired: true, defaultValidityDays: 90, latestOnly: true } as const;

export const TEST_DOCUMENT_TYPES: readonly DocumentTypeDefinition[] = [
  type('PROPOSTA_COMERCIAL', 'Proposta comercial', 'proposta'),
  type('ORCAMENTO', 'Orçamento', 'orcamento'),
  type('DECLARACAO', 'Declaração', 'declaracoes'),
  type('DECLARACAO_ME_EPP', 'Declaração de ME/EPP', 'declaracoes'),
  type('DECLARACAO_UNIFICADA', 'Declaração unificada', 'declaracoes'),
  type('DECLARACAO_HABILITACAO', 'Declaração de cumprimento dos requisitos de habilitação', 'declaracoes'),
  type('DECLARACAO_CONJUNTA', 'Declaração conjunta', 'declaracoes'),
  type('DECLARACAO_ISENCAO', 'Declaração de isenção tributária', 'declaracoes'),
  type('CREDENCIAMENTO', 'Credenciamento', 'declaracoes'),
  type('CERTIDAO_FEDERAL', 'Certidão de Regularidade Fiscal Federal', 'habilitacao', { ...certificate, defaultValidityDays: 180 }),
  type('CERTIDAO_ESTADUAL', 'Certidão de Regularidade Fiscal Estadual', 'habilitacao', certificate),
  type('CERTIDAO_MUNICIPAL', 'Certidão de Regularidade Fiscal Municipal', 'habilitacao', certificate),
  type('CERTIDAO_FGTS', 'Certificado de Regularidade do FGTS', 'habilitacao', { ...certificate, defaultValidityDays: 30 }),
  type('CERTIDAO_TRABALHISTA', 'Certidão Negativa de Débitos Trabalhistas', 'habilitacao', { ...certificate, defaultValidityDays: 180 }),
  type('CERTIDAO_FALENCIA', 'Certidão Negativa de Falência', 'habilitacao', certificate),
  type('CARTAO_CNPJ', 'Cartão CNPJ', 'habilitacao', { latestOnly: true }),
  type('CONTRATO_SOCIAL', 'Contrato social', 'habilitacao', { latestOnly: true }),
  type('BALANCO_PATRIMONIAL', 'Balanço patrimonial', 'habilitacao', { accountingYear: true }),
  type('DRE', 'Demonstração do Resultado do Exercício', 'habilitacao', { accountingYear: true }),
  type('CPF_SOCIO', 'CPF do sócio', 'habilitacao'),
  type('ATESTADO_CAPACIDADE', 'Atestado de Capacidade Técnica', 'habilitacao', { linksContract: true }),
  type('CONTRATO_ATESTADO', 'Contrato da própria empresa', 'habilitacao'),
  type('REGISTRO_CONSELHO', 'Registro no conselho profissional', 'habilitacao', { ...certificate, defaultValidityDays: 365 }),
  type('OUTRO_EMPRESA', 'Outro documento da empresa', 'habilitacao'),
  type('DOCUMENTO_IDENTIDADE', 'Documento pessoal', 'habilitacao', { owner: 'PESSOA', latestOnly: true }),
  type('PROCURACAO', 'Procuração', 'habilitacao', { owner: 'PESSOA' }),
  type('OUTRO_PESSOA', 'Outro documento da pessoa', 'habilitacao', { owner: 'PESSOA' }),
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
