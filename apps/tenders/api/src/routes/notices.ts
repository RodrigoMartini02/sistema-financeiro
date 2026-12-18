import { Router } from 'express';
import { body, query } from 'express-validator';
import { brasiliaDate } from '../collector/dates';
import { validate } from '../middleware/validation';
import { RequestInputError } from '../utils/requestInput';
import { tenderTiming } from '../utils/serverTiming';
import { listReadOf } from '../utils/listRead';
import { TRACKING_STATUSES } from '../domains';
import { tenderAccessOf } from '../middleware/tenderAccess';
import {
  addFavorite,
  getNoticeDetail,
  listTrackingHistory,
  MAX_TRACKING_NOTE_LENGTH,
  removeFavorite,
  removeTracking,
  saveTracking,
} from '../services/noticeDetail';
import { changeNoticeInterests, protectNoticeTerms, readNoticeInterests } from '../services/noticeInterests';
import { readTrackingBoard, searchNotices } from '../services/noticeSearch';
import { getNoticeFiles, getNoticeItems } from '../services/pncpDetails';
import { assertNoticeExists } from '../services/noticeDetail';
import { readDiaryNoticeFiles } from '../contractStore/diaryArchives';
import { sendArchivedMunicipalFile } from '../services/contractDocuments';
import { unifiedTenderSearch } from '../services/unifiedTenderSearch';
import type { NoticeListItem } from '../services/noticeSearch';
import { officialDocumentDownloadId, officialDocumentOrThrow, parseOfficialDocumentId, sendOfficialDocument } from '../services/officialDocuments';
import { findOwnSavedSearch, savedSearchCriteria } from '../services/savedSearches';
import { noticeOfficialRequirements, resolvePncpNotice, searchPncpLiveNotices } from '../services/pncpLiveSearch';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readCatalogSphere, readNoticeSearchRequest } from './requestReaders';
import { idParam, noticeInterestsValidators, noticeSearchValidators, replaceNoticeInterestsValidators, searchKeywordsValidators } from './validators';

// Editais (escopo, seção 8.1): busca, detalhe, itens e arquivos do PNCP,
// acompanhamento da conta e histórico. A exportação saiu do módulo (plano da Fase 2).

