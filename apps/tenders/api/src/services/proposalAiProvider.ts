import { z } from 'zod';
import type { DocumentTypeDefinition } from '../domains';
import { RequestInputError } from '../utils/requestInput';
import { proposalInstructions, proposalSchema, readProposalAnswer, type ProposalExtraction } from './proposalAiRequest';
import { PROPOSAL_PROVIDER_NAMES, type ProposalProvider } from './proposalAnalysisTypes';

export type ProposalAiPart = { text: string } | { filename: string; pdf: Buffer };

/** O modelo de cada provedor e o limite de resposta. No da Anthropic, o raciocínio também conta no limite. */
const MODELS = {
  openai: { id: 'gpt-4.1-mini', maxOutputTokens: 32_768 },
  anthropic: { id: 'claude-haiku-5-5', maxOutputTokens: 64_000 },
} as const;

/** O texto do provedor só escolhe a mensagem: não aparece na tela nem no log. */
async function providerError(name: string, response: Response) {
  const detail = (await response.text().catch(() => '')).slice(0, 2_000);
  const { status } = response;
  if ([401, 403].includes(status)) return new RequestInputError(name + ' recusou a chave ou o acesso ao modelo.', 422);
  if (status === 429 && /rate.?limit|tokens per min/i.test(detail)) {
    return new RequestInputError(`O edital passou do limite por minuto da sua chave na ${name}. Aguarde um minuto e tente de novo.`, 429);
  }
  // A Anthropic avisa a falta de saldo com 400.
  if ([402, 429].includes(status) || /credit balance|usage limits/i.test(detail)) {
    return new RequestInputError('Confira o saldo, a cota e o limite de uso da ' + name + '.', 429);
  }
  if (status === 413 || /too long|too large|context.?(?:length|window)/i.test(detail)) {
    return new RequestInputError('O edital é grande demais para a ' + name + '. Inclua as exigências manualmente.', 422);
  }
  if ([400, 404, 422].includes(status)) {
    return new RequestInputError(name + ' não aceitou o modelo ou o arquivo enviado.', 422);
  }
  return new RequestInputError(name + ' está indisponível no momento.', 502);
}

async function callProvider(
  provider: ProposalProvider, apiKey: string, body: object, signal: AbortSignal, fetcher: typeof fetch,
): Promise<unknown> {
  const openai = provider === 'openai';
  const name = PROPOSAL_PROVIDER_NAMES[provider];
  const url = openai ? 'https://api.openai.com/v1/responses' : 'https://api.anthropic.com/v1/messages';
  const headers: Record<string, string> = openai ? { Authorization: 'Bearer ' + apiKey }
    : { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  try {
    const response = await fetcher(url, {
      method: 'POST', headers: new Headers({ ...headers, 'Content-Type': 'application/json' }),
      body: JSON.stringify(body), signal, redirect: 'error',
    });
    if (!response.ok) throw await providerError(name, response);
    return await response.json();
  } catch (error) {
    if (error instanceof RequestInputError) throw error;
    if (signal.aborted) throw new RequestInputError(name + ' demorou mais que o limite da análise.', 504);
    const cause = error instanceof Error ? error.cause : null;
    console.warn('Proposal AI provider unreachable:', { provider, code: cause instanceof Error && 'code' in cause ? cause.code : null });
    throw new RequestInputError('Não foi possível consultar ' + name + ' agora.', 502);
  }
}

const content = z.array(z.object({ type: z.string(), text: z.string().optional() }));
const openAiResponse = z.object({
  status: z.string(),
  incomplete_details: z.object({ reason: z.string().nullish() }).nullish(),
  output: z.array(z.object({ type: z.string(), content: content.nullish() })),
});
const anthropicResponse = z.object({ stop_reason: z.string().nullable(), content });

/** O texto da resposta, só quando o modelo terminou: lista cortada pareceria completa. */
function answerText(provider: ProposalProvider, payload: unknown): string {
  const name = PROPOSAL_PROVIDER_NAMES[provider];
  let blocks: z.infer<typeof content>;
  let end: string | null | undefined;
  if (provider === 'openai') {
    const response = openAiResponse.parse(payload);
    blocks = response.output.filter(({ type }) => type === 'message').flatMap((message) => message.content ?? []);
    end = response.status === 'completed' ? 'finished' : response.incomplete_details?.reason;
  } else {
    const response = anthropicResponse.parse(payload);
    blocks = response.content;
    end = response.stop_reason === 'end_turn' ? 'finished' : response.stop_reason;
  }
  if (['refusal', 'content_filter'].includes(end ?? '') || blocks.some(({ type }) => type === 'refusal')) {
    throw new RequestInputError(name + ' se recusou a ler este edital. Inclua as exigências manualmente.', 422);
  }
  if (['max_tokens', 'max_output_tokens', 'model_context_window_exceeded'].includes(end ?? '')) {
    throw new RequestInputError('A lista deste edital não coube na resposta da ' + name + '. Tente analisar de novo.', 422);
  }
  if (end !== 'finished') throw new SyntaxError('Unexpected end of answer');
  return blocks.filter(({ type }) => type === (provider === 'openai' ? 'output_text' : 'text'))
    .map((block) => block.text ?? '').join('');
}

/** Lê o edital inteiro numa chamada: dividido em partes, o modelo repete exigências e perde as remissões. */
export async function extractProposal(
  provider: ProposalProvider, apiKey: string, parts: ProposalAiPart[],
  types: readonly Pick<DocumentTypeDefinition, 'id' | 'name' | 'page' | 'archived'>[],
  signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<ProposalExtraction> {
  const { id: model, maxOutputTokens } = MODELS[provider];
  const instructions = proposalInstructions(types);
  const format = { type: 'json_schema', schema: proposalSchema };
  const body = provider === 'openai' ? {
    model, store: false, instructions, max_output_tokens: maxOutputTokens,
    text: { format: { ...format, name: 'edital', strict: true } },
    input: [{ role: 'user', content: parts.map((part) => 'text' in part ? { type: 'input_text', text: part.text } : {
      type: 'input_file', filename: part.filename, file_data: 'data:application/pdf;base64,' + part.pdf.toString('base64'),
    }) }],
  } : {
    model, system: instructions, max_tokens: maxOutputTokens,
    // No esforço baixo o modelo deixou passar exigências que só estavam no termo de referência.
    output_config: { effort: 'medium', format },
    messages: [{ role: 'user', content: parts.map((part) => 'text' in part ? { type: 'text', text: part.text } : {
      type: 'document', title: part.filename, source: {
        type: 'base64', media_type: 'application/pdf', data: part.pdf.toString('base64'),
      },
    }) }],
  };
  const payload = await callProvider(provider, apiKey, body, signal, fetcher);
  try {
    return readProposalAnswer(answerText(provider, payload));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      throw new RequestInputError(PROPOSAL_PROVIDER_NAMES[provider] + ' retornou uma análise incompleta. Tente analisar de novo.', 422);
    }
    throw error;
  }
}

/** Confere a chave, o saldo e o acesso ao modelo com a menor chamada possível: basta o provedor aceitar. */
export async function testProposalConnection(
  provider: ProposalProvider, apiKey: string, signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<void> {
  const { id: model } = MODELS[provider];
  const prompt = 'Responda: ok';
  await callProvider(provider, apiKey, provider === 'openai'
    ? { model, store: false, max_output_tokens: 16, input: prompt }
    : { model, max_tokens: 16, messages: [{ role: 'user', content: prompt }] }, signal, fetcher);
}
