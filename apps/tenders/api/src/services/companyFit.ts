// "Só para": diz se uma exigência que o edital pede de alguns ("MEI", "cooperativa", "filial") vale para a empresa da conta.
// Só responde sim ou não pelo que está no cadastro; o resto é "não sei", e a pessoa confere.

/** O que o cadastro da conta diz da empresa; nulo quando não foi informado. */
export interface CompanyFacts {
  size: string | null;
  legalType: string | null;
  legalNature: string | null;
  /** O CNPJ, para saber se é matriz ou filial. */
  document: string | null;
}

export type CompanyFit = 'yes' | 'no' | 'unknown';
type LegalForm = 'ltda' | 'slu' | 'eireli' | 'sa' | 'individual' | 'simple' | 'cooperative' | 'foreign';

/** Sem acento, maiúscula nem espaço repetido. */
function plain(text: string | null | undefined): string {
  return (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** A natureza jurídica da Receita diz mais que o tipo jurídico: separa cooperativa, sociedade simples e empresário individual. */
const NATURES: readonly (readonly [RegExp, LegalForm])[] = [
  [/cooperativa/, 'cooperative'],
  [/estrangeir/, 'foreign'],
  [/sociedade simples/, 'simple'],
  [/anonima|por acoes/, 'sa'],
  [/empresario/, 'individual'],
  [/eireli|empresa individual/, 'eireli'],
  [/empresaria limitada/, 'ltda'],
];
const LEGAL_FORMS: Readonly<Record<string, LegalForm>> = { LTDA: 'ltda', SLU: 'slu', EIRELI: 'eireli', SA: 'sa' };

function legalForm({ size, legalType, legalNature }: CompanyFacts): LegalForm | null {
  // A Receita não separa a SLU da limitada: quem marcou SLU sabe mais.
  if (legalType === 'SLU') return 'slu';
  const nature = plain(legalNature);
  const known = NATURES.find(([pattern]) => pattern.test(nature))?.[1];
  return known ?? (size === 'MEI' ? 'individual' : LEGAL_FORMS[legalType ?? ''] ?? null);
}

function anyOf<T extends string>(value: T | null, accepted: readonly T[]): CompanyFit {
  if (!value) return 'unknown';
  return accepted.includes(value) ? 'yes' : 'no';
}

/** Do mais específico para o mais geral: "empresa individual de responsabilidade limitada" não é empresário individual. */
function fitsTerm(term: string, company: CompanyFacts): CompanyFit {
  const form = legalForm(company);
  if (/estrangeir/.test(term)) return anyOf(form, ['foreign']);
  if (/simples nacional|optante/.test(term)) return 'unknown';
  if (/cooperativa/.test(term)) return anyOf(form, ['cooperative']);
  if (/sociedades? (?:simples|civi[ls])/.test(term)) return anyOf(form, ['simple']);
  if (/por acoes|anonima|companhia|\bs\.?a\b/.test(term)) return anyOf(form, ['sa']);
  if (/eireli|responsabilidade limitada|unipessoa|\bslu\b/.test(term)) {
    return form === 'ltda' ? 'unknown' : anyOf(form, ['eireli', 'slu']);
  }
  if (/(?:empresari[oa]s?|empresas?|firmas?|comerciantes?) individua/.test(term)) return anyOf(form, ['individual']);
  if (/limitada|\bltda\b/.test(term)) return anyOf(form, ['ltda', 'slu']);
  if (/sociedades? (?:empresari|comercia|mercanti)/.test(term)) return anyOf(form, ['ltda', 'slu', 'eireli', 'sa']);
  if (/\bmei\b|microempreendedor/.test(term)) return anyOf(company.size, ['MEI']);
  if (/\b(?:me|epp)\b|microempresa|pequeno porte|lc 123|lei complementar/.test(term)) return anyOf(company.size, ['MEI', 'ME', 'EPP']);
  if (/pessoas? fisica/.test(term)) return 'no';
  return /pessoas? juridica/.test(term) ? 'yes' : 'unknown';
}

const everyone = /^(?:|tod[ao]s?|empresas?|licitantes?|(?:tod[ao]s? )?(?:[ao]s )?(?:empresas|licitantes|participantes))$/;
const inverted: Readonly<Record<CompanyFit, CompanyFit>> = { yes: 'no', no: 'yes', unknown: 'unknown' };

/** Se a exigência "só para …" vale para a empresa. Vazio vale para todos. */
export function fitsCompany(onlyFor: string | null | undefined, company: CompanyFacts): CompanyFit {
  const text = plain(onlyFor);
  if (!text) return 'yes';
  const except = /^(.*?),?\s*\b(?:exceto|salvo|com excecao d[aeo]s?)\s+(?:para\s+)?(.+)$/.exec(text);
  if (except) {
    const included = everyone.test(except[1]!.trim()) ? 'yes' : fitsCompany(except[1], company);
    const outside = inverted[fitsCompany(except[2], company)];
    if (included === 'no' || outside === 'no') return 'no';
    return included === 'yes' && outside === 'yes' ? 'yes' : 'unknown';
  }
  if (/\bnao\b/.test(text)) return 'unknown';
  if (/\b(?:filia(?:l|is)|sucursa(?:l|is)|agencias?)\b/.test(text)) {
    const branch = (company.document ?? '').replace(/\D/g, '').slice(8, 12);
    if (/\bmatriz\b/.test(text)) return 'yes';
    if (!branch) return 'unknown';
    return branch === '0001' ? 'no' : 'yes';
  }
  // Uma barra entre números é de lei ("LC 123/2006"), não de lista ("ME/EPP").
  const terms = text.split(/\s*(?:[,;]|(?<!\d)\/|\bou\b|\be\b)\s*/).filter(Boolean).map((term) => fitsTerm(term, company));
  if (terms.includes('yes')) return 'yes';
  return terms.includes('unknown') ? 'unknown' : 'no';
}
