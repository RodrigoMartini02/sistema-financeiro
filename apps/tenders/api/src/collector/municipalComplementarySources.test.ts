import assert from 'node:assert/strict';
import test from 'node:test';
import { mapMunicipalContract, mapMunicipalNotice, municipalPncpContractNumber, parseMunicipalNoticeReference, parseMunicipalWindow, readMunicipalSource, type SourceRow } from './municipalSources';
import { municipalNoticeNeedsUpdate } from './municipalRuns';
import { parseTcePrTable } from './tcePrSource';
import { tceMaPdfLink } from './tceMaSource';
import { readSacopDocuments } from './tceMaSacopSource';

async function collect(source: AsyncIterable<SourceRow[]>): Promise<SourceRow[]> {
  const result: SourceRow[] = [];
  for await (const page of source) result.push(...page);
  return result;
}

test('TCE-PR lê XML legado, separa fornecedor de contrato e valida recorte', () => {
  const window = parseMunicipalWindow('tce-pr:4100103:2021');
  const fields = 'cdIBGE="410010" nrAnoContrato="2021" idContrato="2" idPessoa="3" nmEntidade="Município" nrContrato="A2" dtAssinatura="2021-06-30T00:00:00" dsObjeto="Compra &amp; serviços" vlContrato="600.00"';
  const xml = `<root><Contrato ${fields} nmContratado="Fornecedor A" nrDocContratado="12345678000195"/><Contrato ${fields} nmContratado="Fornecedor B" nrDocContratado="12345678901"/></root>`;
  const rows = parseTcePrTable(Buffer.from(`\uFEFF${xml}`, 'utf16le'), window, 'contracts');
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.ok(row);
  assert.equal(JSON.stringify(row).includes('12345678901'), false);
  assert.equal((row['contratados'] as SourceRow[]).length, 2);
  assert.deepEqual(JSON.stringify(row), JSON.stringify(parseTcePrTable(Buffer.from(
    `<root><Contrato ${fields} nmContratado="Fornecedor B" nrDocContratado="12345678901"/><Contrato ${fields} nmContratado="Fornecedor A" nrDocContratado="12345678000195"/></root>`),
  window, 'contracts')[0]));
  const contract = mapMunicipalContract(window, row);
  assert.equal(contract?.contractObject, 'Compra & serviços');
  assert.equal(contract?.signedAt, '2021-06-30');
  assert.equal(contract?.globalValue, '600.00');
  assert.equal(contract?.supplierDocument, null);
  assert.throws(() => parseTcePrTable(Buffer.from(xml.replace('410010', '410020')), window, 'contracts'), /divergente/);
  assert.throws(() => parseTcePrTable(Buffer.from('<!DOCTYPE root><root/>'), window, 'contracts'), /DOCTYPE/);
  assert.throws(() => parseTcePrTable(Buffer.from('<root>'), window, 'contracts'));
  assert.deepEqual(parseTcePrTable(Buffer.from('<root/>'), window, 'contracts'), []);
});

test('TCE-CE filtra dados pessoais e localiza publicação e processo por referência exata', async () => {
  const window = parseMunicipalWindow('tce-ce:2300101:2022');
  const process = '2022.01.14.1';
  const day = '2022-01-14T00:00:00';
  const requests: string[] = [];
  const fetcher: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'api-dados-abertos.tce.ce.gov.br');
    assert.equal(options?.redirect, 'error');
    const path = url.pathname.split('/').at(-1);
    assert.ok(path);
    requests.push(path);
    if (path === 'municipios') {
      assert.equal(url.searchParams.get('codigo_municipio_ibge'), '2300101');
      return Response.json({ name: 'dv_municipios', elements: [{ codigo_municipio: '002', codigo_municipio_ibge: '2300101' }] });
    }
    assert.equal(url.searchParams.get('data_inicio'), '20220101');
    assert.equal(url.searchParams.get('data_fim'), '20221231');
    const row = path === 'publicacoes_processos_administrativos_contratacoes'
      ? { numero_licitacao: process, data_realizacao_licitacao: day, data_publicacao_edital: '2022-01-17T00:00:00' }
      : path === 'contratos'
        ? { numero_contrato: '1', tipo_contrato: 'O', data_contrato: day, descricao_objeto_contrato: 'Contrato',
          numero_processo_adm: process, data_autuacao_processo_adm: day, cpf_fiscal_contrato: '12345678901' }
        : { numero_licitacao: process, data_realizacao_autuacao_licitacao: day, descricao_objeto_licitacao: 'Edital',
          modalidade_processo_administrativo: 'D', cpf_gestor: '12345678901' };
    return Response.json({ name: `dv_${path}`, elements: [{ ...row, codigo_municipio: '002' }] });
  };
  const notices = await collect(readMunicipalSource(window, 'notices', fetcher));
  const contracts = await collect(readMunicipalSource(window, 'contracts', fetcher));
  assert.equal(notices.length, 1);
  assert.equal(contracts.length, 1);
  assert.equal(JSON.stringify([notices, contracts]).includes('cpf'), false);
  const notice = mapMunicipalNotice(window, notices[0]!);
  const contract = mapMunicipalContract(window, contracts[0]!);
  assert.equal(notice?.row.publishedAt, '2022-01-17T00:00:00-03:00');
  assert.equal(notice?.row.modalityId, 8);
  assert.deepEqual(parseMunicipalNoticeReference(contract?.purchaseControlNumber ?? null), { source: 'tce-ce', nativeId: notice?.nativeId });
  assert.deepEqual(requests, ['municipios', 'publicacoes_processos_administrativos_contratacoes', 'processos_administrativos_contratacoes', 'municipios', 'contratos']);
});

