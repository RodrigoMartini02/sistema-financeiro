import assert from 'node:assert/strict';
import test from 'node:test';
import { isCoveredPncpRecord, readTenderCoverage } from './coverage';

test('a cobertura aceita configuração explícita e rejeita valor inválido', () => {
  assert.equal(readTenderCoverage({}, 'municipal'), 'municipal');
  assert.equal(readTenderCoverage({ TENDERS_COVERAGE: ' national ' }, 'municipal'), 'national');
  assert.throws(() => readTenderCoverage({ TENDERS_COVERAGE: 'estadual' }), /TENDERS_COVERAGE/);
});

test('a cobertura municipal usa a esfera do órgão em vez da localização da unidade', () => {
  const record = { orgaoEntidade: { esferaId: ' m ' }, unidadeOrgao: { codigoIbge: 3550308 } };
  assert.equal(isCoveredPncpRecord('municipal', record), true);
  for (const esferaId of ['E', 'F', 'D', 'N', null]) {
    const outside = { ...record, orgaoEntidade: { esferaId } };
    assert.equal(isCoveredPncpRecord('municipal', outside), false);
    assert.equal(isCoveredPncpRecord('national', outside), true);
  }
  assert.equal(isCoveredPncpRecord('municipal', null), false);
});
