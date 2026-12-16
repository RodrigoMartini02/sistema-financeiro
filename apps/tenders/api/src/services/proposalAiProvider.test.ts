import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { extractProposal } from './proposalAiProvider';
import { openProposalKey, sealProposalKey } from './proposalAiSettings';
import { collectProposalSources, resolveProposalExtraction } from './proposalAnalysisSources';

const extracted = { complete: true, items: [], requirements: [] };
const signal = () => AbortSignal.timeout(10_000);

test('envia PDF e o mesmo esquema de extração somente ao provedor selecionado', async () => {
  const schemas: unknown[] = [];
  for (const provider of ['openai', 'anthropic'] as const) {
    const fake: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      const body = JSON.parse(String(init?.body));
      assert.equal(init?.redirect, 'error');
      if (provider === 'openai') {
        assert.equal(input, 'https://api.openai.com/v1/responses');
        assert.equal(headers.get('Authorization'), 'Bearer test-openai');
        assert.equal(headers.has('x-api-key'), false);
        assert.equal(body.store, false);
        assert.match(body.input[0].content[1].file_data, /^data:application\/pdf;base64,/);
        schemas.push(body.text.format.schema);
        return Response.json({ status: 'completed', output: [{ type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify(extracted) }] }] });
      }
      assert.equal(input, 'https://api.anthropic.com/v1/messages');
      assert.equal(headers.get('x-api-key'), 'test-anthropic');
      assert.equal(headers.has('Authorization'), false);
      assert.equal(body.messages[0].content[1].source.media_type, 'application/pdf');
      schemas.push(body.output_config.format.schema);
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(extracted) }] });
    };
    assert.deepEqual(await extractProposal(provider, 'test-' + provider, [
      { text: 'Fonte 1. Edital' }, { filename: 'edital.pdf', pdf: Buffer.from('%PDF-1.7') },
    ], signal(), fake), extracted);
  }
  assert.deepEqual(schemas[0], schemas[1]);
});

test('mostra falhas de chave, cota e resposta incompleta sem copiar mensagens do provedor', async () => {
  const parts = [{ text: 'Fonte 1. Edital' }];
  for (const [upstream, expected] of [[401, 422], [429, 429], [404, 422], [503, 502]]) {
    await assert.rejects(extractProposal('openai', 'test-key', parts, signal(),
      async () => new Response('conteúdo reservado', { status: upstream })), (error: Error & { status?: number }) =>
      error.status === expected && !error.message.includes('conteúdo reservado'));
  }
  await assert.rejects(extractProposal('anthropic', 'test-key', parts, signal(),
    async () => Response.json({ stop_reason: 'max_tokens', content: [] })), { status: 422 });
});

test('a chave cifrada só abre para a conta e o provedor de origem', () => {
  const encryptionKey = randomBytes(32);
  const encrypted = sealProposalKey(encryptionKey, 2, 'anthropic', 'test-anthropic');
  assert.equal(openProposalKey(encryptionKey, 2, 'anthropic', encrypted), 'test-anthropic');
  assert.throws(() => openProposalKey(encryptionKey, 3, 'anthropic', encrypted));
  assert.throws(() => openProposalKey(encryptionKey, 2, 'openai', encrypted));
  assert.throws(() => openProposalKey(randomBytes(32), 2, 'anthropic', encrypted));
  assert.notEqual(sealProposalKey(encryptionKey, 2, 'anthropic', 'test-anthropic'), encrypted);
});

function pdfFixture(text: string) {
  const stream = text ? `BT /F1 12 Tf 40 200 Td (${text}) Tj ET` : '10 10 100 100 re f';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(pdf + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test('lê PDF textual por página, reserva leitura visual e recusa referência a fonte inexistente', async () => {
  const excerpt = 'Apresentar certidao federal emitida nos ultimos 90 dias.';
  const sources = [1, 2, 3].map((sequence) => ({ sequence, title: 'Edital ' + sequence, typeName: null,
    publishedAt: null, url: 'https://pncp.gov.br/api/pncp/v1/orgaos/12345678901234/compras/2026/1/arquivos/' + sequence }));
  const input = await collectProposalSources(sources, signal(), async (url) => {
    const last = String(url).at(-1);
    return last === '3' ? new Response(null, { status: 404 })
      : new Response(new Uint8Array(pdfFixture(last === '1' ? excerpt : '')), { headers: { 'content-type': 'application/pdf' } });
  });
  assert.deepEqual(input.sources.map(({ status }) => status), ['text', 'visual', 'unavailable']);
  assert.ok(input.parts.some((part) => 'text' in part && part.text.includes(excerpt)), JSON.stringify(
    input.parts.flatMap((part) => 'text' in part ? [part.text] : []),
  ));
  const requirement = { label: 'Certidão federal', type: 'CERTIDAO_FEDERAL', maxAgeDays: 90, condition: null };
  const result = resolveProposalExtraction({ ...extracted, requirements: [1, 2, 3].map((source) => ({
    ...requirement, label: requirement.label + ' ' + source, evidence: { source, page: 1, clause: '8.2', excerpt },
  })) }, [], input.checkEvidence);
  assert.deepEqual(result.requirements.map(({ evidence }) => evidence.verified), [true, false]);
  assert.equal(result.complete, false);
});
