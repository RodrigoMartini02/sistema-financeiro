import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { normalizeBankTransaction, pluggyCpf, readBankTransactions, verifyPluggySignature, type PluggyTransaction } from './pluggy';

const ID = '8b94ff39-f2df-4770-a1d2-1b74c11ec8cd';
const ACCOUNT = '72c738ff-45c7-46fa-973a-6d33df73654b';
const base: PluggyTransaction = {
  id: ID, accountId: ACCOUNT, description: 'Compra Débito', date: '2026-12-02T01:30:00.000Z',
  amount: -120.45, type: 'DEBIT', currencyCode: 'BRL', operationType: 'CARTAO', status: 'POSTED',
};

test('uses the movement direction, rounds money, and uses the local statement date', () => {
  const entry = normalizeBankTransaction(base, null);
  assert.equal(entry?.date, '2026-12-01');
  assert.equal(entry?.direction, 'debit');
  assert.equal(entry?.amount, '120.45');
  assert.equal(entry?.descriptionKey, 'compra debito');
  assert.equal(entry?.bankStatus, 'posted');
  assert.equal(normalizeBankTransaction({ ...base, date: '2026-12-02', status: 'PENDING' }, null)?.date, '2026-12-02');
  assert.equal(normalizeBankTransaction({ ...base, status: 'PENDING' }, null)?.bankStatus, 'pending');
  assert.equal(normalizeBankTransaction({ ...base, currencyCode: 'USD' }, null), null);
});

test('distinguishes confirmed own transfers, third-party Pix and bills requiring review', () => {
  const cpf = pluggyCpf('123.456.789-00');
  const participant = { documentNumber: { type: 'CPF', value: '123.456.789-00' } };
  const ownTransfer = normalizeBankTransaction({
    ...base, description: 'Pix enviado', operationType: 'PIX',
    paymentData: { payer: participant, receiver: participant },
  }, cpf);
  assert.equal(ownTransfer?.kind, 'own_transfer');
  assert.equal(ownTransfer?.method, 'PIX');
  const regularPix = normalizeBankTransaction({
    ...base, operationType: 'PIX', paymentData: { payer: participant },
  }, cpf);
  assert.equal(regularPix?.kind, 'ordinary');
  assert.equal(normalizeBankTransaction({ ...base, description: 'Pix enviado', operationType: 'PIX' }, cpf)?.kind, 'review');
  assert.equal(normalizeBankTransaction({ ...base, description: 'Pgto cartão internacional' }, cpf)?.kind, 'review');
  assert.equal(normalizeBankTransaction({ ...base, description: 'Estorno da compra' }, cpf)?.kind, 'review');
  assert.equal(pluggyCpf('***.456.789-**'), null);
});

test('checks the exact bytes and timestamp of a signed notification', () => {
  const body = Buffer.from('{"event":"item/updated"}');
  const secret = 'signing-test-key';
  const now = 1_800_000_000_000;
  const t = String(now / 1000);
  const digest = createHmac('sha256', secret).update(t + '.').update(body).digest('hex');
  const header = 't=' + t + ',v1=' + digest;
  assert.equal(verifyPluggySignature(body, header, secret, now), true);
  assert.equal(verifyPluggySignature(Buffer.concat([body, Buffer.from(' ')]), header, secret, now), false);
  assert.equal(verifyPluggySignature(body, header, secret, now + 301_000), false);
  assert.equal(verifyPluggySignature(body, undefined, secret, now), false);
});

test('reads transaction pages over the fixed API host with the returned cursor', async (t) => {
  const settings: Record<string, string> = {
    PLUGGY_OWNER_USER_ID: '1', PLUGGY_CLIENT_ID: ID, PLUGGY_CLIENT_SECRET: 'test', PLUGGY_WEBHOOK_SECRET: 'test',
  };
  for (const [key, value] of Object.entries(settings)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const fetched: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://api.pluggy.ai');
    fetched.push(url);
    if (url.pathname === '/auth') return Response.json({ apiKey: 'test-key' });
    assert.equal(url.pathname, '/v2/transactions');
    assert.equal(url.searchParams.get('accountId'), ACCOUNT);
    return Response.json({
      results: [base],
      next: url.searchParams.has('after') ? null : '?accountId=' + ACCOUNT + '&after=opaque',
    });
  });
  const results: string[] = [];
  for await (const page of readBankTransactions(ACCOUNT, { dateFrom: '2026-11-01' })) {
    results.push(...page.map((movement) => movement.id));
  }
  assert.deepEqual(results, [ID, ID]);
  assert.equal(fetched[1]?.searchParams.get('dateFrom'), '2026-11-01');
  assert.equal(fetched[2]?.searchParams.get('after'), 'opaque');
});
