import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TendersDb } from '../collector/database';
import { readContractSearchRequest, readNoticeSearchRequest } from '../routes/requestReaders';
import { RequestInputError } from '../utils/requestInput';
import { readPncpLiveContract } from './pncpLiveClient';
import { contractOfficialRequirements, noticeOfficialRequirements, resolvePncpNotice, searchPncpLiveContracts, searchPncpLiveNotices } from './pncpLiveSearch';

const requester = { accountId: 11, userId: 12 };
const now = new Date('2026-12-15T12:00:00Z');
const agency = { cnpj: '82892373000189', razaoSocial: 'Município de Governador Celso Ramos', esferaId: 'M' };
const unit = { codigoIbge: '4206009', municipioNome: 'Governador Celso Ramos', ufSigla: 'SC' };
const control = `${agency.cnpj}-1-000015/2024`;
const notice = {
  numeroControlePNCP: control, objetoCompra: 'Solução de gestão tributária', anoCompra: 2024, numeroCompra: '90030',
  processo: '30/2024', sequencialCompra: 15, modalidadeId: 6, orgaoEntidade: agency, unidadeOrgao: unit,
  dataPublicacaoPncp: '2024-02-15T12:00:00', dataEncerramentoProposta: '2024-03-01T12:00:00',
};
const contract = {
  numeroControlePNCP: `${agency.cnpj}-2-000025/2025`, numeroControlePNCPCompra: control, objetoContrato: 'Gestão tributária',
  anoContrato: 2025, sequencialContrato: 25, numeroContratoEmpenho: '237', processo: '181/2025',
  orgaoEntidade: agency, unidadeOrgao: unit, tipoPessoa: 'PJ', niFornecedor: '09599021000140',
  dataPublicacaoPncp: '2025-02-14T12:00:00', dataVigenciaInicio: '2025-02-14', dataVigenciaFim: '2026-02-14', valorGlobal: 20_000,
};

function listedRows(data: unknown[], pagesRemaining = 0) {
  return Response.json({ data, paginasRestantes: pagesRemaining });
}

const emptyDb = {
  select: () => ({
    from: () => ({
      leftJoin() { return this; },
      where: async () => [],
    }),
  }),
} as unknown as TendersDb;

test('busca oficial de edital exige recorte geográfico e publicação, salvo pelo controle completo', () => {
  const requirements = (query: Record<string, string>) => noticeOfficialRequirements(readNoticeSearchRequest(query).filters);
  assert.deepEqual(requirements({ number: '90030/2024' }), ['location']);
  assert.deepEqual(requirements({ number: '90030/2024', municipalityCode: unit.codigoIbge }), []);
  assert.deepEqual(requirements({ number: 'PE 90030/2024', municipalityCode: unit.codigoIbge }), []);
  assert.deepEqual(requirements({ state: 'SC', publishedFrom: '2024-01-01', publishedTo: '2024-04-01' }), []);
  assert.deepEqual(requirements({ agencyCnpj: agency.cnpj }), ['publication']);
  assert.deepEqual(requirements({ state: 'SC', publishedFrom: '2024-01-01', publishedTo: '2025-12-31' }), ['publication']);
  assert.deepEqual(requirements({ number: control }), []);
});

test('busca oficial de contrato exige o órgão e a janela de publicação, salvo pelo controle próprio', () => {
  const requirements = (query: Record<string, string>) => contractOfficialRequirements(readContractSearchRequest(query).filters);
  assert.deepEqual(requirements({ number: '254/2025', state: 'SC', supplierCnpj: '09599021000140' }), ['agency']);
  assert.deepEqual(requirements({ agencyCnpj: agency.cnpj, number: 'Processo 181/2025' }), []);
  assert.deepEqual(requirements({ agencyCnpj: agency.cnpj, number: 'Processo SEI 154.00015971/2026-66' }), []);
  assert.deepEqual(requirements({ number: control, agencyCnpj: agency.cnpj }), ['publication']);
  assert.deepEqual(requirements({ number: contract.numeroControlePNCP }), []);
});

test('uma consulta delimitada de contrato indisponível não recorre a uma busca ampla no portal', async () => {
  const filters = readContractSearchRequest({ agencyCnpj: agency.cnpj, contractYear: '2025' }).filters;
  const paths: string[] = [];
  await assert.rejects(() => searchPncpLiveContracts(emptyDb, requester, filters, 'M', now, async (input) => {
    paths.push(new URL(String(input)).pathname);
    return new Response('', { status: 503 });
  }, true), { code: 'PNCP_LIVE_UNAVAILABLE' });
  assert.deepEqual(paths, ['/api/consulta/v1/contratos']);
});

