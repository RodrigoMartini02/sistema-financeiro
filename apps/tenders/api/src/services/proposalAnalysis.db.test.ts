import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { closeLocalTestDatabase, createTestAccount, databaseTestsSkipReason, insertTestNotice,
  trackNotice, withRollback } from '../collector/dbTestSupport';
import { tenderPeople, tenderProposalAiSettings } from '../db/schema';
import type { TendersApiDeps } from '../routes/deps';
import { getProposalAnalysis, listProposalNotices, startProposalAnalysis } from './proposalAnalysis';
import { getProposalAiKey, getProposalAiSettings, setPreferredProposalProvider, setProposalAiKey } from './proposalAiSettings';
import { createProposalAdaptation, getProposalDraft, readProposalDraftInput as readDraft, saveProposalDraft } from './proposalDrafts';
import { TEST_DOCUMENT_TYPES } from './documentTypesTestSupport';
import { changePreparation, readPreparation } from './preparations';

const readProposalDraftInput = (body: unknown) => readDraft(body, TEST_DOCUMENT_TYPES);

describe('integrações e análise de propostas', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('isola chaves, análises e editais, reutiliza fontes idênticas, detecta retificação e não perde o que continua no edital', async () => {
    const env = 'TENDERS_PROPOSAL_AI_ENCRYPTION_KEY';
    const previous = 'TENDERS_PROPOSAL_AI_PREVIOUS_ENCRYPTION_KEY';
    const original = process.env[env];
    const originalPrevious = process.env[previous];
    process.env[env] = randomBytes(32).toString('base64');
    try {
      await withRollback(async (db) => {
        const owner = await createTestAccount(db, 'proposta-ia');
        const other = await createTestAccount(db, 'proposta-ia-outra');
        const { accountId } = owner;
        const noticeId = await insertTestNotice(db, { agencyCnpj: '12345678901234', purchaseYear: 2026,
          purchaseSequence: 1, purchaseNumber: '16/2026' });
        await trackNotice(db, { accountId, noticeId, status: 'PARTICIPAR', userId: owner.ownerId });
        assert.deepEqual((await listProposalNotices(db, accountId)).map(({ id }) => id), [noticeId]);
        assert.deepEqual(await listProposalNotices(db, other.accountId), []);
        await assert.rejects(getProposalAnalysis(db, other.accountId, noticeId, 'openai'), { status: 404 });

        await setProposalAiKey(db, accountId, 'openai', 'openai-key-ficticia');
        await setProposalAiKey(db, accountId, 'anthropic', 'anthropic-key-ficticia');
        await setPreferredProposalProvider(db, accountId, 'anthropic');
        assert.equal((await getProposalAiSettings(db, accountId)).preferred, 'anthropic');
        assert.deepEqual((await getProposalAiSettings(db, other.accountId)).configured, []);
        await assert.rejects(getProposalAiKey(db, other.accountId, 'openai'), { status: 409 });
        const [row] = await db.select({ openai: tenderProposalAiSettings.openai }).from(tenderProposalAiSettings)
          .where(eq(tenderProposalAiSettings.accountId, accountId));
        assert.ok(row?.openai && !row.openai.includes('openai-key-ficticia'));
        process.env[previous] = process.env[env];
        process.env[env] = randomBytes(32).toString('base64');
        assert.equal(await getProposalAiKey(db, accountId, 'openai'), 'openai-key-ficticia');

        let calls = 0;
        const [federal, contract] = ['8.1 Apresentar certidão federal emitida nos últimos 90 dias.', '8.2 Apresentar contrato social em vigor.'];
        const answer = (item: string, trecho: string, documento: string, tipo: string, change = {}) => ({ item, anexo: null, trecho, fonte: 1, pagina: 1,
          documento, tipo, tipoNovo: null, condicao: null, alternativa: null, exercicios: null, diasEmissao: null, diasSemValidade: null,
          modelo: null, forma: null, entrega: 'habilitacao', onde: 'arquivo', soPara: null, ...change });
        const both = [answer('8.1', federal, 'Certidão federal', 'CERTIDAO_FEDERAL', { diasEmissao: 90 }),
          answer('8.2', contract, 'Contrato social', 'CONTRATO_SOCIAL')];
        let text = federal + '\n' + contract;
        let answers = both;
        const deps: TendersApiDeps = {
          db, now: () => new Date(), userFiles: null,
          companyLookup: { lookup: async () => { throw new Error('Consulta não usada no teste'); } },
          contractStore: { query: async () => { throw new Error('Contratos não usados no teste'); },
            status: () => ({ ready: false, revision: null, publishedAt: null, today: null, totals: null }) },
          pncpDetails: { fetchDetailList: async (list) => list === 'arquivos' ? [
            { sequencialDocumento: 1, titulo: 'Edital', url: 'https://pncp.gov.br/api/pncp/v1/orgaos/12345678901234/compras/2026/1/arquivos/1' },
          ] : [{ numeroItem: 1, descricao: 'Serviço', unidadeMedida: 'UN', quantidade: 2 }] },
          proposalOfficialFetch: async () => new Response(text, { headers: { 'Content-Type': 'text/plain' } }),
          proposalProviderFetch: async (url, init) => {
            assert.equal(url, 'https://api.openai.com/v1/responses');
            assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer openai-key-ficticia');
            calls++;
            return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text',
              text: JSON.stringify({ exigencias: answers, avisos: [] }) }] }] });
          },
        };
        async function analyze() {
          await startProposalAnalysis(deps, accountId, noticeId, 'openai');
          for (let attempt = 0; attempt < 150; attempt++) {
            const analysis = await getProposalAnalysis(db, accountId, noticeId, 'openai');
            if (analysis.status !== 'running') {
              assert.equal(analysis.status, 'ready', analysis.error);
              return analysis.result;
            }
            await delay(15);
          }
          assert.fail('A análise não terminou no teste');
        }
        const first = await analyze();
        assert.deepEqual(first?.requirements.map(({ type, maxAgeDays, evidence }) => [type, maxAgeDays, evidence.verified, evidence.clauseVerified]),
          [['CERTIDAO_FEDERAL', 90, true, true], ['CONTRATO_SOCIAL', null, true, true]]);
        assert.equal(first?.items[0]?.quantity, 2);
        assert.equal(calls, 1);
        await analyze();
        assert.equal(calls, 1);
        const actor = { accountId, userId: owner.ownerId, role: 'TITULAR' as const };
        const sync = async () => changePreparation(db, actor, noticeId, { action: 'sync', revision: (await readPreparation(db, actor, noticeId)).revision });
        const listed = async () => (await readPreparation(db, actor, noticeId)).rows.map(({ item }) => [item.reference, !!item.source?.unconfirmed, !!item.removed]);
        await sync();

        // Na retificação a IA deixa passar o contrato social, que continua no texto: ele fica, para alguém conferir.
        text = 'Retificação do edital.\n' + text;
        answers = both.slice(0, 1);
        const rectified = await analyze();
        assert.equal(rectified?.sourcesChanged, true);
        assert.deepEqual(rectified?.requirements.map(({ type, unconfirmed }) => [type, !!unconfirmed]), [['CERTIDAO_FEDERAL', false], ['CONTRATO_SOCIAL', true]]);
        assert.equal(calls, 2);
        await sync();
        assert.deepEqual(await listed(), [['8.1', false, false], ['8.2', true, false]]);

        // Quando o texto sai mesmo do edital, a exigência sai da lista.
        text = 'Retificação do edital.\n' + federal;
        assert.equal((await analyze())?.requirements.length, 1);
        await sync();
        assert.deepEqual(await listed(), [['8.1', false, false], ['8.2', true, true]]);
        assert.equal(calls, 3);
        assert.equal((await getProposalAnalysis(db, accountId, noticeId, 'anthropic')).status, 'idle');
      });
    } finally {
      if (original === undefined) delete process.env[env];
      else process.env[env] = original;
      if (originalPrevious === undefined) delete process.env[previous];
      else process.env[previous] = originalPrevious;
    }
  });

  test('grava o representante da mesma empresa e preserva seu vínculo na readequada', () => withRollback(async (db) => {
    const { accountId } = await createTestAccount(db, 'representante-proposta');
    const other = await createTestAccount(db, 'representante-outra');
    const [representative] = await db.insert(tenderPeople).values({
      accountId, name: 'Representante de teste', cpf: '12345678901', roles: ['REPRESENTANTE'],
    }).returning({ id: tenderPeople.id });
    const representativeId = representative!.id;
    const input = readProposalDraftInput({ title: 'Rascunho', revision: 0, representativeId, items: [] });
    const id = randomUUID();
    await assert.rejects(saveProposalDraft(db, other.accountId, id, input), { status: 422 });
    assert.equal((await saveProposalDraft(db, accountId, id, input)).representativeId, representativeId);
    const adaptation = await createProposalAdaptation(db, accountId, id, 1);
    assert.equal(adaptation.representativeId, representativeId);
    await db.delete(tenderPeople).where(eq(tenderPeople.id, representativeId));
    assert.equal((await getProposalDraft(db, accountId, id)).representativeId, null);
  }));
});
