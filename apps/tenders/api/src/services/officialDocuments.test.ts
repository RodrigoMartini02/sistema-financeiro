import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { readPncpContractDocuments } from './contractDocuments';
import { tenderRoute } from '../routes/handler';
import { RequestInputError } from '../utils/requestInput';
import {
  officialDocumentDownloadId,
  officialDocumentOrThrow,
  sendOfficialDocument,
  type OfficialDocument,
} from './officialDocuments';

const file: OfficialDocument = {
  sequence: 1,
  title: 'Termo aditivo',
  typeName: null,
  publishedAt: null,
  url: 'https://pncp.gov.br/api/pncp/v1/orgaos/07854402000100/contratos/2025/56/termos/2/arquivos/1',
};

async function withDownload(fetcher: typeof fetch, check: (response: Response) => Promise<void>, maxBytes?: number) {
  const app = express();
  app.get('/download', tenderRoute('Download de teste', 'Falha no download', async (_req, res) => {
    await sendOfficialDocument(res, file, fetcher, maxBytes);
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    await check(await fetch(`http://127.0.0.1:${addr.port}/download`));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('arquivos de contrato e aditivo usam o sequencial no endereço oficial de cada registro', async () => {
  const reference = { agencyCnpj: '07854402000100', year: 2025, sequence: 56 };
  for (const term of [undefined, 2]) {
    const documents = await readPncpContractDocuments(reference, term, async (url, init) => {
      const expected = term ? '/termos/2/arquivos' : '/56/arquivos';
      assert.ok(String(url).endsWith(expected));
      assert.equal(init?.redirect, 'error');
      return Response.json([
        { sequencialDocumento: 1, titulo: 'Documento', url: 'https://example.test/arquivo' },
        { sequencialDocumento: 2, statusAtivo: false },
      ]);
    });
    assert.equal(documents.length, 1);
    const id = officialDocumentDownloadId(documents[0]!.url);
    assert.ok(id);
    if (term === 2) assert.equal(documents[0]!.url, file.url);
    else assert.throws(() => officialDocumentOrThrow(documents, officialDocumentDownloadId(file.url)!), RequestInputError);
  }
});

test('download transmite bytes PDF mesmo quando a fonte usa application/octet-stream', async () => {
  const payload = Buffer.from('%PDF-1.4\n' + '0'.repeat(2048));
  await withDownload(async (url, init) => {
    assert.equal(url, file.url);
    assert.equal(init?.redirect, 'manual');
    return new Response(payload, { headers: { 'content-type': 'application/octet-stream' } });
  }, async (response) => {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition') ?? '', /attachment;.*Termo aditivo\.pdf/);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload);
  });
});

test('download rejeita redirecionamento externo, conteúdo HTML e arquivo acima do limite', async () => {
  const scenarios = [
    { status: 502, response: () => Response.redirect('https://example.test/arquivo.pdf', 302) },
    { status: 502, response: () => new Response('<html>Erro</html>', { headers: { 'content-type': 'text/html' } }) },
    { status: 413, response: () => new Response('%PDF-1.4', { headers: { 'content-length': '1200' } }) },
    { status: 404, response: () => new Response(null, { status: 404 }) },
  ];
  for (const { status, response } of scenarios) {
    let requests = 0;
    await withDownload(async () => {
      requests += 1;
      return response();
    }, async (received) => {
      assert.equal(received.status, status);
      assert.equal(received.headers.get('content-disposition'), null);
      assert.equal((await received.json() as { success: boolean }).success, false);
    }, 1024);
    assert.equal(requests, 1);
  }
});
