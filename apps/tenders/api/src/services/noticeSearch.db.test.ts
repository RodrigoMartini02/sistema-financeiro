import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { addCalendarDays, brasiliaDate } from '../collector/dates';
import { tenderFavorites } from '../db/schema';
import { TRACKING_STATUSES } from '../domains';
import type { TendersDb } from '../collector/database';
import {
  closeLocalTestDatabase,
  createTestAccount,
  databaseTestsSkipReason,
  insertSavedSearch,
  insertTestNotice,
  trackNotice,
  withRollback,
} from '../collector/dbTestSupport';
import { requesterOf, uniqueToken, type TestAccount } from './apiTestSupport';
import {
  criteriaOnlyFilters,
  EMPTY_CRITERIA,
  numberGroupsOf,
  readTrackingBoard,
  searchNotices,
  type NoticeCriteria,
  type NoticeSearchFilters,
  type SearchRequester,
} from './noticeSearch';
import { parseSearchText } from './searchText';

// Busca da tela (escopo, seção 8.1). Cada teste usa uma palavra única nos
// objetos, para a base local (com editais reais) não interferir.

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function filtersFor(token: string, overrides: Partial<NoticeSearchFilters> = {}, criteria: Partial<NoticeCriteria> = {}): NoticeSearchFilters {
  return {
    ...criteriaOnlyFilters({ ...EMPTY_CRITERIA, terms: [token], ...criteria }, 100),
    hideDiscarded: true,
    ...overrides,
  };
}

async function idsOf(tx: TendersDb, requester: SearchRequester, filters: NoticeSearchFilters): Promise<number[]> {
  const result = await searchNotices(tx, requester, filters);
  return result.items.map((item) => item.id);
}

