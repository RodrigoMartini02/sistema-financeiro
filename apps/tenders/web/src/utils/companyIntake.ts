import { onlyDigits } from '@ui/utils/brazilDocuments';
import { CONSTITUTION_DOCUMENT_TYPES, findDocumentType, isAccountingDocument, partnerNameKey } from '../../../api/src/domains';
import type { CompanyProfile, VaultPerson } from '../types';
import { readDocumentDates, type DocumentTextPage } from './certificateDates';

const classifications: [string, RegExp][] = [
  ['CERTIDAO_TRABALHISTA', /\bCNDT\b|DEBITOS TRABALHISTAS/],
  ['CERTIDAO_FGTS', /REGULARIDADE DO FGTS|\bCRF[ -]FGTS\b/],
  ['CERTIDAO_FEDERAL', /TRIBUTARIOS FEDERAIS|DIVIDA ATIVA DA UNIAO|CERTIDAO FEDERAL|CND FEDERAL/],
  ['CERTIDAO_FALENCIA', /CERTIDAO.{0,55}FALENCIA/],
  ['CERTIDAO_MUNICIPAL', /(?:DEBITOS|TRIBUTOS|CERTIDAO|CND).{0,48}MUNICIPA|PREFEITURA.{0,100}CERTIDAO/],
  ['CERTIDAO_ESTADUAL', /(?:DEBITOS|TRIBUTOS|CERTIDAO|CND).{0,48}ESTADUA|FAZENDA ESTADUAL|ESTADO DE .{1,90}CERTIDAO NEGATIVA/],
  ['CARTAO_CNPJ', /COMPROVANTE DE INSCRICAO E DE SITUACAO CADASTRAL|CARTAO (?:DO )?CNPJ/],
  ['ATESTADO_CAPACIDADE', /ATESTADO (?:DE )?CAPACIDADE TECNICA/],
  ['BALANCO_PATRIMONIAL_AVULSO', /BALANCO PATRIMONIAL/],
  ['DRE', /DEMONSTRACAO (?:DO|DE) RESULTADO DO EXERCICIO/],
  ['CONTRATO_SOCIAL_CONSOLIDADO', /CONSOLIDACAO (?:DO )?CONTRATO SOCIAL|CONTRATO SOCIAL CONSOLIDADO/],
  ['ALTERACAO_CONTRATUAL', /ALTERACAO (?:DO )?CONTRAT/],
  ['CONTRATO_SOCIAL_INDIVIDUAL', /CONTRATO SOCIAL|CONSTITUICAO DE SOCIEDADE/],
  ['PROCURACAO', /\bPROCURACAO\b/],
  ['DOCUMENTO_IDENTIDADE', /CARTEIRA (?:NACIONAL DE HABILITACAO|DE IDENTIDADE)|REGISTRO GERAL|\bCNH\b|^RG\b/],
];

function extractSummary(type: string, text: string) {
  const parts: string[] = [];
  function add(label: string, expression: RegExp) {
    const value = expression.exec(text)?.[1]?.trim().replace(/[.,;]+$/, '');
    if (value) parts.push(label + ' ' + value);
  }
  if (CONSTITUTION_DOCUMENT_TYPES.includes(type)) {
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
  } else if (type === 'BALANCO_PATRIMONIAL_AVULSO' || type === 'DRE') {
    for (const label of ['ATIVO TOTAL', 'ATIVO CIRCULANTE', 'PASSIVO CIRCULANTE', 'PATRIMONIO LIQUIDO', 'RECEITA LIQUIDA', 'LUCRO LIQUIDO']) {
      add(label, new RegExp(label + '[: ]+(?:R\\$ *)?([\\d.,-]+)'));
    }
  }
  return parts;
}

export function analyzeCompanyFile(fileName: string, pages: DocumentTextPage[],
  company: Pick<CompanyProfile, 'document' | 'legalName'>, people: Pick<VaultPerson, 'id' | 'cpf' | 'name'>[]) {
  const text = partnerNameKey(pages.map(page => page.text).join(' '));
  const classify = (value: string) => classifications.find(([, expression]) => expression.test(value))?.[0];
  const type = classify(text) ?? classify(partnerNameKey(fileName).replace(/[_-]/g, ' ')) ?? '';
  const entry = findDocumentType(type);
  const cnpjs = new Set(Array.from(text.matchAll(/\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}\b/g), m => onlyDigits(m[0])));
  const cpfs = new Set(Array.from(text.matchAll(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g), m => onlyDigits(m[0])));
  const matched = people.filter(p => cpfs.has(p.cpf) && text.includes(partnerNameKey(p.name)));
  const personId = matched.length === 1 ? String(matched[0].id) : '';
  const dates = readDocumentDates(type, pages, company.document);
  const summary = extractSummary(type, text);
  const exercise = /\b(?:EXERCICIO|ENCERRADO EM|BALANCO PATRIMONIAL)[^\d]{0,40}(?:\d\d\/\d\d\/)?((?:19|20)\d{2})\b/.exec(text)?.[1] ?? '';
  const differentCompany = Boolean(company.document && cnpjs.size && !cnpjs.has(onlyDigits(company.document)));
  const warnings: string[] = [];
  if (!cnpjs.size && entry?.owner !== 'PESSOA') warnings.push('CNPJ não identificado.');
  if (cnpjs.size > 1) warnings.push('Há mais de um CNPJ no documento.');
  if (!differentCompany && cnpjs.size && company.legalName && !text.includes(partnerNameKey(company.legalName))) {
    warnings.push('Confira a razão social. O documento pode trazer outro nome.');
  }
  if (dates.warning) warnings.push(dates.warning);
  if (dates.conflicts?.length) warnings.push('Existem datas divergentes. Confira o original.');
  if (pages.some(page => page.fromOcr)) warnings.push('Texto reconhecido por imagem. Revise os dados.');
  return {
    type, personId, differentCompany, cpfs, warnings, summary, year: entry && isAccountingDocument(entry) ? exercise : '',
    issuedOn: dates.issuedOn?.date ?? '', validUntil: dates.validUntil?.date ?? '',
    description: (summary.find(part => part.startsWith('Objeto ')) ?? summary.join(' · ')).slice(0, 120),
  };
}
