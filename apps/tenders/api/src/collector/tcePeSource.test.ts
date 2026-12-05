import assert from 'node:assert/strict';
import test from 'node:test';
import { mapMunicipalContract, mapMunicipalNotice, parseMunicipalWindow } from './municipalSources';
import { readTcePeSource, tcePePdfLink } from './tcePeSource';

const window = parseMunicipalWindow('tce-pe:2611606:2022');
const pdf = 'https://sistemas.tcepe.tc.br/audinArquivos/licon/contrato/123/contrato.pdf';

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const pages: T[] = [];
  for await (const page of source) pages.push(page);
  return pages;
}

function fixture(endpoint: string, content: unknown[], size = content.length, limit = 100_000): Response {
  return Response.json({ resposta: { status: 'OK', entidade: endpoint, tamanhoResultado: String(size), limiteResultado: String(limit), conteudo: content } });
}

test('TCE-PE consulta pelo código do Tribunal e preserva edital e documento sem inventar publicação', async () => {
  const requests: URL[] = [];
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.pathname.includes('Municipios')) {
      return fixture('Municipios', [{ CODIGOIBGE: '2611606', UNIDADEFEDERATIVA: 'PE', CODIGO: 'P120' }]);
    }
    return fixture('LicitacaoUG', [{
      CODIGOPL: '10', CODIGOMUNICIPIO: 'P120', ANOMODALIDADE: '2022', UG: 'Prefeitura do Recife',
      OBJETOCONFORMEEDITAL: 'Pavimentação', NUMEROMODALIDADE: '7', DATAEMISSAOEDITAL: '2022-04-09 00:00:00.0',
      LinkArquivo: pdf.replace('/contrato/', '/processo_licitatorio/edital/'),
    }]);
  };
  const batches = await collect(readTcePeSource(window, 'notices', fetcher));
  assert.equal(requests[1]?.searchParams.get('CODIGOMUNICIPIO'), 'P120');
  const notice = mapMunicipalNotice(window, batches[0]![0]!);
  assert.equal(notice?.nativeId, '10');
  assert.equal(notice?.sourceDate, '2022-04-09');
  assert.equal(notice?.row.publishedAt, null);
  assert.equal(notice?.row.cityIbgeCode, '2611606');
  assert.match(notice?.row.sourceSystemLink ?? '', /processo_licitatorio/);
});

test('TCE-PE valida lote completo e mantém identidade de contrato por código da fonte', async () => {
  const row = {
    CodigoContrato: '912', Municipio: 'Recife', AnoContrato: '2022', Esfera: 'M ', UnidadeGestora: 'Prefeitura do Recife',
    NumeroContrato: '12', Objeto: 'Manutenção', RazaoSocial: 'Empresa Exemplo', NumeroDocumentoAjustado: '12345678900012',
    Valor: '1500.25', LinkArquivo: pdf,
  };
  const batches = await collect(readTcePeSource(window, 'contracts', async () => fixture('Contratos', [row])));
  const original = mapMunicipalContract(window, batches[0]![0]!);
  assert.equal(original?.sourceLink, pdf);
  assert.equal(original?.globalValue, '1500.25');
  assert.equal(mapMunicipalContract(window, { ...row, Valor: '1600' })?.pncpControlNumber, original?.pncpControlNumber);
  await assert.rejects(collect(readTcePeSource(window, 'contracts', async () => fixture('Contratos', [row], 2))));
  await assert.rejects(collect(readTcePeSource(window, 'contracts', async () => fixture('Contratos', [row], 1, 1))));
  await assert.rejects(collect(readTcePeSource(window, 'contracts', async () => fixture('Contratos', [{ ...row, Esfera: 'E' }]))));
  assert.equal(tcePePdfLink(pdf.replace('sistemas.tcepe.tc.br', 'example.org')), null);
});
