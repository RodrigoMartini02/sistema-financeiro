import { isCompanyPartnerRole, partnerNameKey, type PartnerSuggestion } from '../../../api/src/domains';
import type { CompanyProfile, VaultDocument, VaultPerson } from '../types';
import { preparePartners } from './partnerImport';

export const fiscalCertificates = ['CERTIDAO_FEDERAL', 'CERTIDAO_ESTADUAL', 'CERTIDAO_MUNICIPAL', 'CERTIDAO_FGTS', 'CERTIDAO_TRABALHISTA'];

export function companyReadiness(company: CompanyProfile, people: VaultPerson[], docs: VaultDocument[], suggestions?: PartnerSuggestion[]) {
  const present = new Set(docs.filter(doc => doc.current && doc.status !== 'EXPIRED').map(doc => doc.type));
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
        || (p.roles.includes('PROCURADOR') && docs.some(d => d.personId === p.id && d.current && d.type === 'PROCURACAO' && d.status !== 'EXPIRED'))),
      hint: 'Representante, administrador ou procurador com documento' },
    { label: 'Regularidade fiscal', done: fiscalCertificates.every(id => present.has(id)),
      hint: fiscalCertificates.filter(id => present.has(id)).length + ' de 5 certidões vigentes' },
    { label: 'Financeiro', done: present.has('BALANCO_PATRIMONIAL_AVULSO') || present.has('BALANCO_PATRIMONIAL'), hint: 'Balanço patrimonial' },
    { label: 'Capacidade técnica', done: present.has('ATESTADO_CAPACIDADE'), hint: 'Atestado vigente' },
  ];
  return { checks, progress: Math.round(100 * checks.filter(item => item.done).length / checks.length) };
}

export function suggestedTerms(company: Pick<CompanyProfile, 'mainCnae' | 'secondaryCnaes'>, docs: VaultDocument[]) {
  const terms = new Map<string, string>();
  const descriptions = [
    company.mainCnae?.description,
    ...docs.filter(d => d.type === 'ATESTADO_CAPACIDADE' && d.current).map(d => d.description),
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
