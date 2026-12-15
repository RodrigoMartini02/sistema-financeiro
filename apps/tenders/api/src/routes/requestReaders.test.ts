import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestInputError } from '../utils/requestInput';
import {
  readCatalogSphere,
  readContractSavedSearchCriteria,
  readContractSavedSearchInput,
  readContractSearchRequest,
  readNoticeSearchRequest,
  readSavedSearchCriteria,
  readSavedSearchInput,
} from './requestReaders';

test('recorte interativo aceita uma esfera e mantém os pedidos legados sem recorte explícito', () => {
  assert.equal(readCatalogSphere({ catalogSphere: ' e ' }), 'E');
  assert.equal(readCatalogSphere({ catalogSphere: 'M' }), 'M');
  assert.equal(readCatalogSphere({ sphere: ['E', 'F'] }), undefined);
  for (const query of [{ catalogSphere: ['E', 'F'] }, { catalogSphere: 'D' }, { catalogSphere: '' }, { catalogSphere: 'F', sphere: 'E' }]) {
    assert.throws(() => readCatalogSphere(query), RequestInputError);
  }
});

test('busca sem parâmetros: só abertos, oculta descartados, prazo mais próximo, 20 por página, modo E', () => {
  const { filters, savedSearchId } = readNoticeSearchRequest({});
  assert.equal(savedSearchId, null);
  assert.equal(filters.openOnly, true);
  assert.equal(filters.hideDiscarded, true);
  assert.equal(filters.sort, 'closingAsc');
  assert.equal(filters.page, 1);
  assert.equal(filters.perPage, 20);
  assert.equal(filters.criteria.termsMode, 'E');
  assert.equal(filters.criteria.includeWithoutValue, false);
  assert.equal(filters.criteria.priceRegistration, null);
});

test('a barra encaminha o número e ano ao filtro e preserva o recorte de ano selecionado', () => {
  const notice = readNoticeSearchRequest({ openOnly: 'false', sort: 'relevance' }, ['90030/2024']).filters;
  assert.deepEqual(notice.criteria.terms, []);
  assert.deepEqual(notice.numberGroups, ['90030', '2024']);
  assert.deepEqual(notice.numberReference, { value: '90030/2024', year: 2024, field: 'numberOrProcess' });
  assert.equal(notice.purchaseYear, null);
  assert.equal(notice.sort, 'publishedDesc');

  const contract = readContractSearchRequest({ q: 'Processo administrativo 0181 / 2025', contractYear: '2026' }).filters;
  assert.deepEqual(contract.criteria.terms, []);
  assert.deepEqual(contract.numberGroups, ['181', '2025']);
  assert.equal(contract.numberReference?.year, 2025);
  assert.equal(contract.numberReference?.field, 'process');
  assert.equal(contract.contractYear, 2026);

  const lettered = readContractSearchRequest({}, ['Contrato AF018413/2025']).filters;
  assert.deepEqual(lettered.numberGroups, ['18413', '2025']);
  assert.deepEqual(lettered.numberReference, { value: 'af018413/2025', year: 2025, field: 'number', letteredNumber: 'af018413' });

  const byYear = readNoticeSearchRequest({ q: '90030', purchaseYear: '2024' }).filters;
  assert.deepEqual(byYear.numberGroups, ['90030']);
  assert.equal(byYear.numberReference?.year, 2024);
});

test('a referência numérica mantém outros termos em E, exclusões e a semântica do modo OU', () => {
  const and = readNoticeSearchRequest({ q: '90030/2024 "gestão tributária" -hospedagem' }).filters;
  assert.deepEqual(and.numberGroups, ['90030', '2024']);
  assert.deepEqual(and.criteria.terms, ['gestão tributária']);
  assert.deepEqual(and.criteria.excludedTerms, ['hospedagem']);

  const or = readContractSearchRequest({ termsMode: 'OU' }, ['181/2025', 'limpeza']).filters;
  assert.deepEqual(or.numberGroups, []);
  assert.deepEqual(or.criteria.terms, ['181/2025', 'limpeza']);

  const saved = readNoticeSearchRequest({ savedSearchId: '1' }, ['90030/2024']).filters;
  assert.deepEqual(saved.numberGroups, []);
  assert.deepEqual(saved.criteria.terms, ['90030/2024']);

  const explicit = readNoticeSearchRequest({ number: '90030/2024' }, ['90030/2024']).filters;
  assert.deepEqual(explicit.numberGroups, ['90030', '2024']);
  assert.deepEqual(explicit.criteria.terms, []);
});

test('número de edital isolado busca compra ou processo sem exigir ano', () => {
  const filters = readNoticeSearchRequest({ number: '0001' }, ['educação']).filters;
  assert.deepEqual(filters.numberReference, { value: '0001', field: 'numberOrProcess', year: null });
  assert.deepEqual(filters.numberGroups, ['1']);
  assert.deepEqual(filters.criteria.terms, ['educação']);
  assert.equal(filters.purchaseYear, null);
  const process = readNoticeSearchRequest({ number: 'Processo administrativo 181' }).filters;
  assert.equal(process.numberReference?.field, 'process');
  assert.equal(readContractSearchRequest({ number: '0001' }).filters.numberReference, undefined);
});

