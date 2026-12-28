import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { addCalendarDays } from '../collector/dates';
import type { TendersDb } from '../collector/database';
import { closeLocalTestDatabase, createTestAccount, databaseTestsSkipReason, withRollback } from '../collector/dbTestSupport';
import { users } from '../db/identity';
import { tenderDocuments, tenderPeople } from '../db/schema';
import { needsPowerOfAttorney, type PersonRole } from '../domains';
import { addAccountMember, testCpf, type TestAccount } from './apiTestSupport';
import { listRequiredDocuments, type RequiredDocument } from './requiredDocuments';
import { addAccountingYear } from './vaultDocuments';

// Documentos obrigatórios por usuário (task F, parte F2): o banco é o local, numa transação desfeita.

const TODAY = '2026-11-11';
const NOW = new Date(`${TODAY}T12:00:00-03:00`);
const inDays = (days: number) => addCalendarDays(TODAY, days);
let fileCounter = 0;

async function addDocument(tx: TendersDb, accountId: number, type: string, options: {
  personId?: number; validUntil?: string | null; superseded?: boolean; accountingYear?: number;
} = {}) {
  fileCounter += 1;
  const validUntil = options.validUntil === undefined ? inDays(200) : options.validUntil;
  await tx.insert(tenderDocuments).values({
    accountId, type, personId: options.personId ?? null, issuedOn: addCalendarDays(validUntil ?? TODAY, -30), validUntil,
    accountingYear: options.accountingYear ?? null, supersededAt: options.superseded ? NOW.toISOString() : null,
    fileKey: `documentos/${accountId}/obrigatorio-${fileCounter}.pdf`, fileName: 'a.pdf', fileType: 'application/pdf', fileSize: 10,
  });
}

async function addPerson(tx: TendersDb, account: TestAccount, name: string, cpfSeed: number, roles: PersonRole[], userId: number | null = null) {
  const [row] = await tx.insert(tenderPeople)
    .values({ accountId: account.accountId, name, cpf: testCpf(cpfSeed), roles, userId }).returning({ id: tenderPeople.id });
  assert.ok(row);
  return row.id;
}

const titularOf = (account: TestAccount) => ({ accountId: account.accountId, userId: account.ownerId, role: 'TITULAR' as const });
const summary = (items: RequiredDocument[]) => items.map((item) =>
  [item.type, item.personName, item.status, ...(item.needsPerson ? ['ficha'] : [])].filter((part) => part !== null).join(' · '));

async function completeCompany(tx: TendersDb, account: TestAccount) {
  for (const type of ['CARTAO_CNPJ', 'CONTRATO_SOCIAL', 'BALANCO']) await addDocument(tx, account.accountId, type);
}

test('procuração: só do Representante que não é sócio-administrador', () => {
  assert.equal(needsPowerOfAttorney(['REPRESENTANTE']), true);
  assert.equal(needsPowerOfAttorney(['SOCIO', 'REPRESENTANTE']), true);
  assert.equal(needsPowerOfAttorney(['SOCIO_ADMINISTRADOR', 'REPRESENTANTE']), false);
  assert.equal(needsPowerOfAttorney(['SOCIO']), false);
});

