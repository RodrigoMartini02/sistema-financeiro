import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import { mapMunicipalContract, mapMunicipalNotice, MunicipalSource, parseMunicipalWindow, readMunicipalSource } from './municipalSources';
import {
  groupTceRnNotices, tceRnContractsOfYear, tceRnDay, tceRnUnitActiveIn, tceRnUnitMunicipality, tceRnWindows, TCE_RN_DOCS, type TceRnUnit,
} from './tceRnSource';

// Amostras reais da API do TCE-RN (dezembro de 2026): duas licitações de Natal
// no 1º trimestre de 2024 (todas as linhas de lote), três contratos de 2024 de
// Acari com empresas (sem CPF) e um recorte do cadastro de jurisdicionados.
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures', name), 'utf8')) as Array<Record<string, unknown>>;
const lots = fixture('tce-rn-licitacoes.json');
const contracts = fixture('tce-rn-contratos.json');
const units = fixture('tce-rn-jurisdicionados.json') as unknown as TceRnUnit[];
const city = (name: string) => IBGE_MUNICIPALITIES.find((item) => item.state === 'RN' && item.name === name)!;

test('a unidade municipal casa com o município pelo nome, inclusive nas grafias do cadastro', () => {
  const of = (nomeOrgao: string) => tceRnUnitMunicipality({ nomeOrgao }, IBGE_MUNICIPALITIES)?.name ?? null;
  assert.equal(of('PREFEITURA MUNICIPAL DE NATAL'), 'Natal');
  assert.equal(of('CÂMARA MUNICIPAL DE NATAL'), 'Natal');
  assert.equal(of('GABINETE DA VICE PREFEITURA DO NATAL'), 'Natal');
  assert.equal(of('PREFEITURA MUNICIPAL DE SÃO JOSÉ DE CAMPESTRE'), 'São José do Campestre');
  assert.equal(of('PREFEITURA MUNICIPAL DE LAGOA D´ANTA'), "Lagoa d'Anta");
  assert.equal(of('PREFEITURA MUNICIPAL DE ARÊS'), 'Arez');
  assert.equal(of('PREFEITURA MUNICIPAL DE BOA SAÚDE'), 'Januário Cicco');
  assert.equal(of('PREFEITURA MUNICIPAL DE SEN.ELOI DE SOUZA'), 'Senador Elói de Souza');
  assert.equal(of('FUNDO MUNICIPAL DE EDUCAÇÃO DE ITAÚ'), 'Itaú');
  assert.equal(of('SECRETARIA DE ESTADO DA ADMINISTRAÇÃO'), null);
  assert.equal(of('CONSÓRCIO PÚBLICO MUNICIPAL DO SERIDÓ'), null);
});

test('as janelas saem só das unidades municipais ativas no ano', () => {
  const windows = tceRnWindows(units, [2024], IBGE_MUNICIPALITIES);
  assert.ok(windows.length > 0);
  assert.ok(windows.every((window) => window.source === MunicipalSource.TceRn && window.municipality.state === 'RN' && window.agencyCode));
  assert.ok(windows.some((window) => window.agencyCode === '422' && window.municipality.name === 'Natal'));
  assert.ok(!windows.some((window) => window.agencyCode === '512'), 'secretaria estadual fica de fora');
  assert.equal(tceRnUnitActiveIn({ dataInicioAtividade: '2016-06-09T00:00:00', dataTerminoAtividade: '2020-12-31T00:00:00' }, 2021), false);
  assert.equal(tceRnUnitActiveIn({ dataInicioAtividade: '2000-01-01T00:00:00', dataTerminoAtividade: null }, 2024), true);
});

test('as linhas de lote viram uma licitação com os lotes dentro', () => {
  const notices = groupTceRnNotices(lots);
  assert.equal(notices.length, 2);
  const lotsTotal = notices.reduce((total, notice) => total + (notice['lotes'] as unknown[]).length, 0);
  assert.equal(lotsTotal, lots.length);
  assert.equal(tceRnDay('18/03/2024 00:00:00'), '2024-03-18');
  assert.equal(tceRnDay('2019-11-07T00:00:00'), '2019-11-07');
  assert.equal(tceRnDay(null), null);
});

test('a licitação agrupada passa pelo mapeamento municipal com objeto, número, data e valor', () => {
  const window = parseMunicipalWindow(`tce-rn:${city('Natal').code}:2024:422`);
  const [first] = groupTceRnNotices(lots);
  assert.ok(first);
  const notice = mapMunicipalNotice(window, first);
  assert.ok(notice);
  assert.equal(notice.row.procurementObject, first['descricaoObjeto']);
  assert.equal(notice.row.purchaseNumber, `${first['numeroLicitacao']}/${first['anoLicitacao']}`);
  assert.equal(notice.row.agencyName, 'PREFEITURA MUNICIPAL DE NATAL');
  assert.equal(notice.row.cityIbgeCode, city('Natal').code);
  assert.match(notice.row.publishedAt ?? '', /^2024-\d{2}-\d{2}T00:00:00-03:00$/);
  assert.equal(notice.row.estimatedTotalValue, Number(first['valorTotalOrcado']).toFixed(2));
  assert.equal(notice.row.sourceSystemLink, TCE_RN_DOCS);
  assert.equal(mapMunicipalNotice(window, first)?.nativeId, notice.nativeId, 'o identificador é estável');
});

test('os contratos do ano passam pelo mapeamento com o fornecedor e as datas', () => {
  const window = parseMunicipalWindow(`tce-rn:${city('Acari').code}:2024:337`);
  const rows = tceRnContractsOfYear(contracts, { nomeOrgao: 'PREFEITURA MUNICIPAL DE ACARI' }, 2024);
  assert.equal(rows.length, contracts.length);
  assert.equal(tceRnContractsOfYear(contracts, { nomeOrgao: 'X' }, 2023).length, 0);
  const contract = mapMunicipalContract(window, rows[0]!);
  assert.ok(contract);
  assert.equal(contract.contractYear, 2024);
  assert.equal(contract.agencyName, 'PREFEITURA MUNICIPAL DE ACARI');
  assert.equal(contract.supplierDocument, String(contracts[0]!['cpfcnpjContratado']).replace(/\D/g, ''));
  assert.equal(contract.globalValue, Number(contracts[0]!['valorContrato']).toFixed(2));
});

test('a janela do TCE-RN exige a unidade, e a unidade precisa ser do município', async () => {
  assert.throws(() => parseMunicipalWindow(`tce-rn:${city('Natal').code}:2024`), /tce-rn/);
  const fetcher = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/JurisdicionadosTCE/Json')) return Response.json(units);
    if (url.includes('/LicitacaoPublica/Json/422/2024-01-01/2024-12-31')) return Response.json(lots);
    if (url.endsWith('/Contratos/Json/337/false')) return Response.json(contracts);
    return new Response('não encontrado', { status: 404 });
  }) as typeof fetch;
  const pages: Array<Record<string, unknown>[]> = [];
  for await (const page of readMunicipalSource(parseMunicipalWindow(`tce-rn:${city('Natal').code}:2024:422`), 'notices', fetcher)) pages.push(page);
  assert.equal(pages.flat().length, 2);
  const wrongCity = readMunicipalSource(parseMunicipalWindow(`tce-rn:${city('Mossoró').code}:2024:422`), 'notices', fetcher);
  await assert.rejects(wrongCity.next(), /não pertence ao município/);
});
