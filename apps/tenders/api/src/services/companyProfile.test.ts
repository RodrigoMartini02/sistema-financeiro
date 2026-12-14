import assert from 'node:assert/strict';
import test from 'node:test';
import type { TendersDb } from '../collector/database';
import { normalizeCompanyLookup } from './companyLookup';
import { applyCompanyLookupPreview, previewCompanyLookup, readCompanyLookupSelection } from './companyProfile';

test('a revisão de CNPJ grava apenas os grupos escolhidos e exige nova consulta se o cadastro mudou', async () => {
  let current = {
    accountId: 24, document: '11222333000181', legalName: 'Empresa Ltda', name: 'Empresa', tradeName: 'Empresa',
    lookedUpAt: null as string | null, phone: '(11) 3000-0000', city: 'São Paulo', registrationStatus: null,
  };
  let writes = 0;
  let lookups = 0;
  const readRows = () => Promise.resolve([current]);
  const fakeDb = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => Object.assign(readRows(), { for: readRows }) }) }) }),
    update: () => ({
      set: (changes: Partial<typeof current>) => ({
        where: async () => {
          writes++;
          current = { ...current, ...changes };
        },
      }),
    }),
    transaction: async (run: (db: TendersDb) => Promise<unknown>) => run(fakeDb as unknown as TendersDb),
  };
  const db = fakeDb as unknown as TendersDb;
  const source = {
    async lookup(cnpj: string) {
      lookups++;
      assert.equal(cnpj, '11222333000181');
      return normalizeCompanyLookup({
        razao_social: 'Empresa Exemplo Ltda', descricao_situacao_cadastral: 'ATIVA', municipio: 'Campinas', ddd_telefone_1: '1131000000',
      });
    },
  };

  const now = new Date('2026-12-14T14:00:00Z');
  const secret = 'secret-for-company-preview-tests';
  const { company, revision } = await previewCompanyLookup(db, 24, source, now, secret);
  assert.equal(company.city, 'Campinas');
  assert.equal(company.registrationStatus?.code, 'ATIVA');
  assert.equal(writes, 0);

  const selection = readCompanyLookupSelection({ revision, groups: ['address'] });
  assert.ok(selection);
  await assert.rejects(applyCompanyLookupPreview(db, 25, now, selection, secret), { status: 409 });
  await assert.rejects(applyCompanyLookupPreview(db, 24, new Date('2026-12-14T14:05:01Z'), selection, secret), { status: 409 });
  await assert.rejects(applyCompanyLookupPreview(db, 24, now, { ...selection, revision: revision + 'x' }, secret), { status: 409 });
  assert.equal(writes, 0);
  const applied = await applyCompanyLookupPreview(db, 24, now, selection, secret);
  assert.equal(applied.city, 'Campinas');
  assert.equal(applied.legalName, 'Empresa Ltda');
  assert.equal(applied.phone, '(11) 3000-0000');
  assert.equal(applied.registrationStatus?.code, 'ATIVA');
  assert.equal(writes, 1);
  assert.equal(lookups, 1);

  await assert.rejects(applyCompanyLookupPreview(db, 24, now, selection, secret), { status: 409 });
  assert.equal(writes, 1);
  assert.throws(() => readCompanyLookupSelection({ revision, groups: ['unexpected'] }), { status: 400 });
});
