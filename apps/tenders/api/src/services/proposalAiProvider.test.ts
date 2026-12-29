import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { extractProposal, testProposalConnection } from './proposalAiProvider';
import { proposalInstructions, readProposalAnswer } from './proposalAiRequest';
import { openProposalKey, sealProposalKey } from './proposalAiSettings';
import { TEST_DOCUMENT_TYPES as types } from './documentTypesTestSupport';

const empty = JSON.stringify({ exigencias: [], avisos: [] });
const parts = [{ text: 'Fonte 1. Edital' }];
const signal = () => AbortSignal.timeout(10_000);
const answered = (text: string) => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const messageOf = async (promise: Promise<unknown>) => promise.then(() => assert.fail('Deveria falhar'), (error: Error) => error.message);

test('envia PDF, o pedido e o mesmo esquema somente ao provedor selecionado', async () => {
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
        assert.equal(body.instructions, proposalInstructions(types));
        assert.match(body.input[0].content[1].file_data, /^data:application\/pdf;base64,/);
        schemas.push(body.text.format.schema);
        return Response.json({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message',
          content: [{ type: 'output_text', text: empty }] }] });
      }
      assert.equal(input, 'https://api.anthropic.com/v1/messages');
      assert.equal(headers.get('x-api-key'), 'test-anthropic');
      assert.equal(headers.has('Authorization'), false);
      assert.deepEqual([body.model, body.output_config.effort, 'thinking' in body], ['claude-haiku-5-5', 'medium', false]);
      assert.equal(body.system, proposalInstructions(types));
      assert.equal(body.messages[0].content[1].source.media_type, 'application/pdf');
      schemas.push(body.output_config.format.schema);
      return Response.json({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: empty }] });
    };
    assert.deepEqual(await extractProposal(provider, 'test-' + provider, [
      ...parts, { filename: 'edital.pdf', pdf: Buffer.from('%PDF-1.7') },
    ], types, signal(), fake), { requirements: [], notices: [], complete: true });
  }
  assert.deepEqual(schemas[0], schemas[1]);
});

test('o pedido leva os tipos ativos da conta, com os outros nomes, e nunca o orçamento', () => {
  const listed = (id: string, name: string, archived = false, page: 'habilitacao' | 'orcamento' = 'habilitacao') => ({ id, name, page, archived });
  const request = proposalInstructions([listed('CERTIDAO_FGTS', 'Certidão do FGTS'), listed('LICENCA', 'Licença ambiental'),
    listed('ANTIGO', 'Tipo arquivado', true), listed('ORCAMENTO', 'Orçamento', false, 'orcamento')]);
  assert.ok(request.endsWith('CERTIDAO_FGTS = Certidão do FGTS (também: CRF)\nLICENCA = Licença ambiental'));
  assert.ok(proposalInstructions([]).endsWith('Nenhum cadastrado. Use tipo null.'));
});

