import assert from 'node:assert/strict';
import test from 'node:test';
import type { ContractAmendment } from '../types';
import { contractHistoryEntries } from './contractHistory';

const contract = {
  signedAt: '2025-02-01',
  publishedAt: '2025-02-03T13:00:00-03:00',
  originNoticeId: 47,
  originPncpLink: null,
};

function term(sequence: number, signedAt: string | null): ContractAmendment {
  return { sequence, signedAt, type: 'Termo Aditivo', number: String(sequence), endDate: null, addedValue: null, changesTerm: false };
}

test('ordena a data de cada evento e usa a sequência para termos da mesma data', () => {
  const entries = contractHistoryEntries(contract, { publishedAt: '2025-01-04T11:00:00-03:00' }, [
    term(5, '2025-02-02'), term(2, '2025-03-12'), term(4, null), term(3, '2025-03-12'),
  ]);

  assert.deepEqual(entries.map((entry) => [entry.kind === 'amendment' ? entry.term.sequence : entry.kind, entry.date]), [
    [3, '2025-03-12'], [2, '2025-03-12'], [5, '2025-02-02'], ['contract', '2025-02-01'], ['notice', '2025-01-04'], [4, null],
  ]);
});

test('mantém o edital com referência ao portal e não inventa datas para os registros', () => {
  const entries = contractHistoryEntries({
    ...contract, signedAt: null, originNoticeId: null, originPncpLink: 'https://pncp.gov.br/app/editais/exemplo',
  }, undefined, []);

  assert.deepEqual(entries.map(({ kind, date }) => [kind, date]), [['contract', '2025-02-03'], ['notice', null]]);
});

test('mantém o edital arquivado e chaves independentes para termos municipais sem sequencial', () => {
  const entries = contractHistoryEntries({ ...contract, originNoticeId: null, archivedOriginFiles: true }, undefined, [
    { ...term(1, '2025-02-03'), sequence: null, id: 'tce:um' },
    { ...term(1, '2025-02-04'), sequence: null, id: 'tce:dois' },
  ]);
  assert.deepEqual(entries.map(({ key }) => key), ['amendment-tce:dois', 'amendment-tce:um', 'contract', 'notice']);
});

test('ordena o ato pela publicação quando a assinatura ainda é desconhecida', () => {
  const entries = contractHistoryEntries(contract, undefined, [
    { ...term(2, null), id: 'dom-sc:8723263', publishedAt: '2026-09-18' },
    { ...term(1, '2026-01-08'), id: 'dom-sc:7951752', publishedAt: '2026-02-02' },
  ]);
  assert.deepEqual(entries.slice(0, 2).map(({ key, date }) => [key, date]), [
    ['amendment-dom-sc:8723263', '2026-09-18'], ['amendment-dom-sc:7951752', '2026-01-08'],
  ]);
});
