import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readDocumentDates, type DocumentTextPage } from './documentDates';

// A leitura das datas (task D): só emissão e vencimento, igual para todo tipo. Os PDFs de exemplo em fixtures/documentos
// são fictícios (gerados para o diagnóstico da task D) e passam pela mesma extração de texto do app (pdf.js).

const page = (text: string, fromOcr = false): DocumentTextPage => ({ page: 1, text, ...(fromOcr ? { fromOcr } : {}) });

async function pdfText(name: string): Promise<DocumentTextPage[]> {
  const data = new Uint8Array(readFileSync(new URL(`./fixtures/documentos/${name}`, import.meta.url)));
  const pdf = await getDocument({ data, useSystemFonts: true, isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const content = await (await pdf.getPage(1)).getTextContent();
    return [{ page: 1, text: content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(' ') }];
  } finally {
    await pdf.destroy();
  }
}

test('PDFs de exemplo: emissão e vencimento pelos rótulos, sem regra por tipo', async () => {
  const cases: Array<[string, string | undefined, string | undefined]> = [
    ['v1-completa-texto.pdf', '2026-12-10', '2027-06-08'],
    ['v2-so-emissao-texto.pdf', '2026-11-15', undefined],
    ['v3-extenso-texto.pdf', '2026-12-03', '2027-03-03'],
    ['v4-periodo-texto.pdf', '2026-12-01', '2027-05-31'],
    ['v5-sem-rotulo-texto.pdf', undefined, undefined],
    ['v6-atestado-texto.pdf', '2026-10-05', undefined],
  ];
  for (const [file, issuedOn, validUntil] of cases) {
    const reading = readDocumentDates(await pdfText(file), '2026-12-23');
    assert.equal(reading.issuedOn?.date, issuedOn, `${file}: emissão`);
    assert.equal(reading.validUntil?.date, validUntil, `${file}: vencimento`);
    assert.equal(reading.fromImage, undefined, `${file}: texto do PDF não é imagem`);
  }
  const v1 = readDocumentDates(await pdfText('v1-completa-texto.pdf'), '2026-12-23');
  assert.deepEqual(v1.issuedOn, { date: '2026-12-10', page: 1, excerpt: 'Data de emissão: 10/12/2026' });
  assert.equal(v1.warning, undefined);
  assert.match(readDocumentDates(await pdfText('v5-sem-rotulo-texto.pdf'), '2026-12-23').warning ?? '', /não encontrou datas/);
});

test('certidão com o título e o CNPJ de outra empresa lê as datas do mesmo jeito', () => {
  const text = 'CERTIDÃO NEGATIVA DE DÉBITOS RELATIVOS AOS TRIBUTOS FEDERAIS CNPJ: 99.999.999/0001-99 '
    + 'Emitida às 10:15:00 do dia 02/12/2026. Válida até 31/05/2027.';
  const reading = readDocumentDates([page(text)], '2026-12-23');
  assert.equal(reading.issuedOn?.date, '2026-12-02');
  assert.equal(reading.validUntil?.date, '2027-05-31');
  assert.equal(reading.warning, undefined);
});

test('a mesma data repetida conta uma vez; datas diferentes no mesmo campo ficam em branco', () => {
  const repeated = readDocumentDates([page('Emissão: 01/12/2026'), { page: 2, text: 'Data de emissão: 01/12/2026' }], '2026-12-23');
  assert.equal(repeated.issuedOn?.date, '2026-12-01');
  assert.equal(repeated.warning, undefined);
  const different = readDocumentDates([page('Emissão: 01/12/2026. Emissão: 02/12/2026. Válida até 30/06/2027.')], '2026-12-23');
  assert.equal(different.issuedOn, undefined);
  assert.equal(different.validUntil?.date, '2027-06-30');
  assert.match(different.warning ?? '', /datas diferentes de emissão/);
});

test('data impossível, emissão depois do vencimento e emissão futura lida de imagem pedem conferência', () => {
  const impossible = readDocumentDates([page('Emissão: 31/02/2026. Válida até 30/06/2026.')], '2026-12-23');
  assert.equal(impossible.issuedOn, undefined);
  assert.equal(impossible.validUntil?.date, '2026-06-30');
  assert.match(impossible.warning ?? '', /data inválida/);
  const reversed = readDocumentDates([page('Emissão: 10/12/2026. Válida até 01/12/2026.')], '2026-12-23');
  assert.deepEqual([reversed.issuedOn, reversed.validUntil], [undefined, undefined]);
  assert.match(reversed.warning ?? '', /posterior ao vencimento/);
  const future = readDocumentDates([page('Emissão: 10/01/2027. Válida até 30/06/2027.', true)], '2026-12-23');
  assert.equal(future.issuedOn, undefined);
  assert.equal(future.validUntil?.date, '2027-06-30');
  assert.match(future.warning ?? '', /emissão futura/);
  assert.equal(readDocumentDates([page('Emissão: 10/01/2027.')], '2026-12-23').issuedOn?.date, '2027-01-10',
    'no texto do PDF, emissão futura é lida como está');
});

test('datas lidas de imagem vêm marcadas, inclusive quando o OCR erra um dígito (caso do diagnóstico)', () => {
  // Texto que o OCR devolveu para a imagem "ruim" (meia resolução, girada, JPEG forte): o vencimento real era 08/06/2027.
  const ocr = 'CNPJ: 11.222 333/0001-81\nData de emissão: 10/12/2026\nVálida até: 08/08/2027';
  const reading = readDocumentDates([page(ocr, true)], '2026-12-23');
  assert.equal(reading.issuedOn?.date, '2026-12-10');
  assert.equal(reading.validUntil?.date, '2027-08-08');
  assert.equal(reading.fromImage, true, 'o formulário avisa: datas lidas da imagem, confira no arquivo');
  const mixed = readDocumentDates([page('Data de emissão: 10/12/2026'), { page: 2, text: 'Validade: 30/06/2027', fromOcr: true }], '2026-12-23');
  assert.equal(mixed.fromImage, true, 'basta uma das datas vir da imagem');
  assert.equal(readDocumentDates([page('Data de emissão: 10/12/2026')], '2026-12-23').fromImage, undefined);
});

test('documento que não vence: só a emissão é procurada, sem aviso sobre vencimento', () => {
  const reading = readDocumentDates([page('Emissão: 01/12/2026. Válida até 30/06/2027. Vencimento: 01/07/2027.')], '2026-12-23', false);
  assert.equal(reading.issuedOn?.date, '2026-12-01');
  assert.equal(reading.validUntil, undefined);
  assert.equal(reading.warning, undefined);
  assert.equal(readDocumentDates([page('Contrato social')], '2026-12-23', false).warning, 'A leitura não encontrou a data de emissão. Confira o arquivo.');
});
