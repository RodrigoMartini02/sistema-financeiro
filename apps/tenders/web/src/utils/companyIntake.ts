import { onlyDigits } from '@ui/utils/brazilDocuments';
import { isAccountingDocument, isPersonalDocument, partnerNameKey } from '../../../api/src/domains';
import type { CompanyProfile, DocumentTypeInfo, VaultPerson } from '../types';
import { readDocumentDates, type DocumentTextPage } from './certificateDates';

/**
 * O que o texto parece ser (o "tipo de leitura"), com o padrão que procura no nome dos tipos que a conta criou. A leitura
 * só sugere: o tipo do documento é sempre um dos tipos da conta, e sem um tipo compatível a pessoa escolhe ou cria.
 */
const classifications: [kind: string, text: RegExp, typeName: RegExp][] = [
  ['CERTIDAO_TRABALHISTA', /\bCNDT\b|DEBITOS TRABALHISTAS/, /TRABALHIST|\bCNDT\b/],
  ['CERTIDAO_FGTS', /REGULARIDADE DO FGTS|\bCRF[ -]FGTS\b/, /\bFGTS\b|\bCRF\b/],
  ['CERTIDAO_FEDERAL', /TRIBUTARIOS FEDERAIS|DIVIDA ATIVA DA UNIAO|CERTIDAO FEDERAL|CND FEDERAL/, /FEDERA|\bUNIAO\b/],
  ['CERTIDAO_FALENCIA', /CERTIDAO.{0,55}FALENCIA/, /FALENCIA|RECUPERACAO JUDICIAL/],
  ['CERTIDAO_MUNICIPAL', /(?:DEBITOS|TRIBUTOS|CERTIDAO|CND).{0,48}MUNICIPA|PREFEITURA.{0,100}CERTIDAO/, /MUNICIPA/],
  ['CERTIDAO_ESTADUAL', /(?:DEBITOS|TRIBUTOS|CERTIDAO|CND).{0,48}ESTADUA|FAZENDA ESTADUAL|ESTADO DE .{1,90}CERTIDAO NEGATIVA/, /ESTADUA/],
  ['CARTAO_CNPJ', /COMPROVANTE DE INSCRICAO E DE SITUACAO CADASTRAL|CARTAO (?:DO )?CNPJ/, /CNPJ|SITUACAO CADASTRAL/],
  ['ATESTADO_CAPACIDADE', /ATESTADO (?:DE )?CAPACIDADE TECNICA/, /ATESTADO/],
  ['BALANCO_PATRIMONIAL', /BALANCO PATRIMONIAL/, /BALANCO/],
  ['DRE', /DEMONSTRACAO (?:DO|DE) RESULTADO DO EXERCICIO/, /\bDRE\b|RESULTADO DO EXERCICIO/],
  ['CONTRATO_SOCIAL', /CONSOLIDACAO (?:DO )?CONTRATO SOCIAL|CONTRATO SOCIAL CONSOLIDADO|ALTERACAO (?:DO )?CONTRAT|CONTRATO SOCIAL|CONSTITUICAO DE SOCIEDADE/,
    /CONTRATO SOCIAL|ALTERACAO CONTRATUAL|ESTATUTO|ATO CONSTITUTIVO/],
  ['PROCURACAO', /\bPROCURACAO\b/, /PROCURACAO/],
  ['DOCUMENTO_IDENTIDADE', /CARTEIRA (?:NACIONAL DE HABILITACAO|DE IDENTIDADE)|REGISTRO GERAL|\bCNH\b|^RG\b/, /IDENTIDADE|IDENTIFICACAO|\bRG\b|\bCNH\b/],
];

const personalKinds = new Set(['PROCURACAO', 'DOCUMENTO_IDENTIDADE']);
const accountingKinds = new Set(['BALANCO_PATRIMONIAL', 'DRE']);

/** O tipo de leitura de um tipo da conta, pelo nome (ex.: "CND Federal" lê como certidão federal); senão, leitura genérica. */
export function readingKind(type: Pick<DocumentTypeInfo, 'name'> | undefined): string {
  if (!type) return '';
  const name = partnerNameKey(type.name);
  return classifications.find(([, , pattern]) => pattern.test(name))?.[0] ?? '';
}

/** O tipo da conta para o que a leitura achou: pelo padrão do nome ou, sem padrão, pelo nome do tipo escrito no texto. */
function matchAccountType(kind: string | undefined, text: string, types: readonly DocumentTypeInfo[]) {
  const usable = types.filter(type => !type.archived && type.page !== 'orcamento');
  const pattern = classifications.find(([id]) => id === kind)?.[2];
  if (pattern) {
    const found = usable.find(type => pattern.test(partnerNameKey(type.name)));
    if (found) return found;
  }
  return usable.find(type => {
    const name = partnerNameKey(type.name);
    return name.length >= 6 && text.includes(name);
  });
}

