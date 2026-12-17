import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatMeasure, parseMeasure, updateBand, type DraftBand } from './pricingNumbers';

test('valores brasileiros preservam vazio, zero, centavos e precisão do fator', () => {
  const max = 999999999999999;
  assert.equal(parseMeasure('', 2, max), null);
  assert.equal(parseMeasure('0', 0, max), 0);
  assert.equal(parseMeasure('1.000.000,01', 2, max), 100000001);
  assert.equal(parseMeasure('1,3', 4, max), 13000);
  assert.equal(formatMeasure(123405, 2), '1.234,05');
  assert.equal(parseMeasure(formatMeasure(max, 2), 2, max), max);
  for (const invalid of ['1,123', '4.20', '-1', '3e4', '12..000'])
    assert.equal(parseMeasure(invalid, 2, max), undefined);
  assert.equal(parseMeasure('1,5', 0, max), undefined);
  assert.equal(parseMeasure('300', 0, 299), undefined);
});

test('início sugerido acompanha todos os dígitos e respeita faixas manuais e salvas', () => {
  let bands: DraftBand[] = [
    { key: 'a', min: 0, max: null, factor: 10000 },
    { key: 'b', min: null, max: null, factor: 10000, automaticMin: true },
    { key: 'c', min: 9001, max: null, factor: 10000 },
  ];
  for (const max of [5, 50, 500, 5000, null, 10000, 4000]) {
    bands = updateBand(bands, 'a', { max }, 10000);
    assert.equal(bands[1]?.min, max === null || max === 10000 ? null : max + 1);
  }
  bands = updateBand(bands, 'b', { min: 6000 }, 10000);
  bands = updateBand(bands, 'a', { max: 5000 }, 10000);
  bands = updateBand(bands, 'b', { max: 8500 }, 10000);
  assert.deepEqual(bands.map((band) => band.min), [0, 6000, 9001]);
});