export function noticeRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  const requesterOf = (req: Parameters<typeof tenderAccessOf>[0]) => {
    const { account, userId } = tenderAccessOf(req);
    return { accountId: account.id, userId };
  };

  // GET /api/tenders/notices?q=&termsMode=&state=&municipalityCode=&agencyCnpj=&modality=&minValue=&maxValue=
  //   &includeWithoutValue=&publishedFrom=&publishedTo=&closingFrom=&closingTo=&openOnly=&trackingStatus=
  //   &hideDiscarded=&favoritesOnly=&number=&purchaseYear=&savedSearchId=&sort=&page=&perPage=
  const list = tenderRoute('Tender notice search failed:', 'Não foi possível buscar os editais agora.', async (req, res) => {
    const requester = requesterOf(req);
    const timing = tenderTiming(req);
    const { filters, savedSearchId } = readNoticeSearchRequest(req.query, req.method === 'POST' ? req.body.terms : []);
    const scope = readCatalogSphere(req.query) ?? (filters.favoritesOnly ? 'national' : deps.coverage);
    const newInMySearches = req.query['newInMySearches'] === 'true';
    let criteria = filters.criteria;
    if (savedSearchId !== null) {
      const saved = await timing.measure('saved_search', () => findOwnSavedSearch(deps.db, requester, savedSearchId));
      criteria = savedSearchCriteria(saved);
    }
    if (filters.sort === 'relevance' && criteria.terms.length === 0) {
      throw new RequestInputError('Ordenar por relevância exige termos de busca.');
    }
    const source = req.query['source'];
    const canUseLive = savedSearchId === null && !newInMySearches &&
      !filters.favoritesOnly && filters.trackingStatuses.length === 0;
    const officialRequirements = canUseLive && source === 'auto' ? noticeOfficialRequirements(filters) : [];
    const live = canUseLive && (source === 'pncp' || (source === 'auto' && officialRequirements.length === 0));
    const search = live && source === 'auto'
      ? unifiedTenderSearch<Omit<NoticeListItem, 'id'> & { id: number | null }>({
        page: filters.page, perPage: filters.perPage, sort: filters.sort,
        until: (item) => item.proposalClosesAt, value: (item) => item.estimatedTotalValue,
      }, () => timing.measure('pncp', () => searchPncpLiveNotices(deps.db, requester, {
        ...filters, criteria, page: 1, perPage: Number.MAX_SAFE_INTEGER,
      }, scope, deps.now(), deps.pncpLiveFetch)),
      (page, perPage) => searchNotices(deps.db, requester, {
        ...filters, criteria, page, perPage, newInMySearches: false, expandPositiveTerms: true,
      }, scope, timing.measure, 'page'))
      : live
        ? timing.measure('pncp', () => searchPncpLiveNotices(deps.db, requester, { ...filters, criteria }, scope, deps.now(), deps.pncpLiveFetch))
      : searchNotices(deps.db, requester, {
      ...filters, criteria, newInMySearches, expandPositiveTerms: savedSearchId === null && !newInMySearches,
    },
      scope, timing.measure, listReadOf(req.query['read']));
    const result = await (req.method === 'POST' ? search.catch(protectNoticeTerms) : search);
    res.set('Server-Timing', timing.header('notices')).json({
      success: true,
      data: {
        ...result,
        ...(officialRequirements.length && { officialRequirements }),
        parsedQuery: { terms: criteria.terms, excludedTerms: criteria.excludedTerms, termsMode: criteria.termsMode },
      },
    });
  });
  router.get('/', [...noticeSearchValidators, validate], list);
  router.post('/search', [...noticeSearchValidators, ...searchKeywordsValidators, validate], list);

  router.post('/pncp/resolve',
    [body('control').isString().matches(/^\d{14}-1-\d{6}\/\d{4}$/), validate],
    tenderRoute('PNCP notice resolution failed:', 'Não foi possível abrir o edital do PNCP agora.', async (req, res) => {
      const scope = readCatalogSphere(req.query) ?? deps.coverage;
      const id = await resolvePncpNotice(deps.db, req.body.control, scope, deps.pncpLiveFetch);
      res.json({ success: true, data: { id } });
    }),
  );

  router.get(
    '/tracking-board',
    [query('due').optional().custom((value: unknown) => value === '7'), validate],
    tenderRoute('Tender tracking board failed:', 'Não foi possível carregar o acompanhamento agora.', async (req, res) => {
      const timing = tenderTiming(req);
      const scope = readCatalogSphere(req.query) ?? deps.coverage;
      const deadlineStart = req.query['due'] === '7' ? brasiliaDate(deps.now()) : null;
      const data = await timing.measure('board', () => readTrackingBoard(deps.db, requesterOf(req), scope, deadlineStart));
      res.set('Server-Timing', timing.header('tracking-board')).json({ success: true, data });
    }),
  );

  router.get('/interests',
    tenderRoute('Tender notice interests failed:', 'Não foi possível carregar as palavras-chave.', async (req, res) => {
      const data = await readNoticeInterests(deps.db, requesterOf(req));
      res.json({ success: true, data });
    }),
  );

  router.patch('/interests', [...noticeInterestsValidators, validate],
    tenderRoute('Tender notice interests update failed:', 'Não foi possível salvar as palavras-chave.', async (req, res) => {
      const operation = req.body.operation === 'remove' ? 'remove' : 'add';
      const data = await changeNoticeInterests(deps.db, requesterOf(req), operation, req.body.terms);
      res.json({ success: true, data });
    }),
  );

  router.put('/interests', [...replaceNoticeInterestsValidators, validate],
    tenderRoute('Tender interests replace failed:', 'Não foi possível salvar as palavras-chave.', async (req, res) => {
      const data = await changeNoticeInterests(deps.db, requesterOf(req), 'replace', req.body.terms);
      res.json({ success: true, data });
    }),
  );

  router.get(
    '/:id',
    [idParam(), validate],
    tenderRoute('Tender notice detail failed:', 'Não foi possível abrir o edital agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const detail = await getNoticeDetail(deps.db, { accountId: access.account.id, userId: access.userId }, Number(req.params['id']));
      res.json({ success: true, data: detail });
    }),
  );

  router.get(
    '/:id/items',
    [idParam(), validate],
    tenderRoute('Tender notice items failed:', 'Não foi possível carregar os itens agora.', async (req, res) => {
      res.json({ success: true, data: await getNoticeItems(deps.db, deps.pncpDetails, Number(req.params['id'])) });
    }),
  );

  async function diaryFiles(noticeId: number) {
    if (!deps.userFiles) return [];
    const files = await readDiaryNoticeFiles(deps.userFiles, noticeId);
    if (files.length) await assertNoticeExists(deps.db, noticeId);
    return files;
  }
  router.get(
    '/:id/files',
    [idParam(), validate],
    tenderRoute('Tender notice files failed:', 'Não foi possível carregar os arquivos agora.', async (req, res) => {
      const noticeId = Number(req.params['id']);
      const [standard, archived] = await Promise.allSettled([
        getNoticeFiles(deps.db, deps.pncpDetails, noticeId), diaryFiles(noticeId),
      ]);
      const stored = archived.status === 'fulfilled' ? archived.value : [];
      if (archived.status === 'rejected') console.warn('Arquivos arquivados do edital indisponíveis.', { noticeId });
      if (standard.status === 'rejected' && !stored.length) throw standard.reason;
      if (archived.status === 'rejected' && standard.status === 'fulfilled' && !standard.value.records.length) throw archived.reason;
      const files = standard.status === 'fulfilled' ? standard.value : {
        records: [], foundOnPncp: false, pncpLink: null, fetchedAt: null, stale: false, hasMore: false,
      };
      const storedUrls = new Set(stored.map((file) => file.sourceUrl));
      res.json({
        success: true,
        data: { ...files, foundInSource: stored.length > 0 || ('foundInSource' in files && files.foundInSource), records: [
          ...files.records.filter((file) => !storedUrls.has(file.url)).map((file) => ({ ...file, downloadId: officialDocumentDownloadId(file.url) })),
          ...stored.map((file, index) => ({ sequence: 1000000 + index, title: file.name, typeName: file.typeName ?? null,
            url: file.sourceUrl ?? null, publishedAt: null, downloadId: file.digest })),
        ] },
      });
    }),
  );

  router.get(
    '/:id/files/:documentId/download',
    [idParam(), validate],
    tenderRoute('Tender notice download failed:', 'Não foi possível baixar o arquivo agora.', async (req, res) => {
      const documentId = parseOfficialDocumentId(req.params['documentId']);
      const archived = (await diaryFiles(Number(req.params['id'])).catch(() => {
        console.warn('Arquivos arquivados do edital indisponíveis durante o download.');
        return [];
      })).find((file) => file.digest === documentId);
      if (archived && deps.userFiles) {
        await sendArchivedMunicipalFile(res, deps.userFiles, archived);
        return;
      }
      const files = await getNoticeFiles(deps.db, deps.pncpDetails, Number(req.params['id']));
      await sendOfficialDocument(res, officialDocumentOrThrow(files.records, documentId));
    }),
  );

  // PUT /api/tenders/notices/:id/tracking { status, note }
  router.put(
    '/:id/tracking',
    [
      idParam(),
      body('status').isIn([...TRACKING_STATUSES]).withMessage('Selecione uma etapa válida em Meus editais.'),
      body('note')
        .optional({ values: 'null' })
        .isString()
        .isLength({ max: MAX_TRACKING_NOTE_LENGTH })
        .withMessage(`Observação com até ${MAX_TRACKING_NOTE_LENGTH} caracteres`),
      validate,
    ],
    tenderRoute('Tender tracking save failed:', 'Não foi possível salvar o acompanhamento agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const tracking = await saveTracking(
        deps.db,
        { accountId: access.account.id, userId: access.userId },
        Number(req.params['id']),
        { status: req.body.status, note: typeof req.body.note === 'string' ? req.body.note : null },
      );
      res.json({ success: true, data: tracking });
    }),
  );

  router.patch(
    '/:id/tracking',
    [idParam(), body('status').isIn([...TRACKING_STATUSES]).withMessage('Selecione uma etapa válida em Meus editais.'), validate],
    tenderRoute('Tender tracking move failed:', 'Não foi possível mover o edital agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const tracking = await saveTracking(deps.db, { accountId: access.account.id, userId: access.userId },
        Number(req.params['id']), { status: req.body.status });
      res.json({ success: true, data: tracking });
    }),
  );

  router.patch(
    '/:id/tracking/note',
    [idParam(), body('note').isString().isLength({ max: MAX_TRACKING_NOTE_LENGTH })
      .withMessage(`Observação com até ${MAX_TRACKING_NOTE_LENGTH} caracteres`), validate],
    tenderRoute('Tender tracking note save failed:', 'Não foi possível salvar a observação agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const data = await saveTracking(deps.db, { accountId: access.account.id, userId: access.userId },
        Number(req.params['id']), { note: req.body.note });
      res.json({ success: true, data });
    }),
  );

  router.delete(
    '/:id/tracking',
    [idParam(), validate],
    tenderRoute('Tender tracking removal failed:', 'Não foi possível remover o acompanhamento agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      await removeTracking(deps.db, { accountId: access.account.id, userId: access.userId }, Number(req.params['id']));
      res.json({ success: true, data: { noticeId: Number(req.params['id']) } });
    }),
  );

  // PUT /api/tenders/notices/:id/favorite: favorito de quem pede (cada pessoa tem os seus).
  router.put(
    '/:id/favorite',
    [idParam(), validate],
    tenderRoute('Tender favorite save failed:', 'Não foi possível favoritar o edital agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const favorite = await addFavorite(deps.db, { accountId: access.account.id, userId: access.userId }, Number(req.params['id']));
      res.json({ success: true, data: favorite });
    }),
  );

  router.delete(
    '/:id/favorite',
    [idParam(), validate],
    tenderRoute('Tender favorite removal failed:', 'Não foi possível tirar o edital dos favoritos agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      const favorite = await removeFavorite(deps.db, { accountId: access.account.id, userId: access.userId }, Number(req.params['id']));
      res.json({ success: true, data: favorite });
    }),
  );

  router.get(
    '/:id/history',
    [idParam(), validate],
    tenderRoute('Tender tracking history failed:', 'Não foi possível carregar o histórico agora.', async (req, res) => {
      const access = tenderAccessOf(req);
      res.json({ success: true, data: await listTrackingHistory(deps.db, access.account.id, Number(req.params['id'])) });
    }),
  );

  return router;
}
