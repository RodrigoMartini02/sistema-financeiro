import { isCompanyPartnerRole, partnerNameKey, type PartnerImportItem, type PersonRole } from '../domains';
import { readRecord, RequestInputError } from '../utils/requestInput';
import { readPersonCpf, readPersonDetails, readPersonName } from './vaultInput';

export function readPartnerBatch(body: unknown, limit: number) {
  const { cnpj, partners } = readRecord(body, 'Importação inválida.');
  if (typeof cnpj !== 'string' || !/^\d{14}$/.test(cnpj) || !Array.isArray(partners) || !partners.length || partners.length > limit) {
    throw new RequestInputError('Confira a empresa e a quantidade de sócios selecionados.');
  }
  const seen = new Set<string>();
  const items = partners.map((item): PartnerImportItem => {
    const { name, role, cpf, details } = readRecord(item, 'Sócio inválido.');
    if (!isCompanyPartnerRole(role)) throw new RequestInputError('Qualificação societária inválida.');
    if (typeof cpf !== 'string' || !/^\d{11}$/.test(cpf)) throw new RequestInputError('Informe o CPF completo.');
    const digits = readPersonCpf(cpf);
    if (seen.has(digits)) throw new RequestInputError('Há CPFs repetidos na seleção.');
    seen.add(digits);
    return {
      name: readPersonName(name), role, cpf: digits,
      ...(details === undefined ? {} : { details: readPersonDetails(readRecord(details, 'Ficha inválida.')) }),
    };
  });
  return { cnpj, items };
}

type ExistingPerson = { id: number; name: string; cpf: string; roles: PersonRole[] };

export function planPartnerImport(items: PartnerImportItem[], people: ExistingPerson[], limit: number) {
  const create: PartnerImportItem[] = [];
  const link: { id: number; role: PartnerImportItem['role'] }[] = [];
  const byCpf = new Map(people.map(person => [person.cpf, person]));
  for (const item of items) {
    const current = byCpf.get(item.cpf);
    if (!current) {
      create.push(item);
    } else if (partnerNameKey(current.name) !== partnerNameKey(item.name)) {
      throw new RequestInputError('Um CPF já pertence a uma ficha com outro nome. Confira os dados.', 409);
    } else if (!current.roles.some(isCompanyPartnerRole)) {
      link.push({ id: current.id, role: item.role });
    }
  }
  if (people.length + create.length > limit) {
    throw new RequestInputError(`A seleção ultrapassa o limite de ${limit} pessoas da conta.`);
  }
  return { create, link, skipped: items.length - create.length - link.length };
}