test('edital remoto aplica cidade, ano e etiquetas sem depender do ID local', async () => {
  const filters = readNoticeSearchRequest({
    municipalityCode: unit.codigoIbge, purchaseYear: '2024', modality: '6', openOnly: 'false',
  }, ['gestao tributaria']).filters;
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/api/consulta/v1/contratacoes/publicacao');
    assert.equal(url.searchParams.get('codigoMunicipioIbge'), unit.codigoIbge);
    assert.equal(url.searchParams.get('dataInicial'), '20240101');
    return listedRows([notice, { ...notice, numeroControlePNCP: `${agency.cnpj}-1-000016/2024`, objetoCompra: 'Obras da rodovia' }]);
  };
  const result = await searchPncpLiveNotices(emptyDb, requester, filters, 'M', now, fetcher);
  assert.deepEqual(result.items.map((item) => [item.id, item.pncpControlNumber]), [[null, control]]);
  assert.equal(result.total, 1);
});

test('número do edital e processo na barra usam a publicação do PNCP com município e ano inferido', async () => {
  for (const term of ['90030/2024', 'Processo 30/2024']) {
    const filters = readNoticeSearchRequest({ municipalityCode: unit.codigoIbge, openOnly: 'false' }, [term]).filters;
    const result = await searchPncpLiveNotices(emptyDb, requester, filters, 'M', now, async (input) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, '/api/consulta/v1/contratacoes/publicacao');
      assert.equal(url.searchParams.get('codigoMunicipioIbge'), unit.codigoIbge);
      assert.equal(url.searchParams.get('dataInicial'), '20240101');
      assert.equal(url.searchParams.get('dataFinal'), '20241231');
      return url.searchParams.get('codigoModalidadeContratacao') === '6'
        ? listedRows([notice, { ...notice, numeroControlePNCP: `${agency.cnpj}-1-000030/2024`, numeroCompra: '90030', processo: '52/2024' }])
        : listedRows([]);
    });
    const expected = term.startsWith('Processo') ? [control] : [control, `${agency.cnpj}-1-000030/2024`];
    assert.deepEqual(result.items.map((item) => item.pncpControlNumber).sort(), expected);
    assert.equal(result.partial, false);
  }
});

test('controle de edital com dígito repetido abre pelo identificador completo', async () => {
  const identifier = `${agency.cnpj}-1-000001/2024`;
  const filters = readNoticeSearchRequest({ q: identifier, openOnly: 'false' }).filters;
  const result = await searchPncpLiveNotices(emptyDb, requester, filters, 'M', now, async (input) => {
    assert.equal(new URL(String(input)).pathname, `/api/consulta/v1/orgaos/${agency.cnpj}/compras/2024/1`);
    return Response.json({ ...notice, numeroControlePNCP: identifier, sequencialCompra: 1 });
  });
  assert.deepEqual(result.items.map((item) => item.pncpControlNumber), [identifier]);
});

test('resolver reutiliza o mesmo edital sem duplicar o registro', async () => {
  let id: number | undefined;
  let reads = 0;
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => id === undefined ? [] : [{ id, sphere: 'M' }] }) }) }),
    insert: () => ({ values: (row: { pncpControlNumber: string }) => {
      assert.equal(row.pncpControlNumber, control);
      return { onConflictDoNothing: () => ({ returning: async () => [{ id: id = 42 }] }) };
    } }),
  } as unknown as TendersDb;
  const fetcher: typeof fetch = async (input) => {
    reads += 1;
    assert.equal(new URL(String(input)).pathname, `/api/consulta/v1/orgaos/${agency.cnpj}/compras/2024/15`);
    return Response.json(notice);
  };
  assert.equal(await resolvePncpNotice(db, control, 'M', fetcher), 42);
  assert.equal(await resolvePncpNotice(db, control, 'M', fetcher), 42);
  assert.equal(reads, 1);
});

test('contratos consultam o órgão, filtram fornecedor e número e paginam os resultados', async () => {
  const filters = readContractSearchRequest({
    agencyCnpj: agency.cnpj, supplierCnpj: contract.niFornecedor, contractYear: '2025', number: '181/2025',
    includeClosed: 'true', perPage: '1', page: '2',
  }).filters;
  const other = { ...contract, numeroControlePNCP: `${agency.cnpj}-2-000026/2025`, dataPublicacaoPncp: '2025-03-14T12:00:00' };
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/api/consulta/v1/contratos');
    assert.equal(url.searchParams.get('cnpjOrgao'), agency.cnpj);
    return url.searchParams.get('pagina') === '1'
      ? listedRows([other, { ...contract, niFornecedor: '01001001000100' }], 1)
      : listedRows([contract]);
  };
  const result = await searchPncpLiveContracts(emptyDb, requester, filters, 'M', now, fetcher);
  assert.deepEqual(result.items.map((item) => item.pncpControlNumber), [contract.numeroControlePNCP]);
  assert.equal(result.total, 2);
  assert.equal(result.hasNext, false);
  assert.equal((await readPncpLiveContract(contract.numeroControlePNCP, async () => Response.json(contract))).purchaseControlNumber, control);
});

