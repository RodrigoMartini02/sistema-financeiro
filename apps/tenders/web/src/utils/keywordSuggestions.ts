import { partnerNameKey } from '../../../api/src/domains';
import type { CompanyProfile, DocumentTypeInfo, VaultDocument } from '../types';

type Types = readonly DocumentTypeInfo[] | undefined;

/** Palavras-chave sugeridas para a busca: atividades da empresa (CNAE) e objetos dos atestados vigentes. */
export function suggestedTerms(company: Pick<CompanyProfile, 'mainCnae' | 'secondaryCnaes'>, docs: VaultDocument[], types?: Types) {
  const terms = new Map<string, string>();
  // O atestado de capacidade técnica (tipo padrão do sistema): a descrição traz o objeto atestado.
  const certificate = (id: string) => id === 'ATESTADO_CAPACIDADE' && !!types?.some(type => type.id === id);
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
