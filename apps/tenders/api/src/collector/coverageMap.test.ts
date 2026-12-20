import assert from 'node:assert/strict';
import test from 'node:test';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { coverageGapsByState, coverageSources, plannedCoverageRows, PNCP_COVERAGE_SOURCE } from './coverageMap';
import { MunicipalSource } from './municipalSources';

const city = (code: string) => {
  const found = IBGE_MUNICIPALITIES.find((item) => item.code === code);
  assert.ok(found, `município ${code} ausente da lista do IBGE`);
  return found;
};

test('as fontes do mapa têm nomes únicos e incluem o PNCP e todos os TCEs integrados', () => {
  const ids = coverageSources().map((source) => source.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(PNCP_COVERAGE_SOURCE));
  for (const source of Object.values(MunicipalSource)) {
    assert.ok(ids.includes(source), `${source} fora do mapa`);
  }
});

test('o PNCP cobre todos os municípios da lista do IBGE', () => {
  const pncpRows = plannedCoverageRows().filter((row) => row.source === PNCP_COVERAGE_SOURCE);
  assert.equal(pncpRows.length, IBGE_MUNICIPALITIES.length);
});

test('cada município recebe as fontes que o cobrem; as bloqueadas entram como BLOQUEADA', () => {
  const florianopolis = plannedCoverageRows([city('4205407')]);
  assert.deepEqual(florianopolis.map((row) => [row.source, row.status]), [
    ['pncp', 'PENDENTE'],
    ['diario-dom-sc', 'PENDENTE'],
    ['tce-sc', 'BLOQUEADA'],
  ]);
  const rio = plannedCoverageRows([city('3304557')]).map((row) => row.source);
  assert.ok(!rio.includes(MunicipalSource.TceRj), 'a capital do RJ não está nos dados do TCE-RJ');
  assert.ok(rio.includes('diario-sigpub'));
});

test('as lacunas mostram, por UF, os municípios que dependem só do PNCP', () => {
  const gaps = coverageGapsByState();
  assert.equal(gaps.reduce((total, gap) => total + gap.municipalities, 0), IBGE_MUNICIPALITIES.length);
  const rs = gaps.find((gap) => gap.state === 'RS');
  assert.equal(rs?.onlyPncp.length, 0);
  const sp = gaps.find((gap) => gap.state === 'SP');
  assert.equal(sp?.withLocalSource, 0, 'SP ainda sem TCE integrado nem diário');
  const sc = gaps.find((gap) => gap.state === 'SC');
  assert.equal(sc?.onlyPncp.length, 0, 'o DOM/SC cobre SC mesmo com o TCE-SC bloqueado');
});
