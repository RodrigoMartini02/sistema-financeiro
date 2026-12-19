import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { accounts } from '../db/identity';
import { testCnpj } from './apiTestSupport';
import { saveStudio } from './documentStudio';
import { readProfile } from './profile';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertTestNotice,
  withRollback,
} from '../collector/dbTestSupport';
import { priceSelection, saveRule } from './pricingStore';
import { getCustomer, saveCustomer } from './customers';
import { getProduct, saveProduct } from './commercialCatalog';
import { productInput } from './commercialInput';
import { commercialPreview } from './commercialFiles';
import { createMemoryStorage } from '../objectStorageTestSupport';
import { commercialProducts, quoteEvents, tenderTrackings } from '../db/schema';
import { saveSheet, getSheet } from './commercialPrices';
import { saveQuote, getQuote, listQuotes, changeStatus, issueQuote } from './commercialQuotes';
import { sampleSheet } from './commercialFixtures.testHelpers';
import { issueInput, quoteInput, type QuoteInput } from './commercialQuote';

describe('Orçamentos por conta e revisão', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);
  test('numeração, cópia histórica, acesso por ID e concorrência', () =>
    withRollback(async (db) => {
      const { accountId: a, ownerId: user } = await createTestAccount(db, 'orcamento');
      const { accountId: b, ownerId: other } = await createTestAccount(db, 'outra');
      await db
        .update(accounts)
        .set({ document: testCnpj(629), legalName: 'Empresa de exemplo' })
        .where(eq(accounts.id, a));
      const customer = await saveCustomer(db, a, undefined, {
        cnpj: '22493902000140',
        legalName: 'Cliente de exemplo',
        parentId: null,
        revision: 0,
        archived: false,
        profile: {
          entityType: 'Prefeitura',
          tradeName: '',
          street: '',
          number: '',
          complement: '',
          district: '',
          municipalityCode: '4204202',
          city: 'Chapecó',
          state: 'SC',
          zipCode: '',
          email: '',
          phone: '',
          website: '',
          employees: 500,
          departments: ['Compras'],
          contacts: [],
        },
      });
      const sheet = sampleSheet();
      const product = sheet.products[0]!;
      await db.insert(commercialProducts).values({ accountId: a, ...product });
      const { storage, objects } = createMemoryStorage();
      const uploads = [
        {
          name: 'Folder.pdf',
          data: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),
        },
      ];
      await saveProduct(
        db,
        storage,
        a,
        product.id,
        productInput.parse({ name: product.name, revision: 1, uploads }),
      );
      const folder = (await getProduct(db, a, product.id)).materials[0]!;
      const { id, version } = await saveSheet(db, a, undefined, {
        name: 'Tabela',
        start: sheet.start,
        end: null,
        version: 0,
        rules: { ...sheet.rules, rates: [{ ...sheet.rules.rates[0]!, productId: product.id }] },
      });
      const input: QuoteInput = {
        tableId: id,
        version,
        customerId: customer.id,
        title: 'Título de teste',
        salesperson: 'Equipe',
        date: sheet.start,
        validDays: 60,
        months: 12,
        presentation: '',
        object: 'Teste',
        payment: 'Mensal',
        conditions: '',
        population: 15000,
        materialIds: [folder.id],
        paperId: 'none',
        lines: [
          {
            components: [{ productId: product.id }],
            unit: '',
            description: '',
            quantity: '1',
            charge: 'bill',
            discount: 0,
            negotiated: 250000,
          },
        ],
      };
      const first = await saveQuote(db, a, user, input);
      const next = await saveQuote(db, a, user, input);
      await assert.rejects(getQuote(db, b, first.id, input.date), { status: 404 });
      await assert.rejects(getSheet(db, b, id, version), { status: 404 });
      await assert.rejects(saveQuote(db, b, other, input));
      await assert.rejects(changeStatus(db, b, other, first.id, input.date, { ...first, status: 'sent' }));
      assert.equal((await listQuotes(db, b, input.date, { q: '', page: 0 })).length, 0);
      const template = { id: randomUUID(), revision: 1 };
      const tokens = [
        'customer.name',
        'customer.cnpj',
        'customer.department',
        'proposal.items',
        'proposal.salesperson',
        'proposal.total',
        'proposal.words',
        'proposal.validity',
        'proposal.months',
      ];
      const payload = {
        kind: 'template',
        documentType: 'ORCAMENTO',
        letterheadId: 'none',
        layout: {
          top: 30,
          bottom: 20,
          left: 30,
          right: 20,
          spacing: 1.5,
          after: 6,
          safety: 3,
          institutional: true,
        },
        values: { 'customer.name': 'Exemplo', 'proposal.total': 'Valor antigo' },
        noticeId: null,
        proposalId: null,
        representativeId: null,
        partnerId: null,
        body: {
          type: 'doc',
          content: tokens.map((token) => ({
            type: 'paragraph',
            content: [{ type: 'documentToken', attrs: { token, label: token } }],
          })),
        },
      };
      await saveStudio(db, null, a, template.id, { revision: 0, title: 'Proposta', payload });
      const quote = { ...input, template, object: '', payment: '', salesperson: 'Ignorar remetente' };
      await assert.rejects(saveQuote(db, b, other, quote), { status: 404 });
      await assert.rejects(saveQuote(db, a, user, { ...quote, template: { ...template, revision: 10 } }), {
        status: 404,
      });
      const created = await saveQuote(db, a, user, quote);
      await saveStudio(db, null, a, template.id, {
        revision: 1,
        title: 'Outro modelo',
        payload: { ...payload, body: { type: 'doc', content: [{ type: 'paragraph' }] } },
      });
      await assert.rejects(
        saveQuote(db, a, user, { ...quote, template: { ...template, revision: 2 } }),
        /Tabela de itens/,
      );
      const stored = (await getQuote(db, a, created.id, input.date)).snapshot;
      const owner = await readProfile(db, user);
      assert.equal(stored.input.salesperson, [owner.name, owner.lastName].filter(Boolean).join(' '));
      assert.equal(stored.values['customer.name'], customer.legalName);
      assert.equal(stored.values['customer.department'], 'Compras');
      assert.equal(stored.values['proposal.total'], 'R$ 30.000,00');
      assert.equal(stored.values['proposal.months'], '12');
      assert.equal(stored.values['proposal.salesperson'], stored.input.salesperson);
      assert.equal(stored.template?.title, 'Proposta');
      assert.deepEqual(stored.template?.writing.body, payload.body);
      assert.equal(stored.template?.grids['proposal.items']?.[1]?.[3], '12');
      assert.equal(stored.template?.grids['proposal.items']?.[1]?.[6], '30.000,00');
      // Um campo obrigatório ausente deve impedir a emissão mesmo pela chamada direta.
      const withDelivery = {
        ...payload,
        body: {
          ...payload.body,
          content: [
            ...payload.body.content,
            {
              type: 'paragraph',
              content: [{ type: 'documentToken', attrs: { token: 'proposal.delivery', label: 'Entrega' } }],
            },
          ],
        },
      };
      await saveStudio(db, null, a, template.id, {
        revision: 2,
        title: 'Proposta com entrega',
        payload: withDelivery,
      });
      const draft = await saveQuote(db, a, user, { ...quote, template: { ...template, revision: 3 } });
      const pending = (await getQuote(db, a, draft.id, input.date)).snapshot;
      assert.ok(pending.template?.missing.includes('Condições de entrega'));
      await assert.rejects(
        issueQuote(db, storage, a, user, draft.id, input.date, {
          ...draft,
          pdf: uploads[0]!,
        }),
        /campos do modelo/,
      );
      await saveStudio(db, null, a, template.id, {
        revision: 3,
        title: 'Proposta com entrega',
        payload: { ...withDelivery, values: { 'proposal.delivery': 'Em 15 dias' } },
      });
      const revised = await saveQuote(db, a, user, { ...quote, template: { ...template, revision: 4 } }, draft);
      const updated = (await getQuote(db, a, revised.id, input.date)).snapshot;
      assert.equal(updated.values['proposal.delivery'], 'Em 15 dias');
      assert.ok(!updated.template?.missing.includes('Condições de entrega'));
      const manual = quoteInput.parse({
        ...quote,
        lines: [],
        items: [
          {
            number: 'A',
            description: 'Descrição livre',
            unit: 'mês',
            quantity: '12',
            unitPrice: '19.995',
            discount: '10',
            total: '1',
            basis: 'price',
          },
          {
            number: 'B',
            description: 'Implantação',
            unit: 'un',
            quantity: '3',
            unitPrice: null,
            discount: null,
            total: '100',
            basis: 'total',
          },
        ],
      });
      assert.ok(!quoteInput.safeParse({ ...manual, lines: input.lines }).success);
      assert.ok(!quoteInput.safeParse({ ...manual, template: undefined }).success);
      await assert.rejects(saveQuote(db, b, other, manual), { status: 404 });
      const savedFree = await saveQuote(db, a, user, manual);
      const free = await getQuote(db, a, savedFree.id, input.date);
      assert.equal(free.total, 31595);
      assert.deepEqual(free.history, []);
      assert.deepEqual(free.events, []);
      assert.deepEqual(await db.select().from(quoteEvents).where(eq(quoteEvents.id, free.id)), []);
      // Eventos de rascunho anteriores à simplificação não entram no histórico.
      await db.insert(quoteEvents).values({
        accountId: a,
        id: free.id,
        revision: free.revision,
        change: free.change,
        actorId: user,
        action: 'draft',
      });
      assert.equal(free.snapshot.input.items?.[0]?.total, '215.95');
      assert.equal(free.snapshot.input.items?.[1]?.unitPrice, '33.333333');
      assert.equal(free.snapshot.template?.grids['proposal.items']?.[1]?.[1], 'Descrição livre');
      assert.equal(free.snapshot.template?.grids['proposal.items']?.[1]?.[3], '12');
      assert.equal(free.snapshot.values['proposal.total'], 'R$ 315,95');
      assert.equal(free.snapshot.solutions.length, 0);
      assert.equal(free.snapshot.input.noticeId, undefined);
      const noticeId = await insertTestNotice(db, {
        purchaseNumber: '042/2026',
        processNumber: '123/2026',
        procurementObject: 'Serviços de gestão',
        agencyName: customer.legalName,
        agencyCnpj: customer.cnpj,
      });
      const noticeTemplate = { id: randomUUID(), revision: 1 };
      const noticeFields = ['notice.number', 'notice.process', 'notice.object'].map((token) => ({
        type: 'paragraph',
        content: [{ type: 'documentToken', attrs: { token, label: token } }],
      }));
      await saveStudio(db, null, a, noticeTemplate.id, {
        revision: 0,
        title: 'Proposta com edital',
        payload: { ...payload, body: { ...payload.body, content: [...payload.body.content, ...noticeFields] } },
      });
      const linked = { ...manual, noticeId, template: noticeTemplate };
      await db.insert(tenderTrackings).values([
        { accountId: b, noticeId, status: 'PARTICIPAR' },
        { accountId: a, noticeId, status: 'ANALISAR' },
      ]);
      await assert.rejects(saveQuote(db, a, user, linked), /Vou participar/);
      await db.update(tenderTrackings).set({ status: 'PARTICIPAR' }).where(eq(tenderTrackings.accountId, a));
      const attached = await saveQuote(db, a, user, linked);
      const linkedSnapshot = (await getQuote(db, a, attached.id, input.date)).snapshot;
      assert.equal(linkedSnapshot.input.noticeId, noticeId);
      assert.equal(linkedSnapshot.template?.writing.noticeId, noticeId);
      assert.equal(linkedSnapshot.values['notice.number'], '042/2026');
      assert.equal(linkedSnapshot.values['notice.process'], '123/2026');
      assert.equal(linkedSnapshot.values['notice.object'], 'Serviços de gestão');
      assert.equal(linkedSnapshot.values['proposal.total'], free.snapshot.values['proposal.total']);
      await db.update(tenderTrackings).set({ status: 'PARTICIPEI' }).where(eq(tenderTrackings.accountId, a));
      await assert.rejects(saveQuote(db, a, user, linked, attached), /Vou participar/);
      await saveQuote(db, a, user, manual, attached);
      assert.equal((await getQuote(db, a, attached.id, input.date)).snapshot.input.noticeId, undefined);
      assert.equal(
        (await getQuote(db, a, attached.id, input.date, 1)).snapshot.values['notice.number'],
        '042/2026',
      );

      const previousFiles = objects.size;
      const request = issueInput.parse({ revision: free.revision, change: free.change, pdf: uploads[0] });
      assert.ok(!issueInput.safeParse({ ...request, word: uploads[0] }).success);
      await issueQuote(db, storage, a, user, free.id, input.date, request);
      const issued = await getQuote(db, a, free.id, input.date);
      assert.ok(issued.pdfId);
      assert.equal(issued.wordId, null);
      assert.deepEqual(
        issued.history.map((item) => item.pdfId),
        [issued.pdfId],
      );
      assert.deepEqual(
        issued.events.map((event) => event.action),
        ['issued'],
      );
      assert.match(issued.events[0]!.at, /T\d\d:\d\d:\d\d-03:00$/);
      assert.equal(objects.size, previousFiles + 1);
      const pdf = await commercialPreview(db, storage, a, issued.pdfId);
      assert.equal(pdf.mime, 'application/pdf');
      assert.equal(Buffer.from(pdf.bytes).toString(), '%PDF-1.4\n%%EOF');
      await assert.rejects(commercialPreview(db, storage, b, issued.pdfId), { status: 404 });
      await assert.rejects(issueQuote(db, storage, a, user, free.id, input.date, request), { status: 409 });
      const sent = await changeStatus(db, a, user, free.id, input.date, {
        revision: issued.revision,
        change: issued.change,
        status: 'sent',
      });
      const working = await saveQuote(db, a, user, manual, sent);
      const updatedWorking = await saveQuote(db, a, user, manual, working);
      const progress = await getQuote(db, a, free.id, input.date);
      assert.equal(progress.pdfId, null);
      assert.deepEqual(
        progress.history.map((entry) => entry.pdfId),
        [issued.pdfId],
      );
      await issueQuote(db, storage, a, user, free.id, input.date, {
        ...request,
        revision: updatedWorking.revision,
        change: updatedWorking.change,
      });
      const published = await getQuote(db, a, free.id, input.date);
      assert.ok(published.pdfId && published.pdfId !== issued.pdfId);
      assert.deepEqual(
        published.history.map((entry) => entry.pdfId),
        [published.pdfId, issued.pdfId],
      );
      await assert.rejects(
        saveQuote(db, a, user, { ...manual, items: [{ ...manual.items![0]!, description: '' }] }),
        /descrição/,
      );
      await saveProduct(db, storage, a, product.id, productInput.parse({ name: 'Outro nome', revision: 2 }));
      assert.equal((await getProduct(db, a, product.id)).materials.length, 0);
      assert.deepEqual((await getSheet(db, a, id, version)).products[0]?.materialIds, [folder.id]);
      await saveCustomer(db, a, customer.id, { ...customer, legalName: 'Nome novo' });
      await saveQuote(db, a, user, { ...input, months: 6 }, first);
      await assert.rejects(saveQuote(db, a, user, input, first), { status: 409 });
      const old = await getQuote(db, a, first.id, input.date, 1);
      assert.deepEqual(old.snapshot.materials, [folder]);
      const current = await getQuote(db, a, first.id, input.date);
      assert.deepEqual([old.customerName, old.total, old.number], [customer.legalName, 3000000, 1]);
      assert.deepEqual(
        [current.customerName, current.total, current.number, current.events.length, current.history.length],
        ['Nome novo', 1500000, 1, 0, 0],
      );
      assert.equal((await getQuote(db, a, next.id, input.date)).number, 2);

      // Nenhuma tabela fictícia ou material em propostas novas.
      const freeInput = { ...manual, tableId: undefined, version: undefined, materialIds: [] };
      assert.ok(!quoteInput.safeParse({ ...freeInput, version: 1 }).success);
      assert.ok(!quoteInput.safeParse({ ...freeInput, tableId: id }).success);
      assert.ok(!quoteInput.safeParse({ ...freeInput, materialIds: [folder.id] }).success);
      const simple = await saveQuote(db, a, user, quoteInput.parse(freeInput));
      const standalone = await getQuote(db, a, simple.id, input.date);
      assert.equal(standalone.total, 31595);
      assert.equal(standalone.snapshot.input.tableId, undefined);
      assert.deepEqual(standalone.snapshot.materials, []);
      await issueQuote(db, storage, a, user, simple.id, input.date, { ...request, change: simple.change });
      const rule = {
        name: 'Colaboradores atendidos',
        criterion: 'employees' as const,
        active: true,
        version: 0,
        bands: [{ min: 0, max: 30, factor: 13000 }],
        products: [{ productId: product.id, baseCents: 170000 }],
      };
      const savedRule = await saveRule(db, a, undefined, rule);
      const selection = { productIds: [product.id], measures: { employees: 30 } };
      const { reference } = await priceSelection(db, a, selection);
      const pricing = { ...selection, reference, manual: false };
      const calculated = quoteInput.parse({
        ...freeInput,
        pricing,
        items: [{ ...manual.items![0], unitPrice: '2210' }, manual.items![1]],
      });
      await assert.rejects(saveQuote(db, a, user, { ...freeInput, pricing }), { status: 412 });
      const priced = await saveQuote(db, a, user, calculated);
      await saveRule(db, a, savedRule.id, {
        ...rule,
        version: savedRule.version,
        bands: [{ min: 0, max: null, factor: 15000 }],
      });
      await assert.rejects(saveQuote(db, a, user, calculated), { status: 412 });
      await issueQuote(db, storage, a, user, priced.id, input.date, { ...request, change: priced.change });
      const frozen = await getQuote(db, a, priced.id, input.date);
      assert.equal(frozen.snapshot.pricing?.unitCents, 221000);
      assert.equal(frozen.snapshot.pricing?.products[0]?.owner?.version, 1);
      assert.equal(frozen.snapshot.pricing?.measures.employees, 30);
      assert.equal((await getCustomer(db, a, customer.id)).profile.employees, 500);
      assert.equal(frozen.snapshot.input.items?.[0]?.quantity, '12');
      assert.equal(frozen.snapshot.input.items?.[1]?.total, '100.00');
      assert.equal(frozen.total, 2396800);
      assert.ok(frozen.pdfId);
      const updatedReference = await priceSelection(db, a, selection);
      const negotiated = await saveQuote(db, a, user, {
        ...freeInput,
        pricing: { ...pricing, reference: updatedReference.reference, manual: true },
      });
      const offer = await getQuote(db, a, negotiated.id, input.date);
      assert.equal(offer.total, 31595);
      assert.equal(offer.snapshot.pricing?.unitCents, 255000);
      assert.equal(offer.snapshot.pricing?.manual, true);
    }));
});
