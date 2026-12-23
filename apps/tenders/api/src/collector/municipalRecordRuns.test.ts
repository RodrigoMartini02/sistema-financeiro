import assert from 'node:assert/strict';
import test from 'node:test';
import { isPncpTermsOutage } from './municipalRecordRuns';
import { PncpRequestError } from './pncpClient';

const failure = (details: Partial<ConstructorParameters<typeof PncpRequestError>[1]>) =>
  new PncpRequestError('A consulta falhou', { endpoint: 'termos', page: 1, attempts: 4, ...details });

test('a queda da API principal do PNCP nos termos pula as próximas consultas da revisão', () => {
  assert.equal(isPncpTermsOutage(failure({})), true);
  assert.equal(isPncpTermsOutage(failure({ timeout: true })), true);
  assert.equal(isPncpTermsOutage(failure({ status: 503 })), true);
  assert.equal(isPncpTermsOutage(failure({ status: 429 })), true);
});

test('prazo esgotado, resposta 4xx, outro endpoint ou outro erro não contam como queda', () => {
  assert.equal(isPncpTermsOutage(failure({ deadline: true })), false);
  assert.equal(isPncpTermsOutage(failure({ status: 404 })), false);
  assert.equal(isPncpTermsOutage(new PncpRequestError('x', { endpoint: 'contratos', page: 1, attempts: 4 })), false);
  assert.equal(isPncpTermsOutage(new Error('erro de conexão')), false);
});
