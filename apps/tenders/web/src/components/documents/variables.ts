import { formatCep, formatCnpj, formatCpf } from '@ui/utils/brazilDocuments';
import type { CompanyProfile, NoticeDetail, VaultPerson } from '../../types';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';
import type { ProposalDraft } from '../../services/proposalDraftService';
import { amountWords, money } from './money';
import type { EditorNode, StudioWriting, StudioSettings, StudioPaper } from './studio';

export const labels: Record<string, Record<string, string>> = {
  company: {
    name: 'Razão social',
    trade: 'Nome fantasia',
    cnpj: 'CNPJ',
    address: 'Endereço completo',
    city: 'Cidade',
    state: 'UF',
    zip: 'CEP',
    email: 'E-mail',
    phone: 'Telefone',
    contact: 'Contatos',
    size: 'Porte',
    cnae: 'CNAE principal',
    opened: 'Abertura',
    nature: 'Natureza jurídica',
    stateRegistration: 'Inscrição estadual',
    localRegistration: 'Inscrição municipal',
  },
  partner: { name: 'Nome do sócio', cpf: 'CPF do sócio', role: 'Qualificação do sócio', list: 'Quadro societário' },
  signer: {
    name: 'Representante',
    cpf: 'CPF do representante',
    role: 'Cargo',
    rg: 'RG',
    nationality: 'Nacionalidade',
    occupation: 'Profissão',
    email: 'E-mail do representante',
    phone: 'Telefone do representante',
    address: 'Endereço do representante',
  },
  notice: {
    agency: 'Órgão',
    number: 'Número do edital',
    process: 'Processo',
    mode: 'Modalidade',
    object: 'Objeto',
    deadline: 'Prazo da proposta',
  },
  proposal: {
    name: 'Nome da proposta',
    items: 'Tabela de itens',
    total: 'Valor total',
    words: 'Valor por extenso',
    validity: 'Validade',
    delivery: 'Condições de entrega',
  },
  bank: { name: 'Banco', branch: 'Agência', account: 'Conta', pix: 'Chave Pix' },
  date: { today: 'Data de hoje', long: 'Data por extenso', place: 'Local e data' },
  extra: {
    statement: 'Declaração conforme o edital',
    powers: 'Poderes concedidos',
    term: 'Vigência',
    agent: 'Preposto',
    attorney: 'Procurador',
    technical: 'Responsável técnico',
    registration: 'Conselho e registro',
  },
};
export const groups: Record<string, string> = {
  company: 'Empresa',
  partner: 'Sócios',
  signer: 'Representante',
  notice: 'Licitação',
  proposal: 'Proposta',
  bank: 'Dados bancários',
  date: 'Datas',
  extra: 'Complementos',
  custom: 'Personalizadas',
};
export const tables = ['proposal.items', 'partner.list'];
export const fieldName = (key: string) => {
  const [group, id] = key.split('.');
  return labels[group]?.[id] ?? key;
};
export const configurable = (key: string) =>
  key.startsWith('bank.') || key.endsWith('Registration') || key.startsWith('custom.');
export function catalog(settings: StudioSettings) {
  const fields = Object.entries(labels).flatMap(([group, entries]) =>
    Object.entries(entries).map(([id, label]) => ({
      key: group + '.' + id,
      label,
      required: !['company.contact', 'company.address'].includes(group + '.' + id),
      value: '',
    })),
  );
  const defaults = new Map(settings.fields.filter((f) => configurable(f.key)).map((field) => [field.key, field]));
  return [
    ...fields.map((field) => defaults.get(field.key) ?? field),
    ...settings.fields.filter((f) => f.key.startsWith('custom.')),
  ];
}
export const isPartner = (p: VaultPerson) => p.roles.some((r) => r.startsWith('SOCIO'));
export const canSign = (p: VaultPerson) =>
  p.roles.some((r) => ['REPRESENTANTE_LEGAL', 'SOCIO_ADMINISTRADOR', 'PROCURADOR'].includes(r));
