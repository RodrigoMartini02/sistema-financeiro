import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { MAX_AMOUNT, RequestInputError } from '../utils/requestInput';

const API = 'https://api.pluggy.ai';
const KEY_LIFETIME = 110 * 60 * 1000;
const BANK_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const pluggyId = z.string().uuid();
const optionalText = z.string().nullish();
const timestamp = z.string().datetime({ offset: true });
const itemShape = z.object({
  id: pluggyId,
  status: z.string(),
  executionStatus: optionalText,
  consentExpiresAt: timestamp.nullish(),
  error: z.object({ code: optionalText }).nullish(),
  connector: z.object({ name: z.string() }),
});
const accountShape = z.object({
  id: pluggyId,
  itemId: pluggyId,
  type: z.string(),
  subtype: optionalText,
  currencyCode: optionalText,
  taxNumber: optionalText,
  number: optionalText,
  marketingName: optionalText,
  name: z.string(),
  bankData: z.object({ transferNumber: optionalText }).nullish(),
});
const participant = z.object({
  documentNumber: z.object({ type: optionalText, value: optionalText }).nullish(),
}).nullish();
const transactionShape = z.object({
  id: pluggyId,
  accountId: pluggyId,
  providerId: optionalText,
  description: z.string(),
  date: z.union([timestamp, z.string().date()]),
  amount: z.number().finite(),
  type: z.enum(['CREDIT', 'DEBIT']),
  status: optionalText,
  currencyCode: optionalText,
  operationType: optionalText,
  paymentData: z.object({
    payer: participant,
    receiver: participant,
    paymentMethod: optionalText,
  }).nullish(),
});
export type PluggyTransaction = z.infer<typeof transactionShape>;

const uuidList = z.array(pluggyId).min(1).max(1000);
const noticeBase = z.object({ eventId: pluggyId, itemId: pluggyId, clientId: pluggyId.optional() });
export const pluggyNotice = z.discriminatedUnion('event', [
  noticeBase.extend({
    event: z.literal('transactions/created'),
    accountId: pluggyId,
    transactionsCreatedAtFrom: timestamp,
  }),
  noticeBase.extend({ event: z.literal('transactions/updated'), accountId: pluggyId, transactionIds: uuidList }),
  noticeBase.extend({ event: z.literal('transactions/deleted'), accountId: pluggyId, transactionIds: uuidList }),
  noticeBase.extend({ event: z.literal('item/updated') }),
  noticeBase.extend({ event: z.literal('item/error') }),
  noticeBase.extend({ event: z.literal('item/deleted') }),
]);

export function pluggySettings() {
  const ownerId = Number(process.env['PLUGGY_OWNER_USER_ID']);
  const clientId = process.env['PLUGGY_CLIENT_ID']?.trim();
  const clientSecret = process.env['PLUGGY_CLIENT_SECRET']?.trim();
  const webhookSecret = process.env['PLUGGY_WEBHOOK_SECRET']?.trim();
  if (!Number.isSafeInteger(ownerId) || ownerId <= 0 || !clientId || !clientSecret || !webhookSecret) return null;
  return { ownerId, clientId, clientSecret, webhookSecret };
}

export function verifyPluggySignature(body: Buffer, header: string | undefined, secret: string, now = Date.now()) {
  const fields = header?.match(/^t=(\d+),v1=([0-9a-f]{64})$/);
  if (!fields || Math.abs(now / 1000 - Number(fields[1])) > 300) return false;
  const expected = createHmac('sha256', secret).update(fields[1] + '.').update(body).digest();
  return timingSafeEqual(expected, Buffer.from(fields[2]!, 'hex'));
}

export class PluggyApiError extends Error {
  constructor(readonly status: number) {
    super('A Pluggy não respondeu com os dados esperados.');
  }
}

let cachedKey: { value: string; expires: number } | undefined;
let pendingKey: Promise<string> | undefined;

