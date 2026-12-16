import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCurrency } from '@ui/utils/formatters';
import type { SavedSearch } from '../types';
import { DEFAULT_SEARCH_STATE } from './searchFilters';
import {
  CRITERION_REQUIRED_MESSAGE,
  EMPTY_SAVED_SEARCH_FORM,
  VALUE_RANGE_MESSAGE,
  criteriaSummary,
  formToBody,
  noticeSearchToForm,
  sameNoticeCriteria,
  previewCriteria,
  savedSearchFormSchema,
  savedSearchToForm,
  type SavedSearchFormValues,
} from './savedSearchForm';

const VALID_FORM: SavedSearchFormValues = { ...EMPTY_SAVED_SEARCH_FORM, name: 'TI em SP', terms: ['software'], states: ['SP'] };

function issuesOf(values: SavedSearchFormValues): Array<{ path: string; message: string }> {
  const parsed = savedSearchFormSchema.safeParse(values);
  return parsed.success ? [] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}

test('busca salva: formulário válido passa', () => {
  assert.deepEqual(issuesOf(VALID_FORM), []);
});

test('busca salva: nome obrigatório, de 1 a 120 caracteres', () => {
  assert.deepEqual(issuesOf({ ...VALID_FORM, name: '   ' }).map((issue) => issue.path), ['name']);
  assert.deepEqual(issuesOf({ ...VALID_FORM, name: 'x'.repeat(121) }).map((issue) => issue.path), ['name']);
  assert.deepEqual(issuesOf({ ...VALID_FORM, name: 'x'.repeat(120) }), []);
});

test('busca salva: ao menos um critério além do nome', () => {
  const onlyName = { ...EMPTY_SAVED_SEARCH_FORM, name: 'Vazia' };
  assert.deepEqual(issuesOf(onlyName), [{ path: 'terms', message: CRITERION_REQUIRED_MESSAGE }]);
  assert.deepEqual(issuesOf({ ...onlyName, includeWithoutValue: true }).length, 1, '"incluir sem valor" sozinho não conta');
  assert.deepEqual(issuesOf({ ...onlyName, minValue: 0 }).length, 1, 'valor zero é campo vazio');
  assert.deepEqual(issuesOf({ ...onlyName, priceRegistration: 'yes' }), [], 'SRP conta como critério');
  assert.deepEqual(issuesOf({ ...onlyName, excludedTerms: ['obra'] }), []);
  assert.deepEqual(issuesOf({ ...onlyName, maxValue: 1000 }), []);
});

test('busca salva: mínimo não passa do máximo', () => {
  assert.deepEqual(issuesOf({ ...VALID_FORM, minValue: 500, maxValue: 100 }), [{ path: 'maxValue', message: VALUE_RANGE_MESSAGE }]);
  assert.deepEqual(issuesOf({ ...VALID_FORM, minValue: 100, maxValue: 100 }), []);
});

test('busca salva: até 30 termos e exclusões, de 2 a 80 caracteres', () => {
  const thirty = Array.from({ length: 30 }, (_, index) => `termo${index}`);
  assert.deepEqual(issuesOf({ ...VALID_FORM, terms: thirty, excludedTerms: thirty }), []);
  assert.deepEqual(issuesOf({ ...VALID_FORM, terms: [...thirty, 'mais'] }).map((issue) => issue.path), ['terms']);
  assert.deepEqual(issuesOf({ ...VALID_FORM, excludedTerms: [...thirty, 'mais'] }).map((issue) => issue.path), ['excludedTerms']);
  assert.deepEqual(issuesOf({ ...VALID_FORM, terms: ['a'] }).map((issue) => issue.path), ['terms.0']);
  assert.deepEqual(issuesOf({ ...VALID_FORM, terms: ['x'.repeat(81)] }).map((issue) => issue.path), ['terms.0']);
});

test('busca salva: UF, município, órgão e modalidade no formato da API', () => {
  const paths = issuesOf({
    ...VALID_FORM,
    states: ['São Paulo'],
    cityIbgeCodes: ['123'],
    agencyCnpjs: ['46.395.000/0001-39'],
    modalities: [0],
  }).map((issue) => issue.path);
  assert.deepEqual(paths, ['states.0', 'cityIbgeCodes.0', 'agencyCnpjs.0', 'modalities.0']);
});

test('busca salva: formulário → corpo da API', () => {
  const body = formToBody({
    ...VALID_FORM,
    name: '  TI em SP  ',
    terms: ['  licença   de uso '],
    minValue: 1500.5,
    maxValue: 0,
    includeWithoutValue: true,
    priceRegistration: 'no',
  });
  assert.deepEqual(body, {
    name: 'TI em SP',
    terms: ['licença de uso'],
    termsMode: 'OU',
    excludedTerms: [],
    states: ['SP'],
    cityIbgeCodes: [],
    agencyCnpjs: [],
    modalities: [],
    minValue: '1500.50',
    maxValue: null,
    includeWithoutValue: true,
    priceRegistration: false,
  });
  assert.equal(formToBody({ ...VALID_FORM, includeWithoutValue: true }).includeWithoutValue, false, 'sem faixa, não vai');
  assert.equal(formToBody({ ...VALID_FORM, priceRegistration: 'any' }).priceRegistration, null);
  assert.equal(formToBody({ ...VALID_FORM, priceRegistration: 'yes' }).priceRegistration, true);
});

