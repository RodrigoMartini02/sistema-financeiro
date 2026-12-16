import { isValidCpf, onlyDigits } from '@ui/utils/brazilDocuments';
import { isCompanyPartnerRole, partnerNameKey, type PartnerImportItem, type PartnerSuggestion } from '../../../api/src/domains';
import type { VaultPerson } from '../types';
import type { DocumentTextPage } from './certificateDates';

type KnownPerson = Pick<VaultPerson, 'name' | 'cpf' | 'roles'>;
export type PartnerRow = PartnerSuggestion & {
  cpf: string;
  selected: boolean;
  source: 'manual' | 'contract' | 'vault';
  note?: string;
  details?: PartnerImportItem['details'];
};

export function preparePartners(suggestions: PartnerSuggestion[], people: KnownPerson[]): PartnerRow[] {
  return suggestions.map(item => {
    const matches = people.filter(person => item.cpfMiddle && person.cpf.slice(3, 9) === item.cpfMiddle
      && partnerNameKey(person.name) === partnerNameKey(item.name));
    const person = matches.length === 1 ? matches[0] : undefined;
    return {
      ...item, name: person?.name ?? item.name, cpf: person?.cpf ?? '',
      source: person ? 'vault' : 'manual', selected: !person?.roles.some(isCompanyPartnerRole),
    };
  });
}

const cnpjPattern = /\b\d{2}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2}\b/g;
const cpfPattern = /\bCPF\b(?:\s*\/\s*MF)?[^\d*]{0,35}(\d{3}\s*\.?\s*\d{3}\s*\.?\s*\d{3}\s*-?\s*\d{2})\b/g;

export function matchContract(rows: PartnerRow[], pages: DocumentTextPage[], cnpj: string): PartnerRow[] {
  const text = partnerNameKey(pages.map(page => page.text).join(' '));
  const documents = new Set(Array.from(text.matchAll(cnpjPattern), m => onlyDigits(m[0])));
  if (!documents.has(onlyDigits(cnpj))) {
    throw new Error('Não encontrei o CNPJ desta empresa no contrato. Confira o arquivo ou preencha os CPFs manualmente.');
  }
  const names = rows.map(row => partnerNameKey(row.name));
  const details = rows.map(() => new Map<string, PartnerImportItem['details']>());
  const candidates = rows.map(() => new Set<string>());
  for (const match of text.matchAll(cpfPattern)) {
    const cpf = onlyDigits(match[1]);
    if (!isValidCpf(cpf)) continue;
    const before = text.slice(Math.max(0, match.index - 480), match.index);
    // Nomes compostos podem compartilhar um sobrenome ou ser sufixos de outro nome.
    const ends = names.map(name => {
      const start = before.lastIndexOf(name);
      if (start < 0 || /[A-Z]/.test(before[start - 1] ?? '')) return -1;
      return start + name.length;
    });
    const nearest = Math.max(...ends);
    if (nearest < 0) continue;
    const after = before.slice(nearest);
    if (/^[A-Z]/.test(after) || /\b(?:CPF|CNPJ|TESTEMUNHA|PROCURADOR)\b/.test(after)) continue;
    const possible = rows.flatMap((row, i) => ends[i] === nearest
      && (!row.cpfMiddle || cpf.slice(3, 9) === row.cpfMiddle) ? [i] : []);
    if (possible.length === 1) {
      const index = possible[0];
      candidates[index].add(cpf);
      const rest = text.slice(match.index + match[0].length, match.index + match[0].length + 260);
      const nextName = Math.min(...names.map(name => rest.indexOf(name)).filter(at => at >= 0), rest.length);
      const address = rest.slice(0, nextName).split(/\b(?:CPF|CNPJ|CLAUSULA|TESTEMUNHA|SOCIO|SEDE)\b/)[0];
      const fields = personalDetails(after, address);
      if (fields && !details[index].has(cpf)) details[index].set(cpf, fields);
    }
  }
  return rows.map((row, i) => {
    if (row.source === 'vault' || (row.source === 'manual' && row.cpf)) return row;
    const found = [...candidates[i]];
    if (found.length === 1) return { ...row, source: 'contract', cpf: found[0], details: details[i].get(found[0]), note: undefined };
    const note = found.length > 1 ? 'Há mais de um CPF possível.' : 'Sem correspondência segura no contrato.';
    return { ...row, source: 'manual', cpf: '', details: undefined, note };
  });
}

export function partnerReview(row: PartnerRow, rows: PartnerRow[], people: KnownPerson[]) {
  const current = people.find(person => person.cpf === row.cpf);
  if (current && partnerNameKey(current.name) !== partnerNameKey(row.name)) {
    return { error: 'Este CPF pertence a outra ficha.' };
  }
  if (current?.roles.some(isCompanyPartnerRole)) return { existing: true };
  if (!isValidCpf(row.cpf)) return { error: row.cpf ? 'Confira o CPF.' : row.note ?? 'Informe o CPF.' };
  if (row.cpfMiddle && row.cpf.slice(3, 9) !== row.cpfMiddle) return { error: 'O CPF diverge da consulta.' };
  if (rows.some(other => other !== row && other.selected && other.cpf === row.cpf)) return { error: 'CPF repetido na seleção.' };
  return { link: Boolean(current) };
}


function personalDetails(before: string, after: string): PartnerImportItem['details'] {
  const rg = /\b(?:RG|IDENTIDADE)\b[^\d]{0,14}(\d[\d.-]{3,24}[\dX])(?:\s*(?:EXPEDID[OA] PEL[AO] )?(SSP|SESP|DETRAN|SDS)[ /-]+([A-Z]{2})\b)?/.exec(before);
  const residence = /\b(?:RESIDENTE|DOMICILIAD[OA])\b(.*)/.exec(before + ' ' + after)?.[1] ?? '';
  const street = /\b((?:RUA|AVENIDA|TRAVESSA|RODOVIA|ALAMEDA|ESTRADA) [^,;]{2,100}),?\s+(?:N[º°O.]?\s*)?(\d{1,8})\b/.exec(residence);
  const city = /(?:MUNICIPIO DE |CIDADE DE |, )([A-Z ]{3,56})\s*[-/]\s*([A-Z]{2})\b/.exec(residence);
  const fields = {
    rg: rg?.[1], rgIssuer: rg?.[2], rgState: rg?.[3],
    nationality: /\b(BRASILEIR[OA]|PORTUGUESA?|ARGENTIN[OA]|ITALIAN[OA])\b/.exec(before)?.[1],
    maritalStatus: /\b(SOLTEIR[OA]|CASAD[OA]|DIVORCIAD[OA]|VIUV[OA]|UNIAO ESTAVEL)\b/.exec(before)?.[1],
    occupation: /\b(?:PROFISSAO[: ]+)([A-Z ]{3,64})(?=[,;])|\b(?:EMPRESARI[OA]|ADMINISTRADOR[A]?|COMERCIANTE|ENGENHEIR[OA]|CONTADOR[A]?)\b/.exec(before)?.[0]?.replace(/^PROFISSAO[: ]+/, ''),
    zipCode: /\bCEP[: ]+(\d{5}-?\d{3})\b/.exec(residence)?.[1],
    street: street?.[1]?.trim(), number: street?.[2], district: /\bBAIRRO ([^,;]{2,80})/.exec(residence)?.[1],
    city: city?.[1]?.trim(), state: city?.[2],
  };
  const present = Object.entries(fields).filter(([, value]) => value);
  return present.length ? Object.fromEntries(present) : undefined;
}
