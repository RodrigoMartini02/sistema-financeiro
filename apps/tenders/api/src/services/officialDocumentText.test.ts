import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { openArchive } from './archiveReader';
import { openNoticePackage, readDocumentText } from './officialDocumentText';
import { pdfFixture, zipFixture } from './officialDocumentTestSupport';

const signal = () => AbortSignal.timeout(10_000);
const limits = { pages: 10, characters: 10_000 };
const read = (bytes: Buffer, type = '') => readDocumentText(bytes, type, limits, signal());

/** Onde começa o primeiro arquivo no índice do ZIP. */
const indexEntry = (zip: Buffer) => zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'));

const word = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="w" xmlns:mc="mc"><w:body>${body}</w:body></w:document>`;
const paragraph = (text: string, properties = '') => `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const listed = (list: number, level: number) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list}"/></w:numPr>`;
const numbering = `<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="7">
  <w:lvl w:ilvl="0"><w:start w:val="8"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl>
  <w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="Nivel2"/><w:lvlText w:val="%1.%2."/></w:lvl>
  <w:lvl w:ilvl="2"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%3)"/></w:lvl></w:abstractNum>
  <w:abstractNum w:abstractNumId="9"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="7"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="9"/></w:num></w:numbering>`;
const styles = `<w:styles xmlns:w="w"><w:style w:styleId="Nivel1"><w:pPr>${listed(1, 0)}</w:pPr></w:style>
  <w:style w:styleId="Nivel2"><w:basedOn w:val="Nivel1"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>`;

test('Word: refaz a numeração automática dos itens e ignora o que foi apagado', async () => {
  const bytes = await zipFixture({ '[Content_Types].xml': '<Types/>', 'word/numbering.xml': numbering, 'word/styles.xml': styles,
    'word/document.xml': word([
      paragraph('DA HABILITAÇÃO', '<w:pStyle w:val="Nivel1"/>'),
      paragraph('Habilitação jurídica:', '<w:pStyle w:val="Nivel2"/>'),
      paragraph('contrato social;', listed(1, 2)),
      paragraph('procuração;', listed(1, 2) + `<w:pPrChange><w:pPr>${listed(2, 0)}</w:pPr></w:pPrChange>`),
      paragraph('Regularidade fiscal:', '<w:pStyle w:val="Nivel2"/>'),
      paragraph('CNPJ &amp; inscrição estadual;', listed(1, 2)),
      paragraph('sem número', listed(2, 0)),
      paragraph('texto comum', listed(0, 0)),
      '<w:p><w:del><w:r><w:delText>apagado</w:delText></w:r></w:del><w:moveFrom><w:r><w:t>movido</w:t></w:r></w:moveFrom><w:r><w:t>fim</w:t><w:tab/><w:t>do texto</w:t></w:r></w:p>',
    ].join('')) });
  const document = await read(bytes);
  assert.deepEqual(document, { format: 'word', count: 1, truncated: false, pages: [[
    '8. DA HABILITAÇÃO', '8.1. Habilitação jurídica:', 'a) contrato social;', 'b) procuração;', '8.2. Regularidade fiscal:',
    'a) CNPJ & inscrição estadual;', 'sem número', 'texto comum', 'fim\tdo texto',
  ].join('\n')] });
});

test('ODT: um parágrafo por linha, sem comentários nem alterações apagadas', async () => {
  const bytes = await zipFixture({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': `<office:document-content
    xmlns:office="o" xmlns:text="t"><office:body><office:text><text:tracked-changes><text:p>apagado</text:p></text:tracked-changes>
    <text:h>8. HABILITAÇÃO</text:h><text:p>8.1<text:s text:c="2"/>Contrato<text:tab/>social<office:annotation><text:p>nota</text:p></office:annotation></text:p>
    </office:text></office:body></office:document-content>` });
  assert.deepEqual((await read(bytes))?.pages, ['8. HABILITAÇÃO\n8.1  Contrato\tsocial']);
});

test('PDF por página, texto simples e formatos que não são lidos', async () => {
  const pdf = await read(pdfFixture('8.1 Contrato social', 'Anexo I'));
  assert.deepEqual({ count: pdf?.count, pages: pdf?.pages, truncated: pdf?.truncated },
    { count: 2, pages: ['8.1 Contrato social', 'Anexo I'], truncated: false });
  const cut = await readDocumentText(pdfFixture('Um', 'Dois', 'Três'), '', { pages: 2, characters: 1_000 }, signal());
  assert.deepEqual([cut?.count, cut?.pages.length, cut?.truncated], [3, 2, true]);
  assert.deepEqual((await read(Buffer.from('item;valor'), 'text/csv'))?.pages, ['item;valor']);
  const spreadsheet = await zipFixture({ '[Content_Types].xml': '<Types/>', 'xl/workbook.xml': '<workbook/>' });
  assert.equal(await read(spreadsheet), null);
  assert.equal(await read(Buffer.from('Rar!\x1a\x07\x01\x00conteúdo', 'latin1')), null);
  assert.equal(await read(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])), null);
});

test('pacote ZIP: abre o de arquivos do edital, não o do Word, e respeita tamanho e senha', async () => {
  assert.equal(await openNoticePackage(await zipFixture({ '[Content_Types].xml': '<Types/>', 'word/document.xml': word('') })), null);
  const bytes = await zipFixture({ 'pasta/Edital nº 1.txt': 'conteúdo do edital', 'pasta/': '' });
  const archive = await openNoticePackage(bytes);
  assert.deepEqual(archive?.names, ['pasta/Edital nº 1.txt']);
  assert.equal((await archive!.read('pasta/Edital nº 1.txt', 100))?.toString(), 'conteúdo do edital');
  assert.equal(await archive!.read('pasta/Edital nº 1.txt', 5), null);
  assert.equal(await archive!.read('outro.txt', 100), null);

  // O primeiro bit das opções marca o arquivo com senha, que ocupa 12 bytes a mais que o conteúdo.
  const locked = Buffer.from(bytes);
  const lockedEntry = indexEntry(locked);
  locked[lockedEntry + 8]! |= 1;
  locked.writeUInt32LE(locked.readUInt32LE(lockedEntry + 20) - 12, lockedEntry + 24);
  assert.equal(await (await openArchive(locked)).read('pasta/Edital nº 1.txt', 100), null);

  // Um arquivo que diz ter 3 bytes e se expande em 200 mil: a leitura para ao passar do declarado.
  const bomb = await zipFixture({ 'a.txt': deflateRawSync(Buffer.alloc(200_000)) });
  bomb.writeUInt16LE(8, 8);
  bomb.writeUInt16LE(8, indexEntry(bomb) + 10);
  bomb.writeUInt32LE(3, indexEntry(bomb) + 24);
  await assert.rejects((await openArchive(bomb)).read('a.txt', 10), /too many bytes/);
  await assert.rejects(openArchive(Buffer.from('PK\x03\x04quebrado', 'latin1')));
});
