import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PNCP_ORIGIN, isOfficialPncpUrl, pncpPageUrl, publicPncpLink, readPncpEndpoints, servedPncpUrl,
} from './pncpEndpoints';
import { CollectorConfigError, loadCollectorConfig } from './collector/config';
import { isOfficialDocumentUrl } from './services/officialDocuments';
import { pncpAppReference } from './collector/pncpAppReferences';

const noEnvironment: NodeJS.ProcessEnv = {};
const bareDomain: NodeJS.ProcessEnv = { PNCP_BASE_URL: 'https://pncp.gov.br/api/consulta/' };

test('sem configuração, as duas APIs e os links usam www.pncp.gov.br', () => {
  assert.equal(DEFAULT_PNCP_ORIGIN, 'https://www.pncp.gov.br');
  assert.deepEqual(readPncpEndpoints(noEnvironment), {
    origin: 'https://www.pncp.gov.br',
    consultaBaseUrl: 'https://www.pncp.gov.br/api/consulta',
    mainApiBaseUrl: 'https://www.pncp.gov.br/api/pncp',
  });
});

test('PNCP_BASE_URL define a origem dos links e da API principal, sem barra final', () => {
  assert.deepEqual(readPncpEndpoints(bareDomain), {
    origin: 'https://pncp.gov.br',
    consultaBaseUrl: 'https://pncp.gov.br/api/consulta',
    mainApiBaseUrl: 'https://pncp.gov.br/api/pncp',
  });
  const split = readPncpEndpoints({ ...bareDomain, PNCP_API_BASE_URL: 'https://www.pncp.gov.br/api/pncp' });
  assert.equal(split.mainApiBaseUrl, 'https://www.pncp.gov.br/api/pncp');
  assert.equal(split.origin, 'https://pncp.gov.br');
});

test('endereço fora do PNCP, sem https ou com credenciais é recusado', () => {
  for (const value of ['https://pncp.example/api/consulta', 'http://www.pncp.gov.br/api/consulta',
    'https://user:secret@www.pncp.gov.br/api/consulta', 'https://www.pncp.gov.br:8443/api/consulta',
    'https://www.pncp.gov.br/api/consulta?x=1', 'não é url']) {
    assert.throws(() => readPncpEndpoints({ PNCP_BASE_URL: value }), /PNCP_BASE_URL/);
  }
  assert.throws(() => readPncpEndpoints({ PNCP_API_BASE_URL: 'https://evil.test/api/pncp' }), /PNCP_API_BASE_URL/);
  assert.throws(() => loadCollectorConfig({
    TENDERS_COLLECTOR_DATABASE_URL: 'postgres://coletor@localhost:5433/teste',
    PNCP_BASE_URL: 'https://pncp.example/api/consulta',
  }), CollectorConfigError);
});

test('os dois hosts oficiais são reconhecidos; parecidos não', () => {
  assert.equal(isOfficialPncpUrl(new URL('https://pncp.gov.br/app/editais/1')), true);
  assert.equal(isOfficialPncpUrl(new URL('https://www.pncp.gov.br/app/editais/1')), true);
  assert.equal(isOfficialPncpUrl(new URL('https://pncp.gov.br.evil.test/app')), false);
  assert.equal(isOfficialPncpUrl(new URL('https://evilpncp.gov.br/app')), false);
});

test('endereço gravado do PNCP é servido na origem configurada; os de outras fontes ficam iguais', () => {
  const stored = 'https://pncp.gov.br/api/pncp/v1/orgaos/07854402000100/contratos/2025/56/arquivos/1';
  assert.equal(servedPncpUrl(stored, noEnvironment),
    'https://www.pncp.gov.br/api/pncp/v1/orgaos/07854402000100/contratos/2025/56/arquivos/1');
  assert.equal(servedPncpUrl(stored, bareDomain), stored);
  const other = 'https://portal.tce.rs.gov.br/app/silicon-download/documento_contrato/1';
  assert.equal(servedPncpUrl(other, noEnvironment), other);
  assert.equal(publicPncpLink(null, noEnvironment), null);
  assert.equal(publicPncpLink('https://pncp.gov.br/app/editais/1/2026/2', noEnvironment), 'https://www.pncp.gov.br/app/editais/1/2026/2');
  assert.equal(pncpPageUrl('/app/contratos', noEnvironment), 'https://www.pncp.gov.br/app/contratos');
});

test('arquivos e páginas do PNCP com ou sem www continuam aceitos como oficiais', () => {
  const path = '/api/pncp/v1/orgaos/07854402000100/contratos/2025/56/termos/2/arquivos/1';
  assert.equal(isOfficialDocumentUrl(`https://pncp.gov.br${path}`), true);
  assert.equal(isOfficialDocumentUrl(`https://www.pncp.gov.br${path}`), true);
  assert.equal(isOfficialDocumentUrl(`https://pncp.gov.br.evil.test${path}`), false);
  const reference = { agencyCnpj: '07598691000116', year: 2026, sequence: 8 };
  assert.deepEqual(pncpAppReference('https://pncp.gov.br/app/contratos/07598691000116/2026/8', 'contratos'), reference);
  assert.deepEqual(pncpAppReference('https://www.pncp.gov.br/app/contratos/07598691000116/2026/8', 'contratos'), reference);
});
