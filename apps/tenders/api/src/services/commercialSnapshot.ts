import { and, eq } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { studioVersions, tenderTrackings } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { noticeCustomer } from './customers';
import { readRecipient } from './commercialRecipient';
import { readCompanyProfile } from './companyProfile';
import { openStudio, studioPeople, studioNotice } from './documentStudio';
import { readProfile } from './profile';
import { listDocumentTypes } from './documentTypes';
import { findDocumentType } from '../domains';
import { SETTINGS_ID, type StudioWriting } from './documentInput';
import { fieldName, inspect, resolveDocumentFields } from './documentFields';
import { selectMaterials, selectProducts } from './commercialCatalog';
import { priceSelection } from './pricingStore';
import { getSheet } from './commercialPrices';
import {
  calculateProposal,
  quotePrices,
  type QuotePrices,
  type QuoteInput,
  type QuoteSnapshot,
} from './commercialQuote';
import { money, amountWords } from './commercialMoney';

async function letterhead(db: TendersDb, account: number, id: string) {
  if (id === 'company' || id === 'none') return null;
  const { payload } = await openStudio(db, account, id);
  if (payload.kind !== 'letterhead') throw new RequestInputError('Escolha um timbrado da conta.');
  return payload.paper;
}
// A grade usa o total calculado pela API. O prazo só multiplica linhas mensais.
function proposalRows(prices: QuotePrices, months: number) {
  const value = (cents: number | null) =>
    cents === null ? 'Pendente' : money(BigInt(cents)).replace(/^R\$ /, '');
  return [
    ['Item', 'Descrição', 'Un.', 'Qtd.', 'Unitário (R$)', 'Desc. %', 'Total (R$)'],
    ...prices.items.map((item, index) => {
      const mode = item.components[0]?.mode;
      const suffix = mode === 'onsite' ? ' · presencial' : mode === 'remote' ? ' · remota' : '';
      const description = item.description + (suffix && !item.description.endsWith(suffix) ? suffix : '');
      return [
        item.number || String(index + 1),
        description +
          (item.charge === 'included' ? ' · incluso' : item.charge === 'rate' ? ' · apenas cotado' : ''),
        item.unit,
        item.billing === 'monthly' && item.quantity === '1'
          ? String(months)
          : (item.quantity ?? '—').replace('.', ',') + (item.billing === 'monthly' ? ' × ' + months : ''),
        value(item.unitCents),
        (item.discount / 100).toLocaleString('pt-BR'),
        value(item.total),
      ];
    }),
  ];
}

async function loadTemplate(db: TendersDb, account: number, input: QuoteInput, actor: number) {
  if (!input.template) return;
  const { id, revision } = input.template;
  const { payload, title } = await openStudio(db, account, id, revision);
  if (payload.kind !== 'template') throw new RequestInputError('Escolha um modelo de documento da conta.');
  // Orçamento usa só modelos de tipos da página Orçamento; proposta e declarações têm os seus.
  if (findDocumentType(await listDocumentTypes(db, account), payload.documentType)?.page !== 'orcamento')
    throw new RequestInputError('Escolha um modelo do tipo Orçamento.');
  const profile = await readProfile(db, actor);
  const salesperson = [profile.name, profile.lastName].filter(Boolean).join(' ').trim();
  const writing: StudioWriting = {
    ...payload,
    kind: 'document',
    templateId: id,
    templateRevision: revision,
    customerId: input.customerId,
    department: input.department,
    contactId: input.contactId,
    noticeId: input.noticeId ?? null,
    proposalId: null,
    // Dados simulados no editor não substituem cadastros ou valores negociados.
    values: Object.fromEntries(
      Object.entries(payload.values).filter(
        ([key]) => /^(bank|custom|extra)\./.test(key) || key === 'proposal.delivery',
      ),
    ),
  };
  return { writing, title, salesperson };
}

