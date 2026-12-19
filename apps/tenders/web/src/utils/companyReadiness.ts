import { isCompanyPartnerRole, partnerNameKey, type PartnerSuggestion } from '../../../api/src/domains';
import type { CompanyProfile, DocumentTypeInfo, VaultDocument, VaultPerson } from '../types';
import { preparePartners } from './partnerImport';

type Types = readonly DocumentTypeInfo[] | undefined;

/** As certidões da empresa: tipos ativos da habilitação, da empresa, com validade obrigatória (sem exercício nem atestado). */
export function fiscalCertificates(types: Types): DocumentTypeInfo[] {
  return (types ?? []).filter(type => !type.archived && type.page === 'habilitacao' && type.owner === 'EMPRESA'
    && type.validityRequired && !type.accountingYear && !type.linksContract);
}

/** Procuração anexada à ficha de uma pessoa: o tipo de pessoa com "procuração" no nome. */
export function isPowerOfAttorney(type: DocumentTypeInfo | undefined) {
  return type?.owner === 'PESSOA' && partnerNameKey(type.name).includes('PROCURA');
}

export function companyReadiness(company: CompanyProfile, people: VaultPerson[], docs: VaultDocument[], types: Types,
  suggestions?: PartnerSuggestion[]) {
  const typeOf = (id: string) => types?.find(type => type.id === id);
  const valid = docs.filter(doc => doc.current && doc.status !== 'EXPIRED');
  const present = new Set(valid.map(doc => doc.type));
  const certificates = fiscalCertificates(types);
  const vigentes = certificates.filter(type => present.has(type.id)).length;
  const fields = [company.legalName, company.document, company.openingDate, company.mainCnae, company.email,
    company.phone, company.zipCode, company.street, company.city, company.state];
  const partners = people.some(p => p.roles.some(isCompanyPartnerRole));
  const pending = preparePartners(suggestions ?? [], people).filter(row =>
    row.selected || !people.find(person => person.cpf === row.cpf)?.roles.includes(row.role));
  const checks = [
    { label: 'Cadastro e contato', done: fields.every(Boolean), hint: fields.filter(Boolean).length + ' de ' + fields.length + ' campos' },
    { label: 'Quadro societário', done: partners && !pending.length && suggestions !== undefined,
      hint: pending.length ? pending.length === 1 ? '1 ficha pendente' : pending.length + ' fichas pendentes' : partners ? 'Conferência com a Receita' : 'Cadastro de sócios' },
    { label: 'Representação', done: people.some(p => p.roles.some(role => ['REPRESENTANTE_LEGAL', 'SOCIO_ADMINISTRADOR'].includes(role))
        || (p.roles.includes('PROCURADOR') && valid.some(d => d.personId === p.id && isPowerOfAttorney(typeOf(d.type))))),
      hint: 'Representante, administrador ou procurador com documento' },
    { label: 'Regularidade fiscal', done: certificates.length > 0 && vigentes === certificates.length,
      hint: certificates.length ? vigentes + ' de ' + certificates.length + ' certidões vigentes' : 'Cadastre os tipos de certidão com validade' },
    { label: 'Financeiro', done: valid.some(doc => typeOf(doc.type)?.accountingYear), hint: 'Documento por exercício contábil' },
    { label: 'Capacidade técnica', done: valid.some(doc => typeOf(doc.type)?.linksContract), hint: 'Atestado vigente' },
  ];
  return { checks, progress: Math.round(100 * checks.filter(item => item.done).length / checks.length) };
}

export function suggestedTerms(company: Pick<CompanyProfile, 'mainCnae' | 'secondaryCnaes'>, docs: VaultDocument[], types?: Types) {
  const terms = new Map<string, string>();
  const certificate = (id: string) => !!types?.find(type => type.id === id)?.linksContract;
  const descriptions = [
    company.mainCnae?.description,
    ...docs.filter(d => certificate(d.type) && d.current).map(d => d.description),
    ...company.secondaryCnaes.map(c => c.description),
  ];
  for (const description of descriptions) {
    for (const part of (description ?? '').split(/[,;·]| e | ou /i)) {
      const term = part.replace(/^(?:objeto |serviços (?:de )?|comércio (?:varejista |atacadista )?(?:especializado )?(?:de |em )?|atividades de |fabricação de )/i, '')
        .replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
      const key = partnerNameKey(term);
      if (term.length >= 3 && term.length <= 80 && !/\d{4}|@/.test(key) && !key.startsWith('CONTRATANTE ') && !terms.has(key)) terms.set(key, term);
    }
  }
  return [...terms.values()].slice(0, 16);
}
