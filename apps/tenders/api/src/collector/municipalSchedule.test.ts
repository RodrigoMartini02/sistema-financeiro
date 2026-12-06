import assert from 'node:assert/strict';
import test from 'node:test';
import { dueMunicipalRefresh } from './municipalRefresh';
import { parseMunicipalRefresh } from './municipalSchedule';
import { tceRsDetailLink } from './tceRsSource';

test('agenda municipal resolve o ano em Brasília e valida órgão, intervalo e duplicidade', () => {
  const before = new Date('2027-01-01T02:30:00Z');
  const [item] = parseMunicipalRefresh('tce-rs:4305702:current:45601@1380', before);
  assert.equal(item?.window.year, 2026);
  assert.equal(item?.window.agencyCode, '45601');
  assert.equal(item?.cadenceMinutes, 1380);
  assert.equal(parseMunicipalRefresh('tce-pe:2611606:current@1380', new Date('2027-01-01T03:30:00Z'))[0]?.window.year, 2027);

  for (const bad of [
    'tce-rs:4305702:current@1380', 'tce-rj:3303302:current:45601@1380', 'tce-pe:2611606:2026@59',
    'tce-pe:2611606:2026@1440,tce-pe:2611606:current@1380',
  ]) assert.throws(() => parseMunicipalRefresh(bad, before));
});

test('marco e espera após falha são independentes por fonte e tipo de registro', () => {
  const now = new Date('2026-12-05T15:00:00Z');
  const queue = parseMunicipalRefresh('tce-pe:2611606:current@1380,tce-rj:3303302:current@1380', now);
  const state = new Map([
    ['tce-pe:2611606:2026/notices', { attemptedAt: '2026-12-05T14:30:00Z', failed: true }],
    ['tce-rj:3303302:2026/contracts', { confirmedAt: '2026-12-05T12:00:00Z' }],
  ]);
  assert.deepEqual(dueMunicipalRefresh(queue, state, now).map(({ key }) => key), [
    'tce-pe:2611606:2026/contracts', 'tce-rj:3303302:2026/notices',
  ]);
  assert.ok(dueMunicipalRefresh(queue, state, new Date('2026-12-05T15:30:00Z'))
    .some(({ key }) => key === 'tce-pe:2611606:2026/notices'));
});

test('agenda expande mais de mil recortes e preserva a cadência explícita', () => {
  const now = new Date('2026-12-05T15:00:00Z');
  const queue = parseMunicipalRefresh('tce-pr:4100103:current@1440,tce-pr:*:current@10080,tce-pr:*:2025@10080,tce-pr:*:2024@10080,tce-pe:2611606:current@1380', now);
  assert.ok(queue.length > 1_000);
  assert.equal(queue.filter(({ window }) => window.municipality.code === '4100103' && window.year === 2026).length, 1);
  assert.equal(queue.find(({ window }) => window.municipality.code === '4100103' && window.year === 2026)?.cadenceMinutes, 1_440);
  assert.equal(dueMunicipalRefresh(queue, new Map(), now)[1]?.key, 'tce-pe:2611606:2026/notices');
  assert.throws(() => parseMunicipalRefresh('tce-rs:*:current@10080', now));
  assert.throws(() => parseMunicipalRefresh('tce-pr:*:current@10080,tce-pr:*:2026@10080', now));
});

test('links do LicitaCon retornam somente endereços oficiais de detalhe', () => {
  const real = 'https://portal.tce.rs.gov.br/aplicprod/f?p=50500:10:0';
  assert.equal(tceRsDetailLink(real), real);
  assert.equal(tceRsDetailLink('https://outro.example/aplicprod/f?p=50500:10:0'), null);
  assert.equal(tceRsDetailLink('https://portal.tce.rs.gov.br/aplicprod/f?p=5000:10:0'), null);
});
