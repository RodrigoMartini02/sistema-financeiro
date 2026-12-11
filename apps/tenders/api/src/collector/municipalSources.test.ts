import assert from 'node:assert/strict';
import test from 'node:test';
import { isContractKey } from '../contractStore/layout';
import { municipalDocumentLinksFromHtml } from '../services/municipalDocuments';
import { mapMunicipalContract, mapMunicipalNotice, parseMunicipalCsv, parseMunicipalWindow, readMunicipalSource } from './municipalSources';

test('o portal municipal conserva número, ano e documento sem gerar um código PNCP', () => {
  const window = parseMunicipalWindow('petropolis:3303906:2022');
  const [raw] = parseMunicipalCsv('Licitacao.id;Licitacao.numero;Licitacao.objeto;Licitacao.Data;Modalidade.nome\r\n2798;208;"Compra; itens ""A""\r\ne B";2022-10-28;"Pregão Eletrônico"');
  assert.ok(raw);
  const notice = mapMunicipalNotice(window, raw);
  assert.equal(notice?.row.pncpControlNumber, undefined);
  assert.equal(notice?.row.purchaseYear, 2022);
  assert.equal(notice?.row.purchaseNumber, '208');
  assert.equal(notice?.row.modalityId, 6);
  assert.equal(notice?.sourceDate, '2022-10-28');
  assert.match(notice?.row.sourceSystemLink ?? '', /\/licitacoes\/view\/2798$/);
});

test('contrato municipal com data genérica permanece pesquisável sem inventar assinatura ou vigência', () => {
  const window = parseMunicipalWindow('petropolis:3303906:2022');
  const contract = mapMunicipalContract(window, { 'Contrato.id': '4689', 'Contrato.ano': '2022',
    'Contrato.numero': '25', 'Contrato.objeto': 'Locação de imóvel', 'Contrato.data': '2022-12-30' });
  assert.ok(contract && isContractKey(contract.pncpControlNumber));
  assert.equal(contract.signedAt, null);
  assert.equal(contract.termStart, null);
  assert.equal(contract.sourceDate, '2022-12-30');
  assert.match(contract.sourceLink ?? '', /\/contratos\/view\/4689$/);
});

test('TCE-RJ aceita município atendido e conserva a data oficial de publicação', () => {
  const window = parseMunicipalWindow('tce-rj:3303302:2022');
  assert.equal(window.municipality.name, 'Niterói');
  assert.throws(() => parseMunicipalWindow('tce-rj:3304557:2022'));
  const notice = mapMunicipalNotice(window, { Unidade: 'Prefeitura de Niterói', NumeroEdital: '001/2022', Objeto: 'Obra',
    DataPublicacaoEdital: '2022-07-19', DataPublicacaoOficial: '2022-09-02' });
  assert.equal(notice?.row.publishedAt, '2022-09-02T00:00:00-03:00');
  assert.equal(notice?.row.cityIbgeCode, '3303302');
});

test('TCE-RJ distingue janela vazia confirmada de resposta truncada', async () => {
  const window = parseMunicipalWindow('tce-rj:3303302:2022');
  const empty = readMunicipalSource(window, 'notices', async () => Response.json({ Count: 0, Licitacoes: [] }));
  assert.equal((await empty.next()).done, true);
  const truncated = readMunicipalSource(window, 'notices', async () => Response.json({ Count: 20, Licitacoes: [] }));
  await assert.rejects(truncated.next(), /contagem inválida/);
});

test('os arquivos municipais apontam apenas para PDFs no portal verificado', () => {
  const pdf = '/e-gov/sad/licitacoes_contratos/files/licitacoes/edital.pdf';
  assert.deepEqual(municipalDocumentLinksFromHtml(`<a href="${pdf}">PDF</a><a href="${pdf}">Duplicado</a><a href="https://outro.example${pdf}">Ignorar</a>`),
    [`https://web3.petropolis.rj.gov.br${pdf}`]);
});