test('TCE-CE rejeita página de outro município', async () => {
  const window = parseMunicipalWindow('tce-ce:2300101:2022');
  const fetcher: typeof fetch = async (input) => String(input).includes('/municipios?')
    ? Response.json({ name: 'dv_municipios', elements: [{ codigo_municipio: '002', codigo_municipio_ibge: '2300101' }] })
    : Response.json({ name: 'dv_contratos', elements: [{ codigo_municipio: '003', data_contrato: '2022-01-14T00:00:00' }] });
  await assert.rejects(collect(readMunicipalSource(window, 'contracts', fetcher)), /divergente/);
});

test('Massapê normaliza o controle e recupera o vínculo anterior mantendo a mesma identidade', () => {
  const window = parseMunicipalWindow('tce-ce:2308005:2026');
  const row = {
    numero_licitacao: '2026.01.06.001',
    data_realizacao_autuacao_licitacao: '2026-01-06T00:00:00',
    descricao_objeto_licitacao: 'Registro de preços para aquisição de fardamento escolar',
  };
  const old = mapMunicipalNotice(window, row)!;
  const current = mapMunicipalNotice(window, { ...row, numero_id_contratacao_pncp: '0759869100011610000012026' })!;
  assert.equal(current.nativeId, old.nativeId);
  assert.equal(current.officialPurchaseId, '07598691000116-1-000001/2026');
  assert.equal(current.row.sourceSystemLink, 'https://pncp.gov.br/app/editais/07598691000116/2026/1');
  const previous = { pncp: null, hash: current.row.payloadHash, link: old.row.sourceSystemLink ?? null };
  assert.equal(municipalNoticeNeedsUpdate(previous, current.row), true, 'recupera o vínculo mesmo quando a fonte não mudou');
  assert.equal(municipalNoticeNeedsUpdate({ ...previous, link: current.row.sourceSystemLink! }, current.row), false);
  assert.equal(municipalNoticeNeedsUpdate({ ...previous, pncp: current.officialPurchaseId! }, current.row), false);
  assert.equal(mapMunicipalNotice(window, { ...row, numero_id_contratacao_pncp: '0759869100011620000012026' })?.officialPurchaseId, undefined);
  assert.equal(mapMunicipalNotice(window, { ...row, numero_id_contratacao_pncp: '07598691000117-1-000001/2026' })?.officialPurchaseId, undefined);
  assert.equal(municipalPncpContractNumber(window.source, { numero_id_contrato_pncp: '0759869100011620000012026' }), '07598691000116-2-000001/2026');
});

