import { Router } from 'express';
import { validate } from '../middleware/validation';
import { RequestInputError } from '../utils/requestInput';
import { tenderTiming } from '../utils/serverTiming';
import { listReadOf } from '../utils/listRead';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { addContractFavorite, getContractDetail, parseContractKey, removeContractFavorite } from '../services/contractDetail';
import { getContractDocuments, getCurrentContractAmendments } from '../services/contractDocuments';
import { officialDocumentDownloadId, officialDocumentOrThrow, parseOfficialDocumentId, sendOfficialDocument } from '../services/officialDocuments';
import { contractSavedSearchCriteria, findOwnContractSavedSearch, listDefaultContractTerms } from '../services/contractSavedSearches';
import { protectNoticeTerms, readNoticeInterests } from '../services/noticeInterests';
import { searchContracts } from '../services/contractSearch';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readBoolean, readCatalogSphere, readContractSearchRequest } from './requestReaders';
import { contractSearchValidators, idParam } from './validators';

// Contratos a vencer (planos .plans/licitacoes-contratos-a-vencer.md, Parte B,
// e .plans/licitacoes-contratos-no-r2.md, Parte R2): busca, detalhe e favoritos
// de cada pessoa. O contrato é identificado pelo número de controle do PNCP
// ("chave"), com a barra codificada na URL (%2F); fora do formato, 404. Os
// contratos vêm do armazém do R2; sem cópia pronta, 503 (tenderRoute).

export function contractRoutes(deps: TendersApiDeps): Router {
  const router = Router();
  const requesterOf = (req: Parameters<typeof tenderAccessOf>[0]) => {
    const access = tenderAccessOf(req);
    return { accountId: access.account.id, userId: access.userId };
  };

  // GET /api/tenders/contracts?q=&termsMode=&state=&municipalityCode=&agencyCnpj=&category=&supplierCnpj=&minValue=
  //   &maxValue=&includeWithoutValue=&publishedFrom=&publishedTo=&expiryFrom=&expiryTo=&favoritesOnly=&number=
  //   &contractYear=&contractType=&includeClosed=&savedSearchId=&sort=&page=&perPage=
  // Sem `sort`: o vencimento mais próximo; com `includeClosed`, a publicação mais recente.
  router.get(
    '/',
    [...contractSearchValidators, validate],
    tenderRoute('Tender contract search failed:', 'Não foi possível buscar os contratos agora.', async (req, res) => {
      const requester = requesterOf(req);
      const timing = tenderTiming(req);
      const { filters, savedSearchId } = readContractSearchRequest(req.query);
      const coverage = readCatalogSphere(req.query) ?? (filters.favoritesOnly ? 'national' : deps.coverage);
      let criteria =
        savedSearchId === null
          ? filters.criteria
          : contractSavedSearchCriteria(await timing.measure('saved_search', () => findOwnContractSavedSearch(deps.db, requester, savedSearchId)));
      const useSavedTerms = savedSearchId === null && req.query['savedTerms'] === 'true';
      const useInterests = readBoolean(req.query['myInterests'], false) && savedSearchId === null && !req.query['q'] && !useSavedTerms;
      const interests = useInterests ? await timing.measure('interests', () => readNoticeInterests(deps.db, requester)) : undefined;
      if (interests?.terms.length) {
        criteria = { ...criteria, terms: interests.terms, termsMode: 'OU' };
      }
      if (useSavedTerms) {
        const terms = await timing.measure('saved_search', () => listDefaultContractTerms(deps.db, requester));
        if (!terms.length) {
          res.set('Server-Timing', timing.header('contracts')).json({ success: true, data: { items: [], total: 0, totalPages: 0, page: filters.page, perPage: filters.perPage,
            parsedQuery: { terms: [], termsMode: 'OU', excludedTerms: [] } } });
          return;
        }
        criteria = { ...criteria, terms, termsMode: 'OU' };
      }
      if (filters.sort === 'relevance' && criteria.terms.length === 0) {
        if (!interests) throw new RequestInputError('Ordenar por relevância exige termos de busca.');
        filters.sort = filters.includeClosed ? 'publishedDesc' : 'expiryAsc';
      }
      const search = searchContracts({ ...deps, coverage }, requester, {
        ...filters, criteria, excludeCommitments: req.query['excludeCommitments'] === 'true',
        expiryCountsOnly: req.query['expiryCountsOnly'] === 'true',
        allowInitialPage: savedSearchId === null && !useSavedTerms,
        expandPositiveTerms: savedSearchId === null && !useSavedTerms,
      }, timing.measure, listReadOf(req.query['read']));
      const result = await (interests ? search.catch(protectNoticeTerms) : search);
      res.set('Server-Timing', timing.header('contracts')).json({
        success: true,
        data: {
          ...result,
          ...(interests && { interests }),
          parsedQuery: { terms: criteria.terms, excludedTerms: criteria.excludedTerms, termsMode: criteria.termsMode },
        },
      });
    }),
  );

  router.get(
    '/:chave',
    tenderRoute('Tender contract detail failed:', 'Não foi possível abrir o contrato agora.', async (req, res) => {
      res.json({ success: true, data: await getContractDetail(deps, requesterOf(req), parseContractKey(req.params['chave'])) });
    }),
  );

  router.get(
    '/:chave/amendments',
    tenderRoute('Tender contract amendments failed:', 'Não foi possível consultar os aditivos agora.', async (req, res) => {
      res.json({ success: true, data: await getCurrentContractAmendments(deps, parseContractKey(req.params['chave'])) });
    }),
  );

  const files = tenderRoute('Tender contract files failed:', 'Não foi possível consultar os arquivos agora.', async (req, res) => {
    const term = req.params['term'];
    const documents = await getContractDocuments(deps, parseContractKey(req.params['chave']), term === undefined ? undefined : Number(term));
    res.json({
      success: true,
      data: documents.flatMap(({ url, ...file }) => {
        const downloadId = officialDocumentDownloadId(url);
        return downloadId ? [{ ...file, downloadId }] : [];
      }),
    });
  });
  const download = tenderRoute('Tender contract download failed:', 'Não foi possível baixar o arquivo agora.', async (req, res) => {
    const documentId = parseOfficialDocumentId(req.params['documentId']);
    const term = req.params['term'];
    const documents = await getContractDocuments(deps, parseContractKey(req.params['chave']), term === undefined ? undefined : Number(term));
    await sendOfficialDocument(res, officialDocumentOrThrow(documents, documentId));
  });
  router.get('/:chave/files', files);
  router.get('/:chave/files/:documentId/download', download);
  router.get('/:chave/amendments/:term/files', [idParam('term'), validate], files);
  router.get('/:chave/amendments/:term/files/:documentId/download', [idParam('term'), validate], download);

  // PUT /api/tenders/contracts/:chave/favorite: favorito de quem pede (cada pessoa tem os seus).
  router.put(
    '/:chave/favorite',
    tenderRoute('Tender contract favorite save failed:', 'Não foi possível favoritar o contrato agora.', async (req, res) => {
      res.json({ success: true, data: await addContractFavorite(deps, requesterOf(req), parseContractKey(req.params['chave'])) });
    }),
  );

  router.delete(
    '/:chave/favorite',
    tenderRoute('Tender contract favorite removal failed:', 'Não foi possível tirar o contrato dos favoritos agora.', async (req, res) => {
      res.json({ success: true, data: await removeContractFavorite(deps.db, requesterOf(req), parseContractKey(req.params['chave'])) });
    }),
  );

  return router;
}