function extractSummary(type: string, text: string) {
  const parts: string[] = [];
  function add(label: string, expression: RegExp) {
    const value = expression.exec(text)?.[1]?.trim().replace(/[.,;]+$/, '');
    if (value) parts.push(label + ' ' + value);
  }
  if (type === 'CONTRATO_SOCIAL') {
    add('NIRE', /\bNIRE\D{0,14}([\d.-]{9,18})/);
    add('Registro', /(?:REGISTRAD[OA] EM|DATA DE REGISTRO)[: ]+(\d{2}\/\d{2}\/\d{4})/);
    add('Capital', /CAPITAL SOCIAL.{0,65}?R\$\s*([\d.,]+)/);
    add('Objeto', /OBJETO SOCIAL(?: DA SOCIEDADE)?(?: E| SERA| CONSISTE EM)?[: ]+(.{6,172}?)(?=\. |CLAUSULA|$)/);
    add('Administração', /ADMINISTRACAO (?:DA SOCIEDADE )?(.{8,180}?)(?=\. |CLAUSULA|$)/);
    add('Poderes', /PODERES (?:PARA )?(.{5,145}?)(?=\. |CLAUSULA|$)/);
    for (const part of text.matchAll(/(?:^|[.;]\s+)([A-Z ]{6,65}?)\s*(?:[,–-]\s*)?([\d.]+)\s+(?:QUOTAS|COTAS)\b/g)) {
      if (parts.length < 14) parts.push(part[1].trim() + ' · ' + part[2] + ' quotas');
    }
  } else if (type === 'ATESTADO_CAPACIDADE') {
    add('Contratante', /CONTRATANTE[: ]+(.{3,95}?)(?= CNPJ|,|;|\. |$)/);
    add('Objeto', /OBJETO(?: DO CONTRATO)?[: ]+(.{4,150}?)(?=\. |;|$)/);
    add('Serviços', /SERVICOS (?:PRESTADOS|EXECUTADOS|DE)[: ]+(.{4,140}?)(?=\. |;|$)/);
  } else if (accountingKinds.has(type)) {
    for (const label of ['ATIVO TOTAL', 'ATIVO CIRCULANTE', 'PASSIVO CIRCULANTE', 'PATRIMONIO LIQUIDO', 'RECEITA LIQUIDA', 'LUCRO LIQUIDO']) {
      add(label, new RegExp(label + '[: ]+(?:R\\$ *)?([\\d.,-]+)'));
    }
  }
  return parts;
}

export function analyzeCompanyFile(fileName: string, pages: DocumentTextPage[],
  company: Pick<CompanyProfile, 'document' | 'legalName'>, people: Pick<VaultPerson, 'id' | 'cpf' | 'name'>[],
  types: readonly DocumentTypeInfo[] = []) {
  const text = partnerNameKey(pages.map(page => page.text).join(' '));
  const name = partnerNameKey(fileName).replace(/[_-]/g, ' ');
  const classify = (value: string) => classifications.find(([, expression]) => expression.test(value))?.[0];
  const kind = classify(text) ?? classify(name) ?? '';
  const entry = matchAccountType(kind, text + ' ' + name, types);
  const type = entry?.id ?? '';
  const cnpjs = new Set(Array.from(text.matchAll(/\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}\b/g), m => onlyDigits(m[0])));
  const cpfs = new Set(Array.from(text.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g), m => onlyDigits(m[0])));
  const matched = people.filter(p => cpfs.has(p.cpf) && text.includes(partnerNameKey(p.name)));
  const personId = matched.length === 1 ? String(matched[0].id) : '';
  const dates = readDocumentDates(kind, pages, company.document);
  const summary = extractSummary(kind, text);
  const exercise = /\b(?:EXERCICIO|ENCERRADO EM|BALANCO PATRIMONIAL)[^\d]{0,40}(?:\d\d\/\d\d\/)?((?:19|20)\d{2})\b/.exec(text)?.[1] ?? '';
  const differentCompany = Boolean(company.document && cnpjs.size && !cnpjs.has(onlyDigits(company.document)));
  const warnings: string[] = [];
  if (!cnpjs.size && !isPersonalDocument(entry) && !personalKinds.has(kind)) warnings.push('CNPJ não identificado.');
  if (cnpjs.size > 1) warnings.push('Há mais de um CNPJ no documento.');
  if (!differentCompany && cnpjs.size && company.legalName && !text.includes(partnerNameKey(company.legalName))) {
    warnings.push('Confira a razão social. O documento pode trazer outro nome.');
  }
  if (dates.warning) warnings.push(dates.warning);
  if (dates.conflicts?.length) warnings.push('Existem datas divergentes. Confira o original.');
  if (pages.some(page => page.fromOcr)) warnings.push('Texto reconhecido por imagem. Revise os dados.');
  return {
    type, kind, personId, differentCompany, cpfs, warnings, summary,
    year: isAccountingDocument(entry) || (!entry && accountingKinds.has(kind)) ? exercise : '',
    issuedOn: dates.issuedOn?.date ?? '', validUntil: dates.validUntil?.date ?? '',
    description: (summary.find(part => part.startsWith('Objeto ')) ?? summary.join(' · ')).slice(0, 120),
  };
}