test('TCE-MA confere o total e usa o documento e a referência oficiais', async () => {
  const window = parseMunicipalWindow('tce-ma:2107308:2022');
  const record = { enteIdEnvio: 2107308, entidadeId: 12, idProcedimento: 'PE52022', anoProcedimento: 2022,
    objeto: 'Aquisição de materiais', idGdriveUploadDocumento: 'documento_A1-002', cpfAutoridade: '12345678901' };
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'sinc-contrata-api.apps.tcema.tc.br');
    assert.equal(url.searchParams.get('enteId'), '2107308');
    const contracts = url.pathname.includes('/contrato/');
    assert.equal(url.searchParams.get(contracts ? 'anoContrato' : 'anoProcedimento'), '2022');
    const row = contracts
      ? { ...record, id: '22345678-1234-5678-9012-1234567890ab', anoContrato: 2022, entidadeIdProcedimento: 12, contratado: '12345678901' }
      : { ...record, id: '12345678-1234-5678-9012-1234567890ab', valorSigiloso: true, valorEstimado: 200 };
    return Response.json({ content: [row], totalElements: 1, totalPages: 1, number: 0, numberOfElements: 1, size: 100 });
  };
  const [noticeRow] = await collect(readMunicipalSource(window, 'notices', fetcher));
  const [contractRow] = await collect(readMunicipalSource(window, 'contracts', fetcher));
  assert.ok(noticeRow && contractRow);
  assert.equal(JSON.stringify([noticeRow, contractRow]).includes('12345678901'), false);
  const notice = mapMunicipalNotice(window, noticeRow);
  const contract = mapMunicipalContract(window, contractRow);
  const officialPdf = 'https://sinc-contrata-api.apps.tcema.tc.br/arquivo/download?gDriveId=documento_A1-002';
  assert.equal(notice?.row.estimatedTotalValue, null);
  assert.equal(notice?.row.sourceSystemLink, officialPdf);
  assert.equal(tceMaPdfLink(officialPdf), officialPdf);
  assert.equal(tceMaPdfLink(`${officialPdf}&extra=1`), null);
  assert.equal(tceMaPdfLink(officialPdf.replace('tcema.tc.br', 'example.com')), null);
  assert.equal(contract?.sourceLink, officialPdf);
  assert.equal(contract?.supplierDocument, null);
  assert.deepEqual(parseMunicipalNoticeReference(contract?.purchaseControlNumber ?? null), { source: 'tce-ma', nativeId: notice?.nativeId });

  const truncated: typeof fetch = async () => Response.json({ content: [], totalElements: 1, totalPages: 1, number: 0, numberOfElements: 0, size: 100 });
  await assert.rejects(collect(readMunicipalSource(window, 'notices', truncated)), /inconsistente/);
});

test('SACOP preserva o ano do contrato, o edital referenciado e os downloads do portal', async () => {
  const window = parseMunicipalWindow('tce-ma-sacop:2100105:2021');
  assert.throws(() => parseMunicipalWindow('tce-ma-sacop:2100105:2022'));
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'sacop-mural.apps.tcema.tc.br');
    assert.equal(url.searchParams.get('enteId'), '2100105');
    assert.equal(url.searchParams.get('exercicio'), '2021');
    const contracts = url.pathname.endsWith('/contratos');
    const row = { id: 451, exercicio: 2021, objeto: 'Compra de materiais', unidade: { enteId: 2100105, nome: 'Município' } };
    const withContract = { ...row, id: 452, anoContrato: '2022', dataAssinatura: '2021-12-23',
      licitacao: { id: 451, numeroAnoProcesso: '002 / 2022' }, fornecedor: { nome: 'Fornecedor', cpfCnpj: '12345678901' } };
    return Response.json({ items: [contracts ? withContract : row], total: 1, totalPages: 1, page: 0, size: 100 });
  };
  const notices = await collect(readMunicipalSource(window, 'notices', fetcher));
  const contracts = await collect(readMunicipalSource(window, 'contracts', fetcher));
  assert.equal(JSON.stringify(contracts).includes('12345678901'), false);
  const notice = mapMunicipalNotice(window, notices[0]!);
  const contract = mapMunicipalContract(window, contracts[0]!);
  assert.equal(contract?.contractYear, 2022);
  assert.equal(contract?.signedAt, '2021-12-23');
  assert.deepEqual(parseMunicipalNoticeReference(contract?.purchaseControlNumber ?? null), { source: 'tce-ma-sacop', nativeId: notice?.nativeId });
  const files = await readSacopDocuments(notice?.row.sourceSystemLink ?? '', 'notices', async (input) => {
    assert.equal(input, 'https://sacop-mural.apps.tcema.tc.br/api/v1/mural/licitacoes/451/documentos');
    return Response.json({ items: [{ id: 45, tipoDocumento: { nome: 'Edital' }, link: 'https://example.com' }], total: 1 });
  });
  assert.deepEqual(files, [{ url: 'https://sacop-mural.apps.tcema.tc.br/api/v1/mural/documentos/45/download', kind: 'Edital' }]);
});