export async function captureQuote(
  db: TendersDb,
  account: number,
  request: QuoteInput,
  actor: number,
): Promise<QuoteSnapshot> {
  const template = await loadTemplate(db, account, request, actor);
  const input = template
    ? { ...request, salesperson: template.salesperson, paperId: template.writing.letterheadId }
    : request;
  const { customerId, unitId, noticeId, tableId, version, date, materialIds, paperId } = input;
  const { customer, recipient } = await readRecipient(db, account, input);
  if (noticeId) {
    const [tracking] = await db
      .select({ id: tenderTrackings.noticeId })
      .from(tenderTrackings)
      .where(
        and(
          eq(tenderTrackings.accountId, account),
          eq(tenderTrackings.noticeId, noticeId),
          eq(tenderTrackings.status, 'PARTICIPAR'),
        ),
      );
    if (!tracking) throw new RequestInputError('Escolha um edital em Vou participar ou selecione Sem edital.');
    const link = await noticeCustomer(db, account, noticeId);
    if (link.ambiguous) throw new RequestInputError('Escolha o cliente do edital antes de prosseguir.');
    if (link.customer && ![customerId, unitId].includes(link.customer.id))
      throw new RequestInputError('O edital está associado a outro cliente.');
  }
  const sheet = tableId && version ? await getSheet(db, account, tableId, version, date) : undefined;
  const manual = input.items && calculateProposal(input.items);
  if (manual) input.items = manual.items;
  if (!manual && !sheet) throw new RequestInputError('Informe os itens da proposta.');
  const prices = manual?.prices ?? quotePrices(sheet!, input.population ?? null, input.months, input.lines);
  let pricing: QuoteSnapshot['pricing'];
  if (input.pricing) {
    const suggestion = await priceSelection(db, account, input.pricing, true);
    const first = manual?.items[0];
    // calculateProposal já normaliza o unitário em seis casas decimais.
    const automatic =
      first?.basis === 'price' &&
      suggestion.unitCents !== null &&
      first.unitPrice !== null &&
      BigInt(first.unitPrice.replace('.', '')) === BigInt(suggestion.unitCents) * 10000n;
    if (input.pricing.reference !== suggestion.reference || (!input.pricing.manual && !automatic))
      throw new RequestInputError(
        'A referência de preço mudou. Confira a nova sugestão e salve novamente.',
        412,
      );
    pricing = { ...suggestion, manual: input.pricing.manual };
    input.pricing = { ...input.pricing, measures: pricing.measures };
  }
  const ids = [...new Set(input.lines.flatMap((l) => l.components.map((c) => c.productId)))];
  if (ids.length) await selectProducts(db, account, ids);
  const solutions = ids.map((id) => {
    const { name, profile } = sheet!.products.find((p) => p.id === id)!;
    return { id, name, description: profile.description, features: profile.features };
  });
  const materials = await selectMaterials(db, account, materialIds);
  const company = await readCompanyProfile(db, account);
  const paper = await letterhead(db, account, paperId);
  const [settings] = await db
    .select({ payload: studioVersions.payload })
    .from(studioVersions)
    .where(
      and(
        eq(studioVersions.accountId, account),
        eq(studioVersions.id, SETTINGS_ID),
        eq(studioVersions.current, true),
      ),
    );
  const resolved = resolveDocumentFields(
    date,
    settings?.payload.kind === 'settings'
      ? settings.payload
      : { kind: 'settings', fields: [], defaultId: 'company' },
    company,
    template ? await studioPeople(db, account) : [],
    template?.writing,
    noticeId ? (await studioNotice(db, noticeId))[0] : undefined,
    manual ? { title: input.title, items: manual.items } : undefined,
    {
      formatCnpj: (v) => v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'),
      formatCep: (v) => v.replace(/^(\d{5})(\d{3})$/, '$1-$2'),
      formatIsoDate: (v) => v.slice(0, 10).split('-').reverse().join('/'),
      formatCpf: (v) => v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4'),
      money,
      amountWords,
    },
    customer,
  );
  const person = recipient.contact;
  Object.assign(resolved.values, {
    'customer.department': recipient.department,
    'customer.contact': person?.name ?? '',
    'customer.role': person?.role ?? '',
    'customer.contactPhone': person?.phone ?? '',
    'customer.contactEmail': person?.email ?? '',
  });
  const used = [
    'company.name',
    'company.cnpj',
    'company.trade',
    'company.contact',
    'company.address',
    'company.city',
    'company.state',
    'company.email',
    'company.phone',
    'customer.recipient',
    'customer.name',
    'customer.displayName',
    'customer.cnpj',
    'customer.department',
    'customer.contact',
    'customer.role',
    'date.long',
    'date.place',
    'date.today',
    'notice.number',
  ];
  let document: QuoteSnapshot['template'];
  if (template) {
    const { writing, title } = template;
    const { values, grids } = resolved;
    values['proposal.name'] = input.title;
    values['proposal.salesperson'] = input.salesperson;
    values['proposal.months'] = String(input.months);
    values['proposal.validity'] = input.validDays + ' dias';
    values['proposal.total'] = prices.total === null ? 'Pendente' : money(BigInt(prices.total));
    values['proposal.words'] = prices.words ?? 'Pendente';
    if (!noticeId) values['notice.object'] = prices.items.map((item) => item.description).join(', ');
    if (!manual) grids['proposal.items'] = proposalRows(prices, input.months);
    const check = inspect(
      writing.body,
      paper ?? { pieces: [], numbers: false, watermark: '' },
      resolved,
      writing.layout,
      ['company.name', 'company.cnpj'],
    );
    if (!check.used.includes('proposal.items'))
      throw new RequestInputError('Escolha um modelo com a variável Tabela de itens da proposta.');
    if (check.invalid.length) throw new RequestInputError(check.invalid.join(' '));
    used.push(...check.used);
    document = {
      title,
      writing: { ...writing, values: {} },
      grids: Object.fromEntries(Object.entries(grids).filter(([key]) => check.used.includes(key))),
      hasRepresentative: resolved.hasRepresentative,
      missing: check.missing.map(
        (key) => resolved.fields.find((field) => field.key === key)?.label ?? fieldName(key),
      ),
    };
  } else if (paper) {
    const check = inspect({ type: 'doc', content: [] }, paper, resolved);
    if (check.invalid.length || check.missing.length)
      throw new RequestInputError('Confira as variáveis obrigatórias do timbrado.');
    used.push(...check.used);
  }
  const values = Object.fromEntries(used.map((k) => [k, resolved.values[k] ?? '']));
  values['quote.unit'] = recipient.unitName ?? '';
  return {
    model: 1,
    template: document,
    input,
    prices,
    materials,
    solutions,
    paper,
    values,
    tableName: sheet?.name ?? '',
    pricing,
  };
}
