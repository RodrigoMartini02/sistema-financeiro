import { Router } from 'express';
import { validate } from '../middleware/validation';
import { RequestInputError } from '../utils/requestInput';
import { tenderTiming } from '../utils/serverTiming';
import { listReadOf } from '../utils/listRead';
import { tenderAccessOf } from '../middleware/tenderAccess';
import { addContractFavorite, getContractDetail, parseContractKey, removeContractFavorite } from '../services/contractDetail';
import { getContractDocuments, getContractOriginDocuments, getCurrentContractAmendments, readArchivedMunicipalContract, sendArchivedMunicipalFile } from '../services/contractDocuments';
import { municipalFilesFor, municipalTermId, type MunicipalFileScope } from '../contractStore/municipalRecords';
import { unifiedTenderSearch } from '../services/unifiedTenderSearch';
import { contractDocumentMatches } from '../services/contractDiarySearch';
import { readContractCurrentDates } from '../contractStore/queries';
import type { ContractListItem } from '../services/contractSearch';
import { officialDocumentDownloadId, officialDocumentOrThrow, parseOfficialDocumentId, sendOfficialDocument } from '../services/officialDocuments';
import { contractSavedSearchCriteria, findOwnContractSavedSearch, listDefaultContractTerms } from '../services/contractSavedSearches';
import { protectNoticeTerms } from '../services/noticeInterests';
import { searchContracts } from '../services/contractSearch';
import { contractOfficialRequirements, searchPncpLiveContracts } from '../services/pncpLiveSearch';
import type { TendersApiDeps } from './deps';
import { tenderRoute } from './handler';
import { readCatalogSphere, readContractSearchRequest } from './requestReaders';
import { contractSearchValidators, idParam, searchKeywordsValidators } from './validators';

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
  const list = tenderRoute('Tender contract search failed:', 'Não foi possível buscar os contratos agora.', async (req, res) => {
    const requester = requesterOf(req);
    const timing = tenderTiming(req);
    const { filters, savedSearchId } = readContractSearchRequest(req.query, req.method === 'POST' ? req.body.terms : []);
    const coverage = readCatalogSphere(req.query) ?? (filters.favoritesOnly ? 'national' : deps.coverage);
    let criteria =
      savedSearchId === null
        ? filters.criteria
        : contractSavedSearchCriteria(await timing.measure('saved_search', () => findOwnContractSavedSearch(deps.db, requester, savedSearchId)));
    const useSavedTerms = savedSearchId === null && req.query['savedTerms'] === 'true';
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
      throw new RequestInputError('Ordenar por relevância exige termos de busca.');
    }
    if (filters.supplierSearch && criteria.supplierCnpjs.length !== 1) {
      throw new RequestInputError('Informe um único CNPJ de fornecedor para buscar nos seus contratos.');
    }
    const source = req.query['source'];
    const canUseLive = savedSearchId === null && !useSavedTerms &&
      !filters.favoritesOnly && !filters.supplierSearch && req.query['expiryCountsOnly'] !== 'true';
    const officialRequirements = canUseLive && source === 'auto' ? contractOfficialRequirements(filters) : [];
    const live = canUseLive && (source === 'pncp' || (source === 'auto' && officialRequirements.length === 0));
    const search = live && source === 'auto'
      ? unifiedTenderSearch<ContractListItem>({
        page: filters.page, perPage: filters.perPage, sort: filters.sort,
        until: (item) => item.expiresOn, value: (item) => item.globalValue,
        reconcile: (stored, official) => ({
          ...official, isFavorite: stored.isFavorite, highlightedExcerpt: stored.highlightedExcerpt,
          ...(stored.isExtended ? { expiresOn: stored.expiresOn, originalTermEnd: stored.originalTermEnd, isExtended: true } : {}),
        }),
      }, () => timing.measure('pncp', () => searchPncpLiveContracts(deps.db, requester, {
        ...filters, criteria, excludeCommitments: req.query['excludeCommitments'] === 'true', page: 1, perPage: Number.MAX_SAFE_INTEGER,
      }, coverage, deps.now(), deps.pncpLiveFetch, true,
      (keys) => deps.contractStore.query((connection) => readContractCurrentDates(connection, keys)))).then(async (result) => {
        if (!criteria.excludedTerms.length) return result;
        const supplemental = await contractDocumentMatches(deps.userFiles, { ...filters, criteria });
        const excluded = new Set(supplemental?.excluded.flat() ?? []);
        return { ...result, items: result.items.filter((item) => !excluded.has(item.pncpControlNumber)) };
      }), (page, perPage) => searchContracts({ ...deps, coverage }, requester, {
        ...filters, criteria, page, perPage, excludeCommitments: req.query['excludeCommitments'] === 'true',
        expiryCountsOnly: false, allowInitialPage: false, expandPositiveTerms: true,
      }, timing.measure, 'page'))
      : live
        ? timing.measure('pncp', () => searchPncpLiveContracts(deps.db, requester,
        { ...filters, criteria, excludeCommitments: req.query['excludeCommitments'] === 'true' },
        coverage, deps.now(), deps.pncpLiveFetch, source === 'auto'))
      : searchContracts({ ...deps, coverage }, requester, {
      ...filters, criteria, excludeCommitments: req.query['excludeCommitments'] === 'true',
      expiryCountsOnly: req.query['expiryCountsOnly'] === 'true',
      allowInitialPage: savedSearchId === null && !useSavedTerms,
      expandPositiveTerms: savedSearchId === null && !useSavedTerms,
    }, timing.measure, listReadOf(req.query['read']));
    const result = await (req.method === 'POST' ? search.catch(protectNoticeTerms) : search);
    res.set('Server-Timing', timing.header('contracts')).json({
      success: true,
      data: {
        ...result,
        ...(officialRequirements.length && { officialRequirements }),
        parsedQuery: { terms: criteria.terms, excludedTerms: criteria.excludedTerms, termsMode: criteria.termsMode },
      },
    });
  });
  router.get('/', [...contractSearchValidators, validate], list);
  router.post('/search', [...contractSearchValidators, ...searchKeywordsValidators, validate], list);

  router.get(
    '/:chave',
    tenderRoute('Tender contract detail failed:', 'Não foi possível abrir o contrato agora.', async (req, res) => {
      const key = parseContractKey(req.params['chave']);
      res.json({ success: true, data: await getContractDetail(deps, requesterOf(req), key, req.query['source'] === 'pncp') });
    }),
  );

  router.get(
    '/:chave/amendments',
    tenderRoute('Tender contract amendments failed:', 'Não foi possível consultar os aditivos agora.', async (req, res) => {
      res.json({ success: true, data: await getCurrentContractAmendments(deps, parseContractKey(req.params['chave'])) });
    }),
  );

  function documentsFor(req: Parameters<typeof tenderAccessOf>[0]) {
    const key = parseContractKey(req.params['chave']);
    if (req.path.includes('/origin-notice/')) return getContractOriginDocuments(deps, key);
    const term = req.params['term'];
    return getContractDocuments(deps, key, term === undefined ? undefined : Number(term));
  }
  async function archivedFilesFor(req: Parameters<typeof tenderAccessOf>[0]) {
    const key = parseContractKey(req.params['chave']);
    const termId = req.params['municipalTerm'];
    const term = req.params['term'];
    const origin = req.path.includes('/origin-notice/');
    if (termId !== undefined && (typeof termId !== 'string' || !municipalTermId.test(termId))) {
      throw new RequestInputError('Termo indisponível.', 404);
    }
    const record = await readArchivedMunicipalContract(deps, key);
    if (!record && termId !== undefined) throw new RequestInputError('Termo indisponível.', 404);
    if (!record || (origin && record.originFiles.length === 0)) return { files: [], exclusive: false };
    const scope: MunicipalFileScope = termId !== undefined ? { termId } : term !== undefined
      ? { pncpSequence: Number(term) } : origin ? 'origin' : 'contract';
    return { files: municipalFilesFor(record, scope), exclusive: termId !== undefined || record.complete === true };
  }
  const files = tenderRoute('Tender contract files failed:', 'Não foi possível consultar os arquivos agora.', async (req, res) => {
    const archived = await archivedFilesFor(req);
    const stored = archived.files.map((file, index) => ({
      sequence: 1000000 + index, title: file.name, typeName: file.typeName ?? null, publishedAt: null, downloadId: file.digest,
    }));
    const documents = archived.exclusive ? [] : await documentsFor(req).catch((error: unknown) => {
      if (!stored.length) throw error;
      return [];
    });
    const urls = new Set(archived.files.map((file) => file.sourceUrl));
    res.json({
      success: true,
      data: [...documents.filter((file) => !urls.has(file.url)).flatMap(({ url, ...file }) => {
        const downloadId = officialDocumentDownloadId(url);
        return downloadId ? [{ ...file, downloadId }] : [];
      }), ...stored],
    });
  });
  const download = tenderRoute('Tender contract download failed:', 'Não foi possível baixar o arquivo agora.', async (req, res) => {
    const documentId = parseOfficialDocumentId(req.params['documentId']);
    const archived = await archivedFilesFor(req);
    const file = archived.files.find((entry) => entry.digest === documentId);
    if (file && deps.userFiles) {
      await sendArchivedMunicipalFile(res, deps.userFiles, file);
      return;
    }
    if (archived.exclusive) throw new RequestInputError('Arquivo oficial indisponível.', 404);
    const documents = await documentsFor(req);
    await sendOfficialDocument(res, officialDocumentOrThrow(documents, documentId));
  });
  router.get('/:chave/files', files);
  router.get('/:chave/files/:documentId/download', download);
  router.get('/:chave/origin-notice/files', files);
  router.get('/:chave/origin-notice/files/:documentId/download', download);
  router.get('/:chave/amendments/:term/files', [idParam('term'), validate], files);
  router.get('/:chave/amendments/:term/files/:documentId/download', [idParam('term'), validate], download);
  router.get('/:chave/municipal-terms/:municipalTerm/files', files);
  router.get('/:chave/municipal-terms/:municipalTerm/files/:documentId/download', download);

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