test('situação do prazo desativa o recorte legado e preserva a situação administrativa', () => {
  const filters = readNoticeSearchRequest({ openOnly: 'true', proposalStatus: 'closed', situation: '4' }).filters;
  assert.equal(filters.openOnly, false);
  assert.equal(filters.proposalStatus, 'closed');
  assert.deepEqual(filters.situations, [4]);
});

test('busca com todos os filtros', () => {
  const { filters, savedSearchId } = readNoticeSearchRequest({
    q: 'software -impressora',
    termsMode: 'OU',
    state: ['ma', 'PI', 'MA'],
    municipalityCode: '2111300',
    agencyCnpj: ['06.307.102/0001-30'],
    modality: ['6', '8'],
    minValue: '1000',
    maxValue: '5000.50',
    includeWithoutValue: 'true',
    publishedFrom: '2026-10-01',
    publishedTo: '2026-10-05',
    openOnly: 'false',
    trackingStatus: ['analisar', 'SEM'],
    hideDiscarded: '0',
    savedSearchId: '12',
    sort: 'valueDesc',
    page: '2',
    perPage: '50',
  });
  assert.equal(savedSearchId, 12);
  assert.deepEqual(filters.criteria, {
    terms: ['software'],
    termsMode: 'OU',
    excludedTerms: ['impressora'],
    states: ['MA', 'PI'],
    cityIbgeCodes: ['2111300'],
    agencyCnpjs: ['06307102000130'],
    modalities: [6, 8],
    minValue: '1000',
    maxValue: '5000.50',
    includeWithoutValue: true,
    priceRegistration: null,
  });
  assert.equal(filters.publishedFrom, '2026-10-01');
  assert.equal(filters.openOnly, false);
  assert.deepEqual(filters.trackingStatuses, ['ANALISAR', 'SEM']);
  assert.equal(filters.hideDiscarded, false);
  assert.equal(filters.sort, 'valueDesc');
  assert.equal(filters.page, 2);
  assert.equal(filters.perPage, 50);
});

test('esfera e situação: sem parâmetro, vazios; com parâmetro, esfera em maiúsculas e situação em números, sem repetir', () => {
  const none = readNoticeSearchRequest({}).filters;
  assert.deepEqual([none.spheres, none.situations], [[], []]);

  const { filters, savedSearchId } = readNoticeSearchRequest({ sphere: ['m', 'F', 'M'], situation: ['2', '4', '2'], savedSearchId: '3' });
  assert.deepEqual(filters.spheres, ['M', 'F']);
  assert.deepEqual(filters.situations, [2, 4]);
  assert.equal(savedSearchId, 3, 'valem por cima de uma busca salva: os critérios dela não os incluem');
  assert.deepEqual(readNoticeSearchRequest({ sphere: 'e' }).filters.spheres, ['E'], 'um valor só, fora de lista');
  assert.equal('spheres' in filters.criteria, false, 'esfera e situação não são critérios da busca salva');
  assert.equal('situations' in filters.criteria, false);
});

test('contratos: esfera em maiúsculas e sem repetição; sem parâmetro, vazia', () => {
  assert.deepEqual(readContractSearchRequest({}).filters.spheres, []);
  assert.deepEqual(readContractSearchRequest({ sphere: ['f', 'E', 'F'] }).filters.spheres, ['F', 'E']);
  assert.equal('spheres' in readContractSearchRequest({ sphere: 'F' }).filters.criteria, false, 'fora dos critérios da busca salva');
});

test('mínimo maior que o máximo e período invertido recusam a busca', () => {
  assert.throws(() => readNoticeSearchRequest({ minValue: '200', maxValue: '100' }), RequestInputError);
  assert.throws(() => readNoticeSearchRequest({ closingFrom: '2026-10-10', closingTo: '2026-10-01' }), RequestInputError);
});

test('busca salva: modo OU por padrão, termos normalizados, valor numérico vira texto decimal', () => {
  const criteria = readSavedSearchCriteria({
    terms: ['  gestão   tributária ', 'Gestão tributária', 'ISS'],
    states: ['ma'],
    minValue: 1500.5,
    maxValue: null,
    priceRegistration: false,
  });
  assert.equal(criteria.termsMode, 'OU');
  assert.deepEqual(criteria.terms, ['gestão tributária', 'ISS']);
  assert.deepEqual(criteria.states, ['MA']);
  assert.equal(criteria.minValue, '1500.50');
  assert.equal(criteria.maxValue, null);
  assert.equal(criteria.priceRegistration, false);
  assert.equal(criteria.includeWithoutValue, false);
});

