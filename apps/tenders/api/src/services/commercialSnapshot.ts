import { and, eq } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { studioVersions } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { getCustomer, noticeCustomer } from './customers';
import { resolveRecipient } from './commercialRecipient';
import { readCompanyProfile } from './companyProfile';
import { openStudio } from './documentStudio';
import { SETTINGS_ID } from './documentInput';
import { inspect, resolveDocumentFields } from './documentFields';
import { selectMaterials, selectProducts } from './commercialCatalog';
import { getSheet } from './commercialPrices';
import { quotePrices, type QuoteInput, type QuoteSnapshot } from './commercialQuote';
import { money, amountWords } from './commercialMoney';

async function letterhead(db: TendersDb, account: number, id: string) {
  if (id === 'company' || id === 'none') return null;
  const { payload } = await openStudio(db, account, id);
  if (payload.kind !== 'letterhead') throw new RequestInputError('Escolha um timbrado da conta.');
  return payload.paper;
}
export async function captureQuote(db: TendersDb, account: number, input: QuoteInput): Promise<QuoteSnapshot> {
  const { customerId, unitId, noticeId, tableId, version, date, materialIds, paperId } = input;
  const customer = await getCustomer(db, account, customerId);
  const unit = unitId ? await getCustomer(db, account, unitId) : undefined;
  const recipient = resolveRecipient(input, customer, unit);
  const link = noticeId ? await noticeCustomer(db, account, noticeId) : null;
  if (link?.customer && ![customerId, unitId].includes(link.customer.id))
    throw new RequestInputError('O edital está associado a outro cliente.');
  const sheet = await getSheet(db, account, tableId, version, date);
  const prices = quotePrices(sheet, input.population ?? null, input.months, input.lines);
  const ids = [...new Set(input.lines.flatMap((l) => l.components.map((c) => c.productId)))];
  await selectProducts(db, account, ids);
  const solutions = ids.map((id) => {
    const { name, profile } = sheet.products.find((p) => p.id === id)!;
    return { id, name, description: profile.description, features: profile.features };
  });
  const materials = await selectMaterials(db, account, materialIds);
  const company = await readCompanyProfile(db, account);
  const paper = await letterhead(db, account, paperId);
  const [settings] = await db
    .select({ payload: studioVersions.payload })
    .from(studioVersions)
    .where(
      and(eq(studioVersions.accountId, account), eq(studioVersions.id, SETTINGS_ID), eq(studioVersions.current, true)),
    );
  const resolved = resolveDocumentFields(
    date,
    settings?.payload.kind === 'settings' ? settings.payload : { kind: 'settings', fields: [], defaultId: 'company' },
    company,
    [],
    undefined,
    link ? { purchaseNumber: link.notice.number, modalityName: link.notice.mode } : undefined,
    undefined,
    {
      formatCnpj: (v) => v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5'),
      formatCep: (v) => v.replace(/^(\d{5})(\d{3})$/, '$1-$2'),
      formatIsoDate: (v) => v.slice(0, 10).split('-').reverse().join('/'),
      formatCpf: String,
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
    'customer.cnpj',
    'customer.department',
    'customer.contact',
    'customer.role',
    'date.long',
    'date.place',
    'date.today',
    'notice.number',
  ];
  if (paper) {
    const check = inspect({ type: 'doc', content: [] }, paper, resolved);
    if (check.invalid.length || check.missing.length)
      throw new RequestInputError('Confira as variáveis obrigatórias do timbrado.');
    used.push(...check.used);
  }
  const values = Object.fromEntries(used.map((k) => [k, resolved.values[k] ?? '']));
  values['quote.unit'] = recipient.unitName ?? '';
  return { model: 1, input, prices, materials, solutions, paper, values, tableName: sheet.name };
}