test('contratos pela barra usam o número do instrumento, inclusive com letras, e o controle PNCP', async () => {
  for (const [term, number] of [['237/2025', '237'], ['AF018413/2025', 'AF018413']] as const) {
    const filters = readContractSearchRequest({ agencyCnpj: agency.cnpj, includeClosed: 'true' }, [term]).filters;
    const result = await searchPncpLiveContracts(emptyDb, requester, filters, 'M', now, async (input) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, '/api/consulta/v1/contratos');
      assert.equal(url.searchParams.get('cnpjOrgao'), agency.cnpj);
      assert.equal(url.searchParams.get('dataInicial'), '20250101');
      return listedRows([{ ...contract, numeroContratoEmpenho: number },
        { ...contract, numeroControlePNCP: `${agency.cnpj}-2-000026/2025`, numeroContratoEmpenho: 'XX018413' }]);
    });
    assert.deepEqual(result.items.map((item) => item.pncpControlNumber), [contract.numeroControlePNCP]);
  }

  const sequence = 1234567;
  const identifier = `${agency.cnpj}-2-${sequence}/2025`;
  const filters = readContractSearchRequest({ includeClosed: 'true' }, [identifier]).filters;
  const result = await searchPncpLiveContracts(emptyDb, requester, filters, 'M', now, async (input) => {
    assert.equal(new URL(String(input)).pathname, `/api/pncp/v1/orgaos/${agency.cnpj}/contratos/2025/${sequence}`);
    return Response.json({ ...contract, numeroControlePNCP: identifier, sequencialContrato: sequence });
  });
  assert.deepEqual(result.items.map((item) => item.pncpControlNumber), [identifier]);
});

test('processo de um ano anterior encontra o contrato publicado no ano seguinte pelo órgão', async () => {
  const filters = readContractSearchRequest({ agencyCnpj: agency.cnpj, includeClosed: 'true' }, ['Processo 181/2024']).filters;
  const checkedYears = new Set<string | null>();
  const result = await searchPncpLiveContracts(emptyDb, requester, filters, 'M', now, async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/api/consulta/v1/contratos');
    assert.equal(url.searchParams.get('cnpjOrgao'), agency.cnpj);
    const start = url.searchParams.get('dataInicial');
    checkedYears.add(start);
    return start === '20250101' ? listedRows([{ ...contract, processo: '181/2024' }]) : listedRows([]);
  });
  assert.deepEqual(checkedYears, new Set(['20240101', '20250101']));
  assert.deepEqual(result.items.map((item) => item.pncpControlNumber), [contract.numeroControlePNCP]);
});

test('a busca distingue vazio, varredura parcial e erro de origem', async () => {
  const filters = readNoticeSearchRequest({ purchaseYear: '2024', municipalityCode: unit.codigoIbge, modality: '6' }).filters;
  const search = (fetcher: typeof fetch) => searchPncpLiveNotices(emptyDb, requester, filters, 'M', now, fetcher);
  const empty = await search(async () => new Response(null, { status: 204 }));
  assert.equal(empty.total, 0);
  assert.equal(empty.partial, false);
  const incomplete = await search(async () => listedRows([], 12));
  assert.equal(incomplete.total, undefined);
  assert.equal(incomplete.partial, true);
  await assert.rejects(search(async () => new Response(null, { status: 504 })),
    (error: unknown) => error instanceof RequestInputError && error.status === 503);
});

test('a busca do portal em modo OU consulta cada etiqueta e aceita o controle como identificador', async () => {
  const filters = readNoticeSearchRequest({ purchaseYear: '2024', termsMode: 'OU', openOnly: 'false' },
    ['gestão tributária', 'educação']).filters;
  const terms = new Set<string>();
  const result = await searchPncpLiveNotices(emptyDb, requester, filters, 'M', now, async (input) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, '/api/search/');
    const term = url.searchParams.get('q') ?? '';
    terms.add(term);
    return Response.json({
      items: [{
        numero_controle_pncp: term === 'educacao' ? `${agency.cnpj}-1-000016/2024` : control,
        description: term, orgao_cnpj: agency.cnpj, esfera_id: 'M', codigo_ibge: 4206009, uf: 'SC',
        data_publicacao_pncp: '2024-02-14T12:00:00',
      }],
      total: 1,
    });
  });
  assert.deepEqual(terms, new Set(['gestao tributaria', 'educacao']));
  assert.equal(result.total, 2);
});
