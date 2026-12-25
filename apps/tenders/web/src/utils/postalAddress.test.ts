import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { PostalCodeNotFound, fillEmptyAddress, findPostalAddress } from './postalAddress';

// A busca do CEP no ViaCEP com a rede simulada, e a regra de só preencher o que está vazio.

const realFetch = globalThis.fetch;
const calls: string[] = [];

function answer(status: number, body: unknown) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  calls.length = 0;
});

test('CEP válido devolve logradouro, bairro, cidade e UF', async () => {
  answer(200, { cep: '88801-600', logradouro: 'Rua Exemplo', bairro: 'Centro', localidade: 'Criciúma', uf: 'SC' });
  assert.deepEqual(await findPostalAddress('88801600'),
    { street: 'Rua Exemplo', district: 'Centro', city: 'Criciúma', state: 'SC' });
  assert.deepEqual(calls, ['https://viacep.com.br/ws/88801600/json/']);
});

test('CEP geral da cidade vem sem logradouro e bairro', async () => {
  answer(200, { cep: '88800-000', logradouro: '', bairro: '', localidade: 'Criciúma', uf: 'SC' });
  assert.deepEqual(await findPostalAddress('88800000'), { street: '', district: '', city: 'Criciúma', state: 'SC' });
});

test('CEP que o ViaCEP não conhece é "não encontrado"; resposta com erro é falha da consulta', async () => {
  answer(200, { erro: 'true' });
  await assert.rejects(findPostalAddress('00000000'), (error) => error instanceof PostalCodeNotFound);
  answer(503, {});
  await assert.rejects(findPostalAddress('88801600'), (error) => error instanceof Error && !(error instanceof PostalCodeNotFound));
});

test('CEP sem 8 dígitos é recusado sem chamar a rede', async () => {
  answer(200, {});
  await assert.rejects(findPostalAddress('8880160'), /oito dígitos/);
  assert.deepEqual(calls, []);
});

test('preenche só os campos vazios e ignora o que veio em branco', () => {
  const found = { street: 'Rua Exemplo', district: 'Centro', city: 'Criciúma', state: 'SC' };
  assert.deepEqual(fillEmptyAddress({ street: '', district: null, city: 'Içara', state: undefined }, found),
    { street: 'Rua Exemplo', district: 'Centro', state: 'SC' });
  assert.deepEqual(fillEmptyAddress({ street: '  ' }, { ...found, district: '' }),
    { street: 'Rua Exemplo', city: 'Criciúma', state: 'SC' });
});