test('busca salva: prévia só com critérios que a API aceitaria', () => {
  assert.equal(previewCriteria({ ...EMPTY_SAVED_SEARCH_FORM }), null, 'sem critério');
  assert.equal(previewCriteria({ ...VALID_FORM, minValue: 10, maxValue: 5 }), null, 'mínimo maior que o máximo');
  assert.deepEqual(previewCriteria({ ...VALID_FORM, name: '' })?.terms, ['software'], 'o nome não importa na prévia');
});

const SAVED: SavedSearch = {
  id: 3,
  name: 'Obras no RJ',
  terms: ['obra', 'reforma predial'],
  termsMode: 'E',
  excludedTerms: ['pintura'],
  states: ['RJ'],
  cityIbgeCodes: ['3304557'],
  agencyCnpjs: ['46395000000139', '00394460000141', '29979036000140'],
  modalities: [6],
  minValue: 1000,
  maxValue: null,
  includeWithoutValue: true,
  priceRegistration: true,
  notify: false,
  active: true,
  createdAt: '2026-10-05T10:00:00-03:00',
  updatedAt: '2026-10-05T10:00:00-03:00',
  openCount: 12,
};

test('busca salva: gravada → formulário de edição', () => {
  const values = savedSearchToForm(SAVED);
  assert.equal(values.priceRegistration, 'yes');
  assert.equal(values.minValue, 1000);
  assert.deepEqual(formToBody(values), {
    name: 'Obras no RJ',
    terms: ['obra', 'reforma predial'],
    termsMode: 'E',
    excludedTerms: ['pintura'],
    states: ['RJ'],
    cityIbgeCodes: ['3304557'],
    agencyCnpjs: ['46395000000139', '00394460000141', '29979036000140'],
    modalities: [6],
    minValue: '1000.00',
    maxValue: null,
    includeWithoutValue: true,
    priceRegistration: true,
  });
});

test('busca salva: resumo dos critérios para o card', () => {
  const lines = criteriaSummary(SAVED, {
    municipalityName: (code) => (code === '3304557' ? 'Rio de Janeiro/RJ' : undefined),
    modalityName: (id) => (id === 6 ? 'Pregão – Eletrônico' : undefined),
  });
  assert.deepEqual(lines, [
    'Termos: "obra", "reforma predial" (todas as palavras)',
    'Exceto: "pintura"',
    'UF: RJ',
    'Município: Rio de Janeiro/RJ',
    'Órgãos: 46.395.000/0001-39, 00.394.460/0001-41 +1',
    'Modalidade: Pregão – Eletrônico',
    `Valor: a partir de ${formatCurrency(1000)}, inclui sem valor`,
    'Só registro de preços (SRP)',
  ]);
  assert.deepEqual(criteriaSummary({ ...SAVED, terms: ['obra'], excludedTerms: [], cityIbgeCodes: [], agencyCnpjs: [], modalities: [], minValue: null, priceRegistration: false }), [
    'Termos: "obra"',
    'UF: RJ',
    'Sem registro de preços (SRP)',
  ]);
});

test('Editais leva à busca salva só os critérios compatíveis e respeita a interpretação da API', () => {
  const query = { terms: ['licença de uso', 'sistemas'], termsMode: 'OU' as const, excludedTerms: ['veículos'] };
  const state = {
    ...DEFAULT_SEARCH_STATE, q: '-veículos', terms: ['sistemas'], states: ['SC'], municipalityCodes: ['4205407'],
    agencyCnpjs: ['46395000000139'], modalities: [6], minValue: '1200.50', maxValue: '9000.00',
    number: '45/2026', closingTo: '2027-05-01', includeWithoutValue: true,
  };
  const values = noticeSearchToForm(state, query);
  assert.ok(values);
  assert.deepEqual(formToBody(values), {
    name: 'licença de uso, sistemas', ...query, states: ['SC'], cityIbgeCodes: ['4205407'],
    agencyCnpjs: ['46395000000139'], modalities: [6], minValue: '1200.50', maxValue: '9000.00',
    includeWithoutValue: true, priceRegistration: null,
  });
  assert.equal(noticeSearchToForm({ ...state, savedSearchId: 8 }, query), null);
});

test('Editais mantém a pesquisa só por número ou prazo fora das buscas salvas', () => {
  const query = { terms: [], termsMode: 'E' as const, excludedTerms: [] };
  const state = { ...DEFAULT_SEARCH_STATE, number: '95/2021', publishedFrom: '2026-03-22' };
  assert.equal(noticeSearchToForm(state, query), null);
  assert.deepEqual(noticeSearchToForm({ ...state, states: ['PR'] }, query)?.states, ['PR']);
});

test('duplicatas consideram frases, exclusões e filtros, independentemente da ordem das etiquetas', () => {
  const body = formToBody(savedSearchToForm(SAVED));
  assert.ok(sameNoticeCriteria(SAVED, { ...body, terms: ['REFORMA PREDIAL', 'obra'] }));
  assert.equal(sameNoticeCriteria(SAVED, { ...body, excludedTerms: [] }), false);
  assert.equal(sameNoticeCriteria(SAVED, { ...body, states: ['RS'] }), false);
  assert.equal(sameNoticeCriteria(SAVED, { ...body, termsMode: 'OU' }), false);
  assert.equal(sameNoticeCriteria(SAVED, { ...body, minValue: null }), false);
});
