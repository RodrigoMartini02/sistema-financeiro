import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { getContractOriginDocuments, readPncpContractDocuments } from './contractDocuments';
import { openTestContractStore, sampleContract } from '../contractStore/storeTestSupport';
import { readFederalDocuments } from './federalDocuments';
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

test('o edital de origem usa a referência do contrato mesmo sem edital no catálogo local', async () => {
  const row = sampleContract(8, { purchaseControlNumber: '07226055000163-1-000016/2025' });
  const store = await openTestContractStore([row]);
  try {
    const expected = 'https://pncp.gov.br/api/pncp/v1/orgaos/07226055000163/compras/2025/16/arquivos';
    const files = await getContractOriginDocuments({ contractStore: store.reader }, row.pncpControlNumber, async (url) => {
      assert.equal(url, expected);
      return Response.json([{ sequencialDocumento: 1, titulo: 'TERMODEREFERENCIASISTEMA.pdf' }]);
    });
    assert.equal(files[0]?.url, `${expected}/1`);
    assert.ok(officialDocumentDownloadId(files[0]!.url));
  } finally {
    await store.close();
  }
});

test('arquivos federais usam somente o resultado público da unidade e do contrato exatos', async () => {
  const url = 'https://contratos.comprasnet.gov.br/transparencia/arquivos/1262832/download';
  const row = Array.from({ length: 38 }, () => '');
  row[1] = '<span>158717 - UFOB</span>';
  row[5] = '<span>00024/2023</span>';
  row[16] = '23520.012518/2023-17';
  row[37] = `<tr><td><a href="${url}">Termo Aditivo</a></td><td>10/11/2026 09:05:58</td></tr>`;
  const wrongUnit = [...row];
  wrongUnit[1] = '158718';
  const token = 'X'.repeat(40);
  const documents = await readFederalDocuments({
    unitCode: '158717', contractNumber: '24/2023', processNumber: '23520012518202317', supplierDocument: null,
  }, async (request, init) => {
    if (!init?.method) return new Response(`<meta name="csrf-token" content="${token}">`, { headers: { 'Set-Cookie': 'session=public; Secure' } });
    assert.equal(String(request), 'https://contratos.comprasnet.gov.br/transparencia/contratos/search?unidade=158717&numero=00024%2F2023');
    assert.equal(new Headers(init.headers).get('cookie'), 'session=public');
    return Response.json({ recordsFiltered: 2, data: [wrongUnit, row] });
  });
  assert.deepEqual(documents, [{ sequence: 1, title: 'Termo Aditivo', typeName: null, publishedAt: '2026-11-10T09:05:58-03:00', url }]);
  assert.ok(officialDocumentDownloadId(url));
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