test('notify e active ausentes ficam de fora (padrão na criação, mantidos na alteração)', () => {
  const input = readSavedSearchInput({ name: ' Saúde ', terms: ['saúde'] });
  assert.equal(input.name, 'Saúde');
  assert.equal('notify' in input, false);
  assert.equal('active' in input, false);
  const withFlags = readSavedSearchInput({ name: 'Saúde', terms: ['saúde'], notify: false, active: true });
  assert.equal(withFlags.notify, false);
  assert.equal(withFlags.active, true);
});

test('contratos sem parâmetros: só vigentes (sem "só favoritos"), vencimento mais próximo, 20 por página, modo E', () => {
  const { filters, savedSearchId } = readContractSearchRequest({});
  assert.equal(savedSearchId, null);
  assert.equal(filters.favoritesOnly, false);
  assert.equal(filters.sort, 'expiryAsc');
  assert.equal(filters.page, 1);
  assert.equal(filters.perPage, 20);
  assert.equal(filters.criteria.termsMode, 'E');
  assert.deepEqual(filters.numberGroups, []);
  assert.equal(filters.contractYear, null);
  assert.equal(filters.includeClosed, false);
  assert.deepEqual(filters.contractTypes, []);
});

test('contratos com encerrados: a ordem padrão passa a ser a publicação mais recente; tipos sem repetição', () => {
  const { filters } = readContractSearchRequest({ includeClosed: 'true', contractType: ['7', '1', '7'] });
  assert.equal(filters.includeClosed, true);
  assert.equal(filters.sort, 'publishedDesc');
  assert.deepEqual(filters.contractTypes, [7, 1]);
  assert.equal(readContractSearchRequest({ includeClosed: 'true', sort: 'expiryAsc' }).filters.sort, 'expiryAsc', 'a ordem pedida vale');
  assert.equal(readContractSearchRequest({ contractType: '12' }).filters.sort, 'expiryAsc', 'só com tipo, continua o vencimento');
});

test('contratos com todos os filtros', () => {
  const { filters, savedSearchId } = readContractSearchRequest({
    q: 'limpeza -hospitalar',
    termsMode: 'OU',
    state: ['sp', 'SP'],
    municipalityCode: '3550308',
    agencyCnpj: '46.395.000/0001-39',
    category: ['8', '2', '8'],
    supplierCnpj: ['12.345.678/0001-95'],
    minValue: '1000',
    maxValue: '5000.50',
    includeWithoutValue: 'true',
    publishedFrom: '2026-09-01',
    publishedTo: '2026-09-30',
    expiryFrom: '2026-10-14',
    expiryTo: '2027-01-12',
    favoritesOnly: 'true',
    number: 'Contrato 015/2026',
    contractYear: '2026',
    savedSearchId: '4',
    sort: 'valueDesc',
    page: '2',
    perPage: '50',
  });
  assert.equal(savedSearchId, 4);
  assert.deepEqual(filters.criteria.terms, ['limpeza']);
  assert.deepEqual(filters.criteria.excludedTerms, ['hospitalar']);
  assert.equal(filters.criteria.termsMode, 'OU');
  assert.deepEqual(filters.criteria.states, ['SP']);
  assert.deepEqual(filters.criteria.agencyCnpjs, ['46395000000139']);
  assert.deepEqual(filters.criteria.categories, [8, 2]);
  assert.deepEqual(filters.criteria.supplierCnpjs, ['12345678000195']);
  assert.equal(filters.criteria.minValue, '1000');
  assert.equal(filters.criteria.includeWithoutValue, true);
  assert.equal(filters.expiryFrom, '2026-10-14');
  assert.equal(filters.expiryTo, '2027-01-12');
  assert.equal(filters.favoritesOnly, true);
  assert.deepEqual(filters.numberGroups, ['15', '2026']);
  assert.equal(filters.contractYear, 2026);
  assert.equal(filters.sort, 'valueDesc');
  assert.equal(filters.page, 2);
  assert.equal(filters.perPage, 50);
});

test('contratos: período de vencimento invertido e mínimo maior que o máximo dão erro de pedido', () => {
  assert.throws(() => readContractSearchRequest({ expiryFrom: '2027-01-01', expiryTo: '2026-12-31' }), RequestInputError);
  assert.throws(() => readContractSearchRequest({ minValue: '10', maxValue: '5' }), RequestInputError);
});

test('busca salva de contratos: corpo com categoria e fornecedor, modo OU por padrão', () => {
  const criteria = readContractSavedSearchCriteria({ terms: ['  limpeza  urbana '], categories: ['8', '8'], supplierCnpjs: ['12345678000195'] });
  assert.deepEqual(criteria.terms, ['limpeza urbana']);
  assert.equal(criteria.termsMode, 'OU');
  assert.deepEqual(criteria.categories, [8]);
  assert.deepEqual(criteria.supplierCnpjs, ['12345678000195']);
  const input = readContractSavedSearchInput({ name: ' Limpeza ', terms: ['limpeza'], notify: false });
  assert.equal(input.name, 'Limpeza');
  assert.equal(input.notify, false);
  assert.equal('active' in input, false);
});