describe('documentos obrigatórios (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('titular sem nada: os três da empresa e a própria ficha; ao anexar, a pendência some', () => withRollback(async (tx) => {
    const account = await createTestAccount(tx, 'obrigatorios-vazio');
    const empty = await listRequiredDocuments(tx, titularOf(account), NOW);
    assert.deepEqual(summary(empty.items), [
      'CARTAO_CNPJ · MISSING', 'CONTRATO_SOCIAL · MISSING', 'BALANCO · MISSING', 'DOCUMENTO_PESSOAL · MISSING · ficha',
    ]);
    assert.equal(empty.pending, 4);

    await completeCompany(tx, account);
    const own = await addPerson(tx, account, 'Titular', 300, ['EQUIPE'], account.ownerId);
    assert.deepEqual(summary((await listRequiredDocuments(tx, titularOf(account), NOW)).items).at(-1), 'DOCUMENTO_PESSOAL · Titular · MISSING');
    await addDocument(tx, account.accountId, 'DOCUMENTO_PESSOAL', { personId: own });
    const done = await listRequiredDocuments(tx, titularOf(account), NOW);
    assert.equal(done.pending, 0);
    assert.ok(done.items.every(({ status, validUntil }) => status === 'OK' && validUntil === inDays(200)));
  }));

  test('titular sócio: a ficha do quadro com o CPF dele basta; sócios sem login contam para o titular', () => withRollback(async (tx) => {
    const account = await createTestAccount(tx, 'obrigatorios-socio');
    await completeCompany(tx, account);
    await tx.update(users).set({ document: testCpf(310) }).where(eq(users.id, account.ownerId));
    const titularSheet = await addPerson(tx, account, 'Ana Titular', 310, ['SOCIO_ADMINISTRADOR', 'REPRESENTANTE']);
    const partner = await addPerson(tx, account, 'Bruno Sócio', 311, ['SOCIO', 'REPRESENTANTE']);
    await addDocument(tx, account.accountId, 'DOCUMENTO_PESSOAL', { personId: titularSheet });
    const view = await listRequiredDocuments(tx, titularOf(account), NOW);
    assert.deepEqual(summary(view.items).slice(3), [
      'DOCUMENTO_PESSOAL · Ana Titular · OK',
      'DOCUMENTO_PESSOAL · Bruno Sócio · MISSING',
      'PROCURACAO · Bruno Sócio · MISSING',
    ], 'sem a pendência de cadastrar a ficha; o sócio-administrador não precisa de procuração');
    assert.equal(view.pending, 2);
    assert.equal(view.items.find(({ personName }) => personName === 'Bruno Sócio')?.personId, partner);
  }));

  test('dependente: só a própria ficha, sem contar para o titular; sem ficha, precisa cadastrá-la', () => withRollback(async (tx) => {
    const account = await createTestAccount(tx, 'obrigatorios-dependente');
    const withSheet = await addAccountMember(tx, account, 'obrigatorios-dep', { access: true });
    const withoutSheet = await addAccountMember(tx, account, 'obrigatorios-dep-sem', { access: true });
    await completeCompany(tx, account);
    await addDocument(tx, account.accountId, 'DOCUMENTO_PESSOAL', { personId: await addPerson(tx, account, 'Titular', 320, ['EQUIPE'], account.ownerId) });
    const sheet = await addPerson(tx, account, 'Carla Dependente', 321, ['REPRESENTANTE'], withSheet);
    const dependent = { accountId: account.accountId, userId: withSheet, role: 'DEPENDENTE' as const };

    assert.equal((await listRequiredDocuments(tx, titularOf(account), NOW)).pending, 0, 'a ficha com login é do dependente');
    assert.deepEqual(summary((await listRequiredDocuments(tx, dependent, NOW)).items), [
      'DOCUMENTO_PESSOAL · Carla Dependente · MISSING', 'PROCURACAO · Carla Dependente · MISSING',
    ]);
    await addDocument(tx, account.accountId, 'DOCUMENTO_PESSOAL', { personId: sheet });
    await addDocument(tx, account.accountId, 'PROCURACAO', { personId: sheet, validUntil: inDays(-1) });
    assert.deepEqual(summary((await listRequiredDocuments(tx, dependent, NOW)).items), [
      'DOCUMENTO_PESSOAL · Carla Dependente · OK', 'PROCURACAO · Carla Dependente · EXPIRED',
    ], 'procuração vencida bloqueia só o dependente');
    assert.equal((await listRequiredDocuments(tx, titularOf(account), NOW)).pending, 0);
    assert.deepEqual(summary((await listRequiredDocuments(tx, { ...dependent, userId: withoutSheet }, NOW)).items), [
      'DOCUMENTO_PESSOAL · MISSING · ficha',
    ]);
  }));

  test('situação: vencendo ainda vale, vencido não, via substituída não conta e qualquer balanço não vencido basta', () => withRollback(async (tx) => {
    const account = await createTestAccount(tx, 'obrigatorios-situacao');
    const other = await createTestAccount(tx, 'obrigatorios-situacao-outra');
    await addDocument(tx, account.accountId, 'CARTAO_CNPJ', { validUntil: TODAY });
    await addDocument(tx, account.accountId, 'CONTRATO_SOCIAL', { validUntil: inDays(-1) });
    await addDocument(tx, account.accountId, 'CONTRATO_SOCIAL', { validUntil: inDays(90), superseded: true });
    for (const year of [2024, 2025]) await addAccountingYear(tx, account.accountId, year);
    await addDocument(tx, account.accountId, 'BALANCO', { accountingYear: 2024, validUntil: inDays(-100) });
    await addDocument(tx, account.accountId, 'BALANCO', { accountingYear: 2025, validUntil: inDays(3) });
    await completeCompany(tx, other);
    const view = await listRequiredDocuments(tx, titularOf(account), NOW);
    assert.deepEqual(summary(view.items).slice(0, 3), ['CARTAO_CNPJ · OK', 'CONTRATO_SOCIAL · EXPIRED', 'BALANCO · OK']);
    assert.equal(view.items[1]?.validUntil, inDays(-1), 'a via substituída não entra');
    assert.equal(view.items[2]?.validUntil, inDays(3));
    assert.deepEqual(summary((await listRequiredDocuments(tx, titularOf(other), NOW)).items).slice(0, 3),
      ['CARTAO_CNPJ · OK', 'CONTRATO_SOCIAL · OK', 'BALANCO · OK'], 'cada conta tem os seus');
  }));

  test('sem vencimento cumpre o item, mesmo ao lado de uma via vencida; a substituída continua fora', () => withRollback(async (tx) => {
    const account = await createTestAccount(tx, 'obrigatorios-sem-vencimento');
    await addDocument(tx, account.accountId, 'CONTRATO_SOCIAL', { validUntil: null });
    await addAccountingYear(tx, account.accountId, 2024);
    await addDocument(tx, account.accountId, 'BALANCO', { accountingYear: 2024, validUntil: inDays(-100) });
    await addDocument(tx, account.accountId, 'BALANCO', { accountingYear: 2024, validUntil: null });
    await addDocument(tx, account.accountId, 'CARTAO_CNPJ', { validUntil: null, superseded: true });
    const view = await listRequiredDocuments(tx, titularOf(account), NOW);
    assert.deepEqual(view.items.slice(0, 3).map(({ type, status, validUntil }) => [type, status, validUntil]), [
      ['CARTAO_CNPJ', 'MISSING', null], ['CONTRATO_SOCIAL', 'OK', null], ['BALANCO', 'OK', null],
    ]);
  }));
});