test('lê a resposta linha a linha: a ruim fica fora, o detalhe ruim vira vazio e a leitura passa a parcial', () => {
  const row = { item: '8.2 b', anexo: null, trecho: 'b) certidão negativa de falência;', fonte: 1, pagina: 5, documento: 'Certidão de falência',
    tipo: 'CERTIDAO_FALENCIA', tipoNovo: null, condicao: ' ', alternativa: 'null', exercicios: null, diasEmissao: 0, diasSemValidade: 30,
    modelo: null, forma: null, entrega: 'habilitacao', onde: 'arquivo', soPara: 'Null' };
  const notice = { assunto: 'visita', texto: 'Visita facultativa.', obrigatorio: false, item: '4.1', trecho: '4.1 A visita é facultativa.', fonte: 1, pagina: 2 };
  const read = readProposalAnswer(JSON.stringify({ avisos: [notice], exigencias: [row,
    { ...row, onde: 'portal', entrega: 'contratacao', tipo: null, tipoNovo: { nome: 'Alvará', aba: 'outra' } }] }));
  assert.equal(read.complete, true);
  assert.deepEqual(read.requirements[0], { label: 'Certidão de falência', type: 'CERTIDAO_FALENCIA', suggestedType: null, annex: null,
    condition: null, alternative: null, fiscalYears: null, maxAgeDays: null, maxAgeDaysWithoutExpiry: 30, officialModel: null, form: null,
    phase: 'Habilitação', channel: 'file', onlyFor: null,
    evidence: { source: 1, page: 5, clause: '8.2 b', excerpt: 'b) certidão negativa de falência;' } });
  assert.deepEqual([read.requirements[1]?.phase, read.requirements[1]?.channel, read.requirements[1]?.suggestedType], ['Contratação', 'portal', null]);
  assert.deepEqual([read.notices[0]?.kind, read.notices[0]?.mandatory, read.notices[0]?.evidence.clause], ['visit', false, '4.1']);

  const partial = readProposalAnswer(JSON.stringify({ avisos: [{ ...notice, assunto: 'multa' }], exigencias: [row, { ...row, documento: '' }, 'texto'] }));
  assert.deepEqual([partial.requirements.length, partial.notices.length, partial.complete], [1, 0, false]);
});

test('mostra o motivo da falha sem copiar mensagens do provedor', async () => {
  const cases: [number, string, number, RegExp][] = [
    [401, 'x', 422, /recusou a chave/], [404, 'x', 422, /não aceitou/], [503, 'x', 502, /indisponível/],
    [429, 'exceed your rate limit of input tokens per minute', 429, /limite por minuto/], [429, 'insufficient_quota', 429, /saldo/],
    [400, 'Your credit balance is too low', 429, /saldo/], [400, 'prompt is too long: 1200000 tokens', 422, /grande demais/],
  ];
  for (const [upstream, detail, status, message] of cases) {
    await assert.rejects(extractProposal('anthropic', 'test-key', parts, types, signal(),
      async () => new Response(detail + ' conteúdo reservado', { status: upstream })), (error: Error & { status?: number }) => {
      assert.equal(error.status, status, detail);
      assert.match(error.message, message);
      return !error.message.includes('conteúdo reservado');
    });
  }
  const reply = (response: Response) => messageOf(extractProposal('anthropic', 'test-key', parts, types, signal(), async () => response));
  assert.match(await reply(Response.json({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"exig' }] })), /não coube na resposta/);
  assert.match(await reply(Response.json({ stop_reason: 'refusal', content: [] })), /se recusou a ler/);
  assert.match(await reply(answered('{"exigencias":[')), /análise incompleta/);
  assert.match(await reply(answered('{"exigencias":[]}')), /análise incompleta/);
  assert.match(await messageOf(extractProposal('openai', 'test-key', parts, types, signal(),
    async () => Response.json({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }))), /não coube na resposta/);
  assert.match(await messageOf(extractProposal('openai', 'test-key', parts, types, signal(), async () => Response.json({ status: 'completed',
    output: [{ type: 'message', content: [{ type: 'refusal' }] }] }))), /se recusou a ler/);
  assert.match(await messageOf(extractProposal('anthropic', 'test-key', parts, types, AbortSignal.abort(),
    async (_url, init) => { init?.signal?.throwIfAborted(); return answered(empty); })), /demorou mais/);
});

test('o teste da integração faz a menor chamada, sem o pedido do edital, e basta o provedor aceitar', async () => {
  for (const provider of ['openai', 'anthropic'] as const) {
    let body: Record<string, unknown> = {};
    await testProposalConnection(provider, 'test-key', signal(), async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return Response.json({ stop_reason: 'max_tokens', content: [] });
    });
    assert.equal(body[provider === 'openai' ? 'max_output_tokens' : 'max_tokens'], 16);
    assert.ok(JSON.stringify(body).length < 200);
    assert.match(await messageOf(testProposalConnection(provider, 'test-key', signal(), async () => new Response('', { status: 401 }))), /recusou a chave/);
  }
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