function address(person: CompanyProfile | VaultPerson | undefined) {
  if (!person) return '';
  return [
    person.street,
    person.number,
    person.complement,
    person.district,
    person.city,
    person.state,
    person.zipCode && formatCep(person.zipCode),
  ]
    .filter(Boolean)
    .join(', ');
}
function role(person?: VaultPerson) {
  return (
    person?.jobTitle ||
    (person?.roles.includes('SOCIO_ADMINISTRADOR')
      ? 'Sócio-administrador'
      : person?.roles.includes('REPRESENTANTE_LEGAL')
        ? 'Representante legal'
        : person?.roles.includes('PROCURADOR')
          ? 'Procurador'
          : person?.roles.includes('SOCIO')
            ? 'Sócio'
            : '')
  );
}
function decimal(n: string | null, minimumFractionDigits = 0) {
  return n === null ? '' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits, maximumFractionDigits: 6 });
}
export function resolveFields(
  settings: StudioSettings,
  company: CompanyProfile,
  people: VaultPerson[],
  model?: StudioWriting,
  notice?: NoticeDetail,
  proposal?: ProposalDraft,
) {
  const today = getBrasiliaTodayIso();
  const date = new Date(today + 'T12:00:00Z').toLocaleDateString('pt-BR', {
    dateStyle: 'long',
    timeZone: 'America/Sao_Paulo',
  });
  const partners = people.filter(isPartner);
  const partner =
    partners.find((p) => p.id === model?.partnerId) ??
    (!model?.partnerId && partners.length === 1 ? partners[0] : undefined);
  const signer = people.find((p) => p.id === (model?.representativeId ?? proposal?.representativeId) && canSign(p));
  const unique = (role: string) => {
    const selected = people.filter((p) => p.roles.includes(role));
    return selected.length === 1 ? selected[0].name : '';
  };
  const items = proposal?.items ?? [];
  const complete =
    items.length &&
    items.every((i) => i.total !== null && i.quantity !== null && i.unitPrice !== null && i.description.trim());
  const total = complete
    ? items.reduce((sum, i) => {
        const [integer, fraction = ''] = i.total!.split('.');
        return sum + BigInt(integer + fraction.padEnd(2, '0'));
      }, 0n)
    : 0n;
  const grids: Record<string, string[][]> = {
    'partner.list': partners.length ? [['Nome', 'Qualificação'], ...partners.map((p) => [p.name, role(p)])] : [],
    'proposal.items': complete
      ? [
          ['Item', 'Descrição', 'Un.', 'Qtd.', 'Unitário (R$)', 'Desc. %', 'Total (R$)'],
          ...items.map((i, index) => [
            i.number || String(index + 1),
            i.description,
            i.unit,
            decimal(i.quantity),
            decimal(i.unitPrice, 2),
            decimal(i.discount) || '0',
            decimal(i.total, 2),
          ]),
        ]
      : [],
  };
  const raw: Record<string, string | null | undefined> = {
    'company.name': company.legalName,
    'company.trade': company.tradeName,
    'company.cnpj': company.document && formatCnpj(company.document),
    'company.address': address(company),
    'company.city': company.city,
    'company.state': company.state,
    'company.zip': company.zipCode && formatCep(company.zipCode),
    'company.email': company.email,
    'company.phone': company.phone,
    'company.contact': [company.phone, company.email].filter(Boolean).join('  •  '),
    'company.size': company.size,
    'company.cnae': company.mainCnae && company.mainCnae.code + ' — ' + company.mainCnae.description,
    'company.opened': company.openingDate && formatIsoDate(company.openingDate),
    'company.nature': company.legalNature?.description,
    'partner.name': partner?.name,
    'partner.cpf': partner?.cpf && formatCpf(partner.cpf),
    'partner.role': role(partner),
    'signer.name': signer?.name,
    'signer.role': role(signer),
    'signer.rg': signer?.rg,
    'signer.cpf': signer?.cpf && formatCpf(signer.cpf),
    'signer.email': signer?.email,
    'signer.phone': signer?.phone,
    'signer.address': address(signer),
    'signer.nationality': signer?.nationality,
    'signer.occupation': signer?.occupation,
    'notice.agency': notice?.agencyName,
    'notice.number': notice?.purchaseNumber,
    'notice.process': notice?.processNumber,
    'notice.mode': notice?.modalityName,
    'notice.object': notice?.procurementObject,
    'notice.deadline': notice?.proposalClosesAt && formatIsoDate(notice.proposalClosesAt),
    'proposal.name': proposal?.title,
    'proposal.total': complete ? money(total) : '',
    'proposal.words': complete ? amountWords(total) : '',
    'date.today': formatIsoDate(today),
    'date.long': date,
    'date.place': company.city && company.city + ', ' + date,
    'extra.agent': unique('PREPOSTO'),
    'extra.attorney': unique('PROCURADOR'),
    'extra.technical': unique('RESPONSAVEL_TECNICO'),
  };
  const fields = catalog(settings);
  const values = Object.fromEntries(
    fields.map((f) => {
      // Campos de identificação e valores da grade sempre acompanham o vínculo escolhido.
      const bound =
        f.key.startsWith('signer.') ||
        f.key.startsWith('partner.') ||
        f.key.startsWith('date.') ||
        (model?.proposalId && ['proposal.total', 'proposal.words'].includes(f.key));
      return [f.key, ((bound ? undefined : model?.values[f.key]) ?? raw[f.key] ?? f.value).trim()];
    }),
  );
  return { fields, values, grids };
}
export type Resolved = ReturnType<typeof resolveFields>;
export const fill = (text: string, context: Resolved) =>
  text.replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => context.values[key] ?? '');
export function inspect(body: EditorNode, paper: StudioPaper, context: Resolved) {
  const used = new Set<string>();
  const images = new Set<string>();
  const invalid = new Set<string>();
  const scan = (str: string) => {
    for (const match of str.matchAll(/\{\{([^{}]+)\}\}/g)) {
      used.add(match[1]);
      if (tables.includes(match[1])) invalid.add('Use as tabelas apenas no corpo do documento.');
    }
    if (/\{\{|\}\}/.test(fill(str, context))) invalid.add('Confira as variáveis no timbrado.');
  };
  for (const piece of paper.pieces) {
    if (piece.image) images.add(piece.image);
    scan(piece.text);
  }
  scan(paper.watermark);
  function walk(n: EditorNode) {
    if (n.type === 'documentToken') used.add(String(n.attrs?.token));
    if (n.type === 'signatureBlock') used.add('signer.name');
    if (n.type === 'image') images.add(String(n.attrs?.src));
    if (n.type === 'text' && /\{\{|\}\}/.test(n.text ?? ''))
      invalid.add('Substitua as chaves digitadas por variáveis do painel.');
    n.content?.forEach(walk);
  }
  walk(body);
  const missing = [...used].filter((key) => {
    const field = context.fields.find((f) => f.key === key);
    if (!field || /\{\{|\}\}/.test(context.values[key])) return true;
    return field.required && !context.values[key] && !context.grids[key]?.length;
  });
  return { used: [...used], images: [...images], missing, invalid: [...invalid] };
}