describe('busca de editais (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('quadro em lote mantém paridade de etapas, favoritos, esfera e prazos', async () => {
    await withRollback(async (tx) => {
      const requester = requesterOf(await createTestAccount(tx, 'quadro-conta'));
      const other = requesterOf(await createTestAccount(tx, 'quadro-outra'));
      const day = brasiliaDate(new Date());
      const deadline = (days: number) => `${addCalendarDays(day, days)}T12:00:00-03:00`;
      const tracked = await insertTestNotice(tx, { governmentSphere: 'M', proposalClosesAt: deadline(6) });
      const interested = await insertTestNotice(tx, { governmentSphere: 'M', proposalClosesAt: deadline(7) });
      const discarded = await insertTestNotice(tx, { governmentSphere: 'M', proposalClosesAt: deadline(-1) });
      const federal = await insertTestNotice(tx, { governmentSphere: 'F', proposalClosesAt: deadline(1) });
      await trackNotice(tx, { ...requester, noticeId: tracked, status: 'PARTICIPAR' });
      await trackNotice(tx, { ...requester, noticeId: discarded, status: 'DESCARTADO' });
      await trackNotice(tx, { ...requester, noticeId: federal, status: 'ANALISAR' });
      await trackNotice(tx, { ...other, noticeId: interested, status: 'PARTICIPEI' });
      await tx.insert(tenderFavorites).values([
        { ...requester, noticeId: tracked },
        { ...requester, noticeId: interested },
        { ...other, noticeId: discarded },
      ]);

      for (const scope of ['M', 'F'] as const) {
        for (const deadlineStart of [null, day]) {
          const stages = deadlineStart ? TRACKING_STATUSES.slice(0, 3) : TRACKING_STATUSES;
          const expected = await Promise.all(stages.map(async (status) => {
            const { items, total } = await searchNotices(tx, requester, {
              ...criteriaOnlyFilters(EMPTY_CRITERIA, 100),
              trackingStatuses: [status],
              openOnly: Boolean(deadlineStart),
              closingFrom: deadlineStart,
              closingTo: deadlineStart ? addCalendarDays(deadlineStart, 6) : null,
            }, scope);
            return { status, items, total };
          }));
          assert.deepEqual(await readTrackingBoard(tx, requester, scope, deadlineStart), expected);
        }
      }
    });
  });

  test('texto: frase, exclusão, modos E e OU, singular e plural, trecho destacado', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-texto');
      const token = uniqueToken();
      const software = await insertTestNotice(tx, { procurementObject: `Licença de softwares de gestão tributária ${token}` });
      const printer = await insertTestNotice(tx, { procurementObject: `Locação de impressoras e software ${token}` });

      const parsed = parseSearchText(`${token} "gestão tributária" -impressora`);
      const result = await searchNotices(tx, requesterOf(account), filtersFor(token, {}, parsed));
      assert.deepEqual(result.items.map((item) => item.id), [software]);
      assert.match(result.items[0]?.highlightedExcerpt ?? '', /<<gestão>> <<tributária>>/);

      assert.deepEqual(
        (await idsOf(tx, requesterOf(account), filtersFor(token, {}, { terms: [token, 'software'], termsMode: 'E' }))).sort(),
        [software, printer].sort(),
        'software também acha softwares',
      );
      assert.deepEqual(
        await idsOf(tx, requesterOf(account), filtersFor(token, {}, { terms: [token, 'impressora'], termsMode: 'E' })),
        [printer],
      );
      assert.deepEqual(
        (await idsOf(tx, requesterOf(account), filtersFor(token, {}, { terms: [`${token} tributária`, `${token} impressoras`], termsMode: 'OU' }))).length,
        0,
        'frase exige a ordem das palavras',
      );
    });
  });

  test('Capivari de Baixo: o pregão de gestão tributária entra com as flexões no filtro de município', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-capivari');
      const requester = requesterOf(account);
      const token = uniqueToken();
      const data = { state: 'SC', cityIbgeCode: '4203956', proposalClosesAt: '2026-12-09T08:00:00-03:00' };
      const notice = await insertTestNotice(tx, {
        ...data, purchaseNumber: 'PE 42', processNumber: '109/2026',
        procurementObject: `Licenciamento de solução informatizada de gestão tributária municipal ${token}`,
      });
      await insertTestNotice(tx, { ...data, procurementObject: `Licenciamento de gestão ambiental ${token}` });

      const common = { cityIbgeCodes: [data.cityIbgeCode], termsMode: 'E' } as const;
      const filters = (term: string, expandPositiveTerms = true) => filtersFor(token, { openOnly: false, expandPositiveTerms }, {
        cityIbgeCodes: [...common.cityIbgeCodes], terms: [token, term], termsMode: common.termsMode,
      });
      for (const term of ['tributario', 'tributário', 'tributaria', 'tributária', 'gestão tributário']) {
        const page = await searchNotices(tx, requester, filters(term), undefined, async (_name, work) => work(), 'page');
        assert.deepEqual(page.items.map(({ id }) => id), [notice], term);
        assert.match(page.items[0]?.highlightedExcerpt ?? '', /<<tributária>>/);
      }
      const count = await searchNotices(tx, requester, filters('tributario'), undefined, async (_name, work) => work(), 'total');
      assert.equal(count.total, 1);
      assert.deepEqual(await idsOf(tx, requester, filters('tributário gestão')), []);
      assert.deepEqual(await idsOf(tx, requester, filters('tributario', false)), []);
    });
  });

  test('UF, modalidade, órgão, município, valor e "incluir sem valor"', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-filtros');
      const token = uniqueToken();
      const base = { procurementObject: `Aquisição ${token}` };
      const maPregao = await insertTestNotice(tx, {
        ...base,
        state: 'MA',
        modalityId: 6,
        agencyCnpj: '06307102000130',
        cityIbgeCode: '2111300',
        estimatedTotalValue: '50000.00',
      });
      const piDispensa = await insertTestNotice(tx, { ...base, state: 'PI', modalityId: 8, estimatedTotalValue: '500000.00' });
      const withoutValue = await insertTestNotice(tx, { ...base, state: 'MA', modalityId: 6, estimatedTotalValue: null });

      assert.deepEqual((await idsOf(tx, requesterOf(account), filtersFor(token, {}, { states: ['MA'] }))).sort(), [maPregao, withoutValue].sort());
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, {}, { modalities: [8] })), [piDispensa]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, {}, { agencyCnpjs: ['06307102000130'] })), [maPregao]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, {}, { cityIbgeCodes: ['2111300'] })), [maPregao]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, {}, { minValue: '100000' })), [piDispensa]);
      assert.deepEqual(
        (await idsOf(tx, requesterOf(account), filtersFor(token, {}, { minValue: '100000', includeWithoutValue: true }))).sort(),
        [piDispensa, withoutValue].sort(),
      );
    });
  });

  test('só abertos por padrão; períodos de publicação e encerramento em dias de Brasília', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-datas');
      const token = uniqueToken();
      const closed = await insertTestNotice(tx, { procurementObject: `Edital ${token}`, proposalClosesAt: inDays(-1) });
      const suspended = await insertTestNotice(tx, { procurementObject: `Edital ${token}`, situationId: 4 });
      const october = await insertTestNotice(tx, {
        procurementObject: `Edital ${token}`,
        publishedAt: '2026-10-01T23:30:00',
        proposalClosesAt: '2099-10-20T10:00:00',
      });

      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token)), [october]);
      assert.deepEqual(
        (await idsOf(tx, requesterOf(account), filtersFor(token, { openOnly: false }))).sort(),
        [closed, suspended, october].sort(),
      );
      assert.deepEqual(
        await idsOf(tx, requesterOf(account), filtersFor(token, { publishedFrom: '2026-10-01', publishedTo: '2026-10-01' })),
        [october],
        '23:30 de Brasília ainda é dia 1º',
      );
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { publishedFrom: '2026-10-02' })), []);
      assert.deepEqual(
        await idsOf(tx, requesterOf(account), filtersFor(token, { closingFrom: '2099-10-20', closingTo: '2099-10-20' })),
        [october],
      );
    });
  });

  test('esfera e situação: filtros da tela, sem diferenciar maiúsculas; combinam entre si, com os critérios e com "só abertos"; sem esfera fica de fora', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-esfera');
      const requester = requesterOf(account);
      const token = uniqueToken();
      const base = { procurementObject: `Aquisição ${token}`, proposalClosesAt: inDays(10) };
      const federal = await insertTestNotice(tx, { ...base, governmentSphere: 'F', state: 'MA' });
      const municipal = await insertTestNotice(tx, { ...base, governmentSphere: ' m ', state: 'PI' });
      const revoked = await insertTestNotice(tx, { ...base, governmentSphere: 'E', situationId: 2, state: 'MA' });
      const suspended = await insertTestNotice(tx, { ...base, governmentSphere: 'M', situationId: 4, state: 'MA' });
      const withoutSphere = await insertTestNotice(tx, { ...base, governmentSphere: null });
      const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);
      const search = async (overrides: Partial<NoticeSearchFilters>, criteria: Partial<NoticeCriteria> = {}) =>
        sorted(await idsOf(tx, requester, filtersFor(token, overrides, criteria)));

      // Só abertos (o padrão): é a situação 1, e o filtro de esfera age sobre os abertos.
      assert.deepEqual(await search({}), sorted([federal, municipal, withoutSphere]));
      assert.deepEqual(await search({ spheres: ['M'] }), [municipal], 'gravada em minúscula e com espaços');
      assert.deepEqual(await search({ spheres: ['F', 'M'] }), sorted([federal, municipal]));
      assert.deepEqual(await search({ spheres: ['E'] }), [], 'o estadual é revogado: não é aberto');

      // Sem "só abertos": todas as situações entram, e a situação filtra.
      assert.deepEqual(await search({ openOnly: false }), sorted([federal, municipal, revoked, suspended, withoutSphere]));
      assert.deepEqual(await search({ openOnly: false, situations: [2] }), [revoked]);
      assert.deepEqual(await search({ openOnly: false, situations: [2, 4] }), sorted([revoked, suspended]));
      assert.deepEqual(await search({ openOnly: false, situations: [1] }), sorted([federal, municipal, withoutSphere]));
      assert.deepEqual(await search({ openOnly: false, spheres: ['E'] }), [revoked]);
      assert.deepEqual(await search({ openOnly: false, spheres: ['M'], situations: [4] }), [suspended], 'esfera e situação juntas');
      assert.deepEqual(await search({ openOnly: false, spheres: ['F'], situations: [4] }), [], 'esfera e situação que não se encontram');
      assert.deepEqual(await search({ openOnly: false, spheres: ['M'] }, { states: ['MA'] }), [suspended], 'com a UF');
      assert.deepEqual(
        await search({ openOnly: false, spheres: ['F', 'E', 'M', 'D'] }),
        sorted([federal, municipal, revoked, suspended]),
        'todas as esferas não trazem o edital sem esfera',
      );
      assert.equal((await searchNotices(tx, requester, filtersFor(token, { openOnly: false, situations: [2, 4] }))).total, 2, 'o total acompanha');
    });
  });

  test('acompanhamento: status da conta no item, filtro por status, sem acompanhamento e ocultar descartados', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-acomp');
      const other = await createTestAccount(tx, 'busca-acomp-outra');
      const token = uniqueToken();
      const analyzing = await insertTestNotice(tx, { procurementObject: `Edital ${token}` });
      const discarded = await insertTestNotice(tx, { procurementObject: `Edital ${token}` });
      const untracked = await insertTestNotice(tx, { procurementObject: `Edital ${token}` });
      await trackNotice(tx, { accountId: account.accountId, noticeId: analyzing, status: 'ANALISAR', userId: account.ownerId });
      await trackNotice(tx, { accountId: account.accountId, noticeId: discarded, status: 'DESCARTADO', userId: account.ownerId });
      await trackNotice(tx, { accountId: other.accountId, noticeId: untracked, status: 'PARTICIPAR', userId: other.ownerId });

      const all = await searchNotices(tx, requesterOf(account), filtersFor(token));
      assert.deepEqual(all.items.map((item) => item.id).sort(), [analyzing, untracked].sort(), 'descartado oculto por padrão');
      assert.equal(all.items.find((item) => item.id === analyzing)?.tracking?.status, 'ANALISAR');
      assert.equal(all.items.find((item) => item.id === untracked)?.tracking, null, 'acompanhamento de outra conta não aparece');

      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { trackingStatuses: ['SEM'] })), [untracked]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { trackingStatuses: ['DESCARTADO'] })), [discarded]);
      assert.deepEqual(
        (await idsOf(tx, requesterOf(account), filtersFor(token, { hideDiscarded: false }))).length,
        3,
      );
    });
  });

  test('ordenações e paginação', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-ordem');
      const token = uniqueToken();
      const soon = await insertTestNotice(tx, {
        procurementObject: `Edital ${token}`,
        proposalClosesAt: inDays(2),
        publishedAt: '2026-09-01T10:00:00',
        estimatedTotalValue: '300.00',
      });
      const later = await insertTestNotice(tx, {
        procurementObject: `Edital ${token} ${token}`,
        proposalClosesAt: inDays(20),
        publishedAt: '2026-10-01T10:00:00',
        estimatedTotalValue: '100.00',
      });
      const noDeadline = await insertTestNotice(tx, {
        procurementObject: `Edital ${token}`,
        proposalClosesAt: null,
        publishedAt: '2026-08-01T10:00:00',
        estimatedTotalValue: null,
      });

      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { sort: 'closingAsc' })), [soon, later, noDeadline]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { sort: 'publishedDesc' })), [later, soon, noDeadline]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { sort: 'valueDesc' })), [soon, later, noDeadline]);
      assert.deepEqual(await idsOf(tx, requesterOf(account), filtersFor(token, { sort: 'valueAsc' })), [later, soon, noDeadline]);
      assert.equal((await idsOf(tx, requesterOf(account), filtersFor(token, { sort: 'relevance' })))[0], later, 'termo repetido pesa mais');

      const page2 = await searchNotices(tx, requesterOf(account), filtersFor(token, { perPage: 2, page: 2 }));
      assert.deepEqual(page2.items.map((item) => item.id), [noDeadline]);
      assert.equal(page2.total, 3);
      assert.equal(page2.totalPages, 2);
      assert.equal(page2.page, 2);
    });
  });

  test('item da lista: datas em ISO de Brasília e valor numérico', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-item');
      const token = uniqueToken();
      await insertTestNotice(tx, {
        procurementObject: `Edital ${token}`,
        proposalClosesAt: '2099-10-20T09:30:00',
        estimatedTotalValue: '200895.14',
      });
      const [item] = (await searchNotices(tx, requesterOf(account), filtersFor(token))).items;
      assert.equal(item?.proposalClosesAt, '2099-10-20T09:30:00-03:00');
      assert.equal(item?.estimatedTotalValue, 200895.14);
      assert.equal(item?.highlightedExcerpt, `Edital <<${token}>>`);

      const withoutTerms = await searchNotices(tx, requesterOf(account), {
        ...filtersFor(token),
        criteria: { ...EMPTY_CRITERIA, states: ['ZZ'] },
      });
      assert.equal(withoutTerms.total, 0, 'UF inexistente não traz nada');
    });
  });

  // Paridade (escopo, seção 7.3): a busca da tela, com os mesmos critérios de
  // uma busca salva, traz os mesmos editais que licitacoes.fn_edital_bate.
  test('número: todos os grupos num mesmo campo (número + ano, processo + ano ou controle PNCP); ano da compra', async () => {
    await withRollback(async (tx) => {
      const account = await createTestAccount(tx, 'busca-numero');
      const token = uniqueToken();
      // CNPJ fictício no controle PNCP (único); o termo da busca isola os editais do teste.
      const fakeCnpj = () => `9${String(Math.floor(Math.random() * 1e13)).padStart(13, '0')}`;
      const controlA = `${fakeCnpj()}-1-004267/2026`;
      const noticeA = await insertTestNotice(tx, {
        procurementObject: `Aquisição A ${token}`,
        purchaseNumber: 'PE 352/26',
        purchaseYear: 2026,
        processNumber: 'SEI-080001/003961/2026',
        pncpControlNumber: controlA,
      });
      const noticeB = await insertTestNotice(tx, {
        procurementObject: `Aquisição B ${token}`,
        purchaseNumber: '61',
        purchaseYear: 2025,
        processNumber: '154.00015971/2026-66',
        pncpControlNumber: `${fakeCnpj()}-1-000061/2025`,
      });
      const noticeC = await insertTestNotice(tx, {
        procurementObject: `Aquisição C ${token}`,
        purchaseNumber: '352',
        purchaseYear: 2025,
        processNumber: '99',
        pncpControlNumber: `${fakeCnpj()}-1-000352/2025`,
      });
      const byNumber = async (text: string, purchaseYear: number | null = null) =>
        (await idsOf(tx, requesterOf(account), filtersFor(token, { numberGroups: numberGroupsOf(text), purchaseYear }))).sort();

      assert.deepEqual(await byNumber('352/2026'), [noticeA], 'número da compra com o ano da compra');
      assert.deepEqual(await byNumber('PE 352/26'), [noticeA], 'como o órgão escreveu');
      assert.deepEqual(await byNumber('00015971/2026'), [noticeB], 'parte do processo, sem os zeros à esquerda');
      assert.deepEqual(await byNumber(controlA), [noticeA], 'controle PNCP completo');
      assert.deepEqual(await byNumber('352/2025'), [noticeC], 'outro ano, outro edital');
      assert.deepEqual(await byNumber('352/3961'), [], 'grupos em campos diferentes não contam');
      assert.deepEqual(await byNumber('352'), [noticeA, noticeC].sort());
      assert.deepEqual(await byNumber('352', 2026), [noticeA], 'número e ano juntos');
      assert.deepEqual((await idsOf(tx, requesterOf(account), filtersFor(token, { purchaseYear: 2025 }))).sort(), [noticeB, noticeC].sort());
    });
  });

  test('paridade: busca da tela × busca salva com os mesmos critérios', async () => {
    await withRollback(async (tx) => {
      const account: TestAccount = await createTestAccount(tx, 'busca-paridade');
      const token = uniqueToken();
      const notices = [
        { procurementObject: `Sistema de gestão de licitações ${token}`, state: 'MA', modalityId: 6, estimatedTotalValue: '80000.00' },
        { procurementObject: `Licitação de materiais ${token}`, state: 'PI', modalityId: 8, estimatedTotalValue: null },
        { procurementObject: `Software de gestão ${token}`, state: 'MA', modalityId: 6, estimatedTotalValue: '900000.00', isPriceRegistration: true },
        { procurementObject: `Impressoras e licitações ${token}`, state: 'MA', modalityId: 4, estimatedTotalValue: '1000.00' },
        { procurementObject: `Encerrado ${token} licitação`, state: 'MA', modalityId: 6, proposalClosesAt: inDays(-2) },
        { procurementObject: `Suspenso ${token} licitação`, state: 'MA', modalityId: 6, situationId: 4 },
      ];
      for (const notice of notices) {
        await insertTestNotice(tx, notice);
      }

      const criteriaSets: Array<Partial<NoticeCriteria>> = [
        { terms: [token] },
        { terms: [token, 'licitação'], termsMode: 'E' },
        { terms: [`gestão ${token}`, `licitações ${token}`], termsMode: 'OU' },
        { terms: [token], excludedTerms: ['impressora'] },
        { terms: [token], states: ['MA'], modalities: [6] },
        { terms: [token], minValue: '50000', maxValue: '100000' },
        { terms: [token], minValue: '50000', includeWithoutValue: true },
        { terms: [token], priceRegistration: true },
      ];

      for (const partial of criteriaSets) {
        const criteria: NoticeCriteria = { ...EMPTY_CRITERIA, ...partial };
        const screen = await idsOf(tx, requesterOf(account), criteriaOnlyFilters(criteria, 100));
        const searchId = await insertSavedSearch(tx, {
          ...requesterOf(account),
          terms: criteria.terms,
          termsMode: criteria.termsMode,
          excludedTerms: criteria.excludedTerms,
          states: criteria.states,
          modalities: criteria.modalities,
          minValue: criteria.minValue,
          maxValue: criteria.maxValue,
          includeWithoutValue: criteria.includeWithoutValue,
          onlyPriceRegistration: criteria.priceRegistration,
        });
        const saved = await tx.execute<{ id: string }>(sql`
          SELECT e.id FROM licitacoes.edital e, licitacoes.busca_salva b
           WHERE b.id = ${searchId} AND e.objeto ILIKE ${`%${token}%`} AND licitacoes.fn_edital_bate(e, b)`);
        assert.deepEqual(
          screen.sort((a, b) => a - b),
          saved.rows.map((row) => Number(row.id)).sort((a, b) => a - b),
          `critérios: ${JSON.stringify(partial)}`,
        );
      }
    });
  });
});