async function getKey() {
  if (cachedKey && cachedKey.expires > Date.now()) return cachedKey.value;
  if (pendingKey) return pendingKey;
  const settings = pluggySettings();
  if (!settings) throw new PluggyApiError(503);
  pendingKey = (async () => {
    const response = await fetch(API + '/auth', {
      method: 'POST', redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: settings.clientId, clientSecret: settings.clientSecret }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new PluggyApiError(response.status);
    const credentials = z.object({ apiKey: z.string().min(1) }).safeParse(await response.json());
    if (!credentials.success) throw new PluggyApiError(502);
    const { apiKey } = credentials.data;
    cachedKey = { value: apiKey, expires: Date.now() + KEY_LIFETIME };
    return apiKey;
  })();
  try {
    return await pendingKey;
  } finally {
    pendingKey = undefined;
  }
}

async function pluggyGet<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const request = (key: string) => fetch(API + path, {
    headers: { 'X-API-KEY': key }, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  const key = await getKey();
  let response = await request(key);
  if (response.status === 401) {
    if (cachedKey?.value === key) cachedKey = undefined;
    response = await request(await getKey());
  }
  if (!response.ok) throw new PluggyApiError(response.status);
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) throw new PluggyApiError(502);
  return parsed.data;
}

export async function getPersonalItem(itemId: string) {
  const item = await pluggyGet('/items/' + itemId, itemShape);
  if (item.id !== itemId || item.connector.name.replace(/\s+/g, '').toLowerCase() !== 'meupluggy') {
    throw new RequestInputError('Escolha o conector MeuPluggy no painel da Pluggy.');
  }
  return item;
}

export function connectionStatus(item: z.infer<typeof itemShape>) {
  if ((item.consentExpiresAt && Date.parse(item.consentExpiresAt) <= Date.now())
      || item.executionStatus === 'USER_AUTHORIZATION_EXPIRED' || item.error?.code === 'USER_AUTHORIZATION_EXPIRED'
      || ['LOGIN_ERROR', 'WAITING_USER_ACTION', 'WAITING_USER_INPUT', 'OUTDATED'].includes(item.status)) {
    return 'action_required' as const;
  }
  if (item.status === 'UPDATED') return 'active' as const;
  if (item.status === 'UPDATING' || item.status === 'LOGIN_IN_PROGRESS') return 'waiting' as const;
  return 'error' as const;
}

export function pluggyCpf(value: string | null | undefined) {
  if (!value || !/^[\d.\s-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  return digits.length === 11 ? digits : null;
}

export async function readBankAccounts(itemId: string, cpf: string | null) {
  const item = await getPersonalItem(itemId);
  if (connectionStatus(item) !== 'active') {
    throw new RequestInputError('Aguarde a coleta de dados ou confira a autorização no Meu Pluggy.', 409);
  }
  const accounts: { id: string; label: string; fingerprint: string | null }[] = [];
  for (let page = 1; ; page += 1) {
    const data = await pluggyGet(
      '/accounts?' + new URLSearchParams({ itemId, page: String(page) }),
      z.object({ results: z.array(accountShape), totalPages: z.number().int().nonnegative() }),
    );
    for (const account of data.results) {
      if (account.itemId !== itemId || account.type !== 'BANK' || account.subtype !== 'CHECKING_ACCOUNT'
          || account.currencyCode !== 'BRL') continue;
      const bankCpf = pluggyCpf(account.taxNumber);
      if (bankCpf && cpf && bankCpf !== cpf) continue;
      const transferNumber = account.bankData?.transferNumber?.trim() ?? '';
      const fingerprint = /^[\d/\s.-]+$/.test(transferNumber) && transferNumber.replace(/\D/g, '').length >= 8
        ? createHash('sha256').update(transferNumber.replace(/[^\d/]/g, '')).digest('hex')
        : null;
      const suffix = account.number?.replace(/\D/g, '').slice(-4);
      accounts.push({
        id: account.id,
        label: ((account.marketingName || account.name).slice(0, 105) + (suffix ? ' • ' + suffix : '')).trim(),
        fingerprint,
      });
    }
    if (page >= data.totalPages) return { accounts, consentExpiresAt: item.consentExpiresAt ?? null };
  }
}

export async function* readBankTransactions(accountId: string, filters: Record<string, string>) {
  let query: string | null = '?' + new URLSearchParams({ ...filters, accountId });
  const cursors = new Set<string>();
  while (query !== null) {
    if (!query.startsWith('?') || cursors.has(query) || new URLSearchParams(query).get('accountId') !== accountId) {
      throw new PluggyApiError(502);
    }
    cursors.add(query);
    const page: { results: PluggyTransaction[]; next: string | null } = await pluggyGet(
      '/v2/transactions' + query,
      z.object({ results: z.array(transactionShape), next: z.string().nullable() }),
    );
    if (page.results.some((transaction) => transaction.accountId !== accountId)) throw new PluggyApiError(502);
    yield page.results;
    query = page.next;
  }
}

export function descriptionKey(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeBankTransaction(source: PluggyTransaction, cpf: string | null) {
  const amount = Math.abs(source.amount);
  if (amount < 0.005 || amount > MAX_AMOUNT || (source.currencyCode && source.currencyCode !== 'BRL')) return null;
  const day = source.date.length === 10 ? source.date : BANK_DATE.format(new Date(source.date));
  const description = source.description.trim().slice(0, 255) || 'Movimentação bancária';
  const key = descriptionKey(description);
  const method = source.paymentData?.paymentMethod || source.operationType || null;
  const payer = source.paymentData?.payer?.documentNumber;
  const receiver = source.paymentData?.receiver?.documentNumber;
  const ownTransfer = !!cpf && ['PIX', 'TED', 'DOC', 'TRANSFERENCIA_MESMA_INSTITUICAO'].includes(method ?? '')
    && payer?.type === 'CPF' && receiver?.type === 'CPF'
    && pluggyCpf(payer.value) === cpf && pluggyCpf(receiver.value) === cpf;
  const needsReview = /\b(estorno|reembolso|fatura|devolucao|chargeback|resgate|aplicacao|investimento|transferencia)\b/.test(key)
    || /\b(pagamento|pgto|pagt)\b.*\bcartao\b/.test(key)
    || /^(pix( (recebido|enviado|transferido|entrada|saida|credito|debito))*|pagamento|movimentacao bancaria)$/.test(key)
    || ['ESTORNO', 'PAGAMENTO_FATURA', 'TRANSFERENCIA_MESMA_INSTITUICAO', 'APLICACAO', 'RESGATE_APLIC_FINANCEIRA', 'TED', 'DOC']
      .includes(method ?? '');
  return {
    externalId: source.id,
    providerId: source.providerId ?? null,
    description,
    descriptionKey: key,
    amount: amount.toFixed(2),
    date: day,
    direction: source.type === 'CREDIT' ? 'credit' as const : 'debit' as const,
    method,
    kind: ownTransfer ? 'own_transfer' as const : needsReview ? 'review' as const : 'ordinary' as const,
    bankStatus: source.status === 'POSTED' ? 'posted' as const : 'pending' as const,
  };
}
