import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Client } from 'pg';
import type { ObjectStorage } from '../objectStorage';
import * as schema from '../db/schema';
import { getQuote, listQuotes } from './commercialQuotes';
import { getProduct, selectMaterials, selectProducts } from './commercialCatalog';
import { commercialDownload, commercialPreview } from './commercialFiles';
import { getSheet } from './commercialPrices';
import { readRecipient } from './commercialRecipient';
import { searchCustomers } from './customers';

test('link comercial usa nome e prazo do cofre, sem assinar arquivo de outra conta', async () => {
  const id = randomUUID();
  const client = {
    query: async (_query: unknown, params: unknown[]) => ({
      rows: params[0] === 71 && params[1] === id ? [['folder.pdf']] : [],
    }),
  } as unknown as Client;
  const db = drizzle(client, { schema });
  const calls: string[] = [];
  const storage = {
    signedGetUrl: async (key: string, seconds: number) => {
      calls.push(key);
      assert.equal(seconds, 120);
      return 'https://exemplo.test/arquivo';
    },
  } as unknown as ObjectStorage;
  await assert.rejects(commercialDownload(db, storage, 92, id), { status: 404 });
  const result = await commercialDownload(db, storage, 71, id);
  assert.equal(result.name, 'folder.pdf');
  assert.equal(result.expiresInSeconds, 120);
  assert.deepEqual(calls, ['commercial/71/' + id]);
});

// Intercepta o SQL gerado pelo driver, sem pool, credencial ou conexão. Os testes .db verificam o PostgreSQL.
test('comercial restringe cada tabela consultada à conta autenticada, mesmo ao trocar o ID', async () => {
  const foreignId = randomUUID();
  const calls: { sql: string; params: unknown[] }[] = [];
  const client = {
    query: async (query: { text: string }, params: unknown[]) => {
      calls.push({ sql: query.text, params });
      return { rows: [] };
    },
  } as unknown as Client;
  const db = drizzle(client, { schema });
  for (const account of [71, 92]) {
    calls.length = 0;
    await assert.rejects(readRecipient(db, account, { customerId: foreignId }), { status: 404 });
    await assert.rejects(selectProducts(db, account, [foreignId]), { status: 400 });
    await assert.rejects(selectMaterials(db, account, [foreignId]), { status: 400 });
    await assert.rejects(commercialDownload(db, null, account, foreignId), { status: 404 });
    await assert.rejects(getSheet(db, account, foreignId, 1), { status: 404 });
    await assert.rejects(getProduct(db, account, foreignId), { status: 404 });
    await assert.rejects(commercialPreview(db, null, account, foreignId), { status: 404 });
    await assert.rejects(getQuote(db, account, foreignId, '2026-01-01'), { status: 404 });
    assert.deepEqual(await listQuotes(db, account, '2026-01-01', { page: 0, q: '', customerId: foreignId }), []);
    assert.deepEqual(await searchCustomers(db, account, '', false, 0, foreignId), []);
    assert.match(calls.at(-1)!.sql, /"principal_id" = \$\d+/);
    assert.equal(calls.length, 10);
    for (const { sql, params } of calls) {
      const sources = sql.matchAll(/(?:from|join) "licitacoes"\."(\w+)"/g);
      const tables = Array.from(sources, (m) => m[1]!);
      assert.ok(tables.length);
      assert.ok(params.includes(foreignId));
      for (const name of tables) {
        const match = sql.match(new RegExp('"' + name + '"\\."conta_id" = \\$(\\d+)'));
        assert.ok(match, name);
        assert.equal(params[Number(match[1]) - 1], account);
      }
    }
  }
});
