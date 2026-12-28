import { partnerNameKey } from '../../../api/src/domains';
import type { CompanyProfile } from '../types';

/** Palavras-chave sugeridas para a busca: as atividades da empresa (CNAE). */
export function suggestedTerms(company: Pick<CompanyProfile, 'mainCnae' | 'secondaryCnaes'>) {
  const terms = new Map<string, string>();
  const descriptions = [company.mainCnae?.description, ...company.secondaryCnaes.map(c => c.description)];
  for (const description of descriptions) {
    for (const part of (description ?? '').split(/[,;·]| e | ou /i)) {
      const term = part.replace(/^(?:serviços (?:de )?|comércio (?:varejista |atacadista )?(?:especializado )?(?:de |em )?|atividades de |fabricação de )/i, '')
        .replace(/\s+/g, ' ').trim().toLocaleLowerCase('pt-BR');
      const key = partnerNameKey(term);
      if (term.length >= 3 && term.length <= 80 && !/\d{4}|@/.test(key) && !terms.has(key)) terms.set(key, term);
    }
  }
  return [...terms.values()].slice(0, 16);
}
