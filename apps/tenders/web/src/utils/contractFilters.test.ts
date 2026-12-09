import assert from 'node:assert/strict';
import test from 'node:test';
import { withPaging } from './infiniteList';
import {
  DEFAULT_CONTRACT_SEARCH_STATE,
  activeExpiryShortcut,
  clearAllContractFilters,
  contractFavoritesApiQuery,
  contractFilterChips,
  contractVigencyDates,
  contractYearOptions,
  daysUntilExpiry,
  defaultContractSort,
  expiryLabel,
  expiryWithinDays,
  parseContractSearchParams,
  toContractApiQuery,
  toContractSearchParams,
  withContractFilters,
  type ContractSearchState,
} from './contractFilters';

const TODAY = '2026-10-14';
const params = (text: string) => new URLSearchParams(text);

test('contratos: a lista geral abre em Todos e os links antigos preservam o recorte', () => {
  assert.equal(parseContractSearchParams(params('')).vigency, 'todos');
  assert.equal(parseContractSearchParams(params('')).sort, 'publishedDesc');
  assert.equal(parseContractSearchParams(params('busca=7')).vigency, 'vigentes');
  assert.equal(parseContractSearchParams(params('favoritos=1')).vigency, 'vigentes');
  assert.equal(parseContractSearchParams(params('favoritos=1&vigencia=todos')).vigency, 'todos');
});

test('contratos: encerrados usam até ontem sem inverter o período escolhido', () => {
  const state = parseContractSearchParams(params('encerrados=1'));
  assert.deepEqual(contractVigencyDates(state, TODAY), { expiryFrom: null, expiryTo: '2026-10-13' });
  assert.deepEqual(contractVigencyDates({ ...state, expiryTo: '2026-10-01' }, TODAY),
    { expiryFrom: null, expiryTo: '2026-10-01' });
  assert.equal(contractVigencyDates({ ...state, expiryFrom: TODAY }, TODAY), null);
});

test('contratos: URL ↔ estado ida e volta, sem os padrões na URL', () => {
  const state: ContractSearchState = {
    ...DEFAULT_CONTRACT_SEARCH_STATE,
    q: 'limpeza "coleta de lixo"',
    termsMode: 'OU',
    states: ['SP', 'MG'],
    municipalityCodes: ['3550308'],
    agencyCnpjs: ['46395000000139'],
    categories: [8, 2],
    supplierCnpjs: ['12345678000195'],
    minValue: '1000.00',
    maxValue: '50000.50',
    includeWithoutValue: true,
    publishedFrom: '2026-09-01',
    publishedTo: '2026-09-30',
    expiryFrom: '2026-10-14',
    expiryTo: '2027-01-12',
    favoritesOnly: true,
    vigency: 'encerrados',
    contractTypes: [7, 12],
    spheres: ['F', 'M'],
    number: '352/2026',
    contractYear: 2026,
    sort: 'valueDesc',
  };
  const url = toContractSearchParams(state);
  assert.deepEqual(url.getAll('esfera'), ['F', 'M']);
  assert.equal(url.has('pagina'), false, 'a pagina pertence ao controle de paginacao');
  assert.equal(url.has('porPagina'), false);
  assert.deepEqual(parseContractSearchParams(url), state);
  assert.equal(toContractSearchParams(DEFAULT_CONTRACT_SEARCH_STATE).toString(), '', 'o padrão não vai para a URL');
});

test('contratos: link antigo com página e itens por página abre do início, sem erro', () => {
  const state = parseContractSearchParams(params('uf=SP&pagina=3&porPagina=50'));
  assert.deepEqual(state, { ...DEFAULT_CONTRACT_SEARCH_STATE, states: ['SP'] });
  assert.equal(toContractSearchParams(state).toString(), 'uf=SP', 'a página não volta para a URL');
});

test('contratos: com encerrados, a ordem padrão é a publicação mais recente, e ela não vai para a URL', () => {
  assert.equal(defaultContractSort('vigentes'), 'expiryAsc');
  assert.equal(defaultContractSort('todos'), 'publishedDesc');
  const closed = parseContractSearchParams(params('encerrados=1&tipo=7&tipo=x&tipo=7'));
  assert.equal(closed.vigency, 'encerrados');
  assert.equal(closed.sort, 'publishedDesc');
  assert.deepEqual(closed.contractTypes, [7]);
  assert.equal(toContractSearchParams(closed).toString(), 'vigencia=encerrados&tipo=7');
  assert.equal(parseContractSearchParams(params('encerrados=1&ordem=vencimento')).sort, 'expiryAsc', 'a ordem escolhida vale');
  assert.equal(parseContractSearchParams(params('encerrados=1&ordem=relevancia')).sort, 'publishedDesc', 'sem texto, o padrão do modo');
});

test('contratos: o filtro de vigencia atualiza a ordem padrao e preserva a ordem escolhida', () => {
  const opened = withContractFilters(DEFAULT_CONTRACT_SEARCH_STATE, { vigency: 'encerrados' });
  assert.equal(opened.sort, 'publishedDesc');
  assert.equal(withContractFilters(opened, { vigency: 'vigentes' }).sort, 'expiryAsc');
  const chosen = withContractFilters({ ...DEFAULT_CONTRACT_SEARCH_STATE, sort: 'valueDesc' }, { vigency: 'encerrados' });
  assert.equal(chosen.sort, 'valueDesc');
  assert.equal(withContractFilters(opened, { vigency: 'vigentes', sort: 'valueAsc' }).sort, 'valueAsc');
});

test('contratos: valores inválidos da URL ficam de fora', () => {
  const state = parseContractSearchParams(
    params('uf=ABC&uf=sp&municipio=123&orgao=1&categoria=abc&categoria=8&fornecedor=12.345.678/0001-95&valorMin=10&valorMax=5&vencimentoDe=2026-12-31&vencimentoAte=2026-01-01&ano=1899&ordem=xyz&numero=abc'),
  );
  assert.deepEqual(state.states, ['SP']);
  assert.deepEqual(state.municipalityCodes, []);
  assert.deepEqual(state.agencyCnpjs, []);
  assert.deepEqual(state.categories, [8]);
  assert.deepEqual(state.supplierCnpjs, ['12345678000195'], 'CNPJ com pontuação vira só os dígitos');
  assert.equal(state.minValue, '10');
  assert.equal(state.maxValue, null, 'máximo menor que o mínimo sai');
  assert.equal(state.expiryFrom, '2026-12-31');
  assert.equal(state.expiryTo, null, 'fim antes do início sai');
  assert.equal(state.contractYear, null);
  assert.equal(state.sort, 'publishedDesc');
  assert.equal(state.number, '', 'número sem dígito sai');
});

test('contratos: esfera na URL só com os códigos que existem, em maiúsculas e sem repetir; vale por cima da busca salva', () => {
  const state = parseContractSearchParams(params('esfera=m&esfera=M&esfera=f&esfera=X&esfera='));
  assert.deepEqual(state.spheres, ['M', 'F']);
  assert.equal(toContractSearchParams(state).toString(), 'esfera=M&esfera=F');
  assert.deepEqual(parseContractSearchParams(params('')).spheres, []);
  const fromSaved = parseContractSearchParams(params('busca=7&uf=SP&esfera=e'));
  assert.deepEqual([fromSaved.states, fromSaved.spheres], [[], ['E']], 'a esfera é da tela: os critérios da busca salva não a incluem');
});

test('contratos: relevância só com texto; com busca salva, os critérios da URL ficam de fora', () => {
  assert.equal(parseContractSearchParams(params('ordem=relevancia')).sort, 'publishedDesc');
  assert.equal(parseContractSearchParams(params('q=limpeza&ordem=relevancia')).sort, 'relevance');
  const fromSaved = parseContractSearchParams(params('busca=7&q=limpeza&uf=SP&vencimentoAte=2026-12-31'));
  assert.equal(fromSaved.savedSearchId, 7);
  assert.equal(fromSaved.q, '');
  assert.deepEqual(fromSaved.states, []);
  assert.equal(fromSaved.expiryTo, '2026-12-31', 'o vencimento continua valendo');
});

test('contratos: query da API, com e sem busca salva', () => {
  const state: ContractSearchState = {
    ...DEFAULT_CONTRACT_SEARCH_STATE,
    q: 'limpeza',
    states: ['SP'],
    categories: [8],
    supplierCnpjs: ['12345678000195'],
    minValue: '1000.00',
    includeWithoutValue: true,
    expiryFrom: '2026-10-14',
    expiryTo: '2027-01-12',
  };
  assert.equal(
    toContractApiQuery(state),
    'q=limpeza&termsMode=E&state=SP&category=8&supplierCnpj=12345678000195&minValue=1000.00&includeWithoutValue=true&expiryFrom=2026-10-14&expiryTo=2027-01-12&includeClosed=true&sort=publishedDesc',
  );
  assert.equal(
    toContractApiQuery({ ...state, savedSearchId: 3 }),
    'savedSearchId=3&expiryFrom=2026-10-14&expiryTo=2027-01-12&includeClosed=true&sort=publishedDesc',
  );
  assert.equal(
    toContractApiQuery({ ...DEFAULT_CONTRACT_SEARCH_STATE, includeWithoutValue: true }),
    'includeClosed=true&sort=publishedDesc',
    '"incluir sem valor" só vale com faixa de valor',
  );
  assert.equal(
    toContractApiQuery({ ...DEFAULT_CONTRACT_SEARCH_STATE, savedSearchId: 3, vigency: 'encerrados', contractTypes: [1, 7], sort: 'publishedDesc' }),
    'savedSearchId=3&includeClosed=true&contractType=1&contractType=7&sort=publishedDesc',
    'tipo e encerrados valem também com a busca salva',
  );
  assert.equal(
    toContractApiQuery(parseContractSearchParams(params('busca=3&esfera=F&esfera=E'))),
    'savedSearchId=3&sphere=F&sphere=E&sort=expiryAsc',
    'a esfera vale também com a busca salva',
  );
  assert.equal(
    withPaging(toContractApiQuery(DEFAULT_CONTRACT_SEARCH_STATE), { page: 2, perPage: 50 }),
    'includeClosed=true&sort=publishedDesc&page=2&perPage=50',
    'a página é acrescentada por quem pede',
  );
});

test('contratos: aba de Favoritos traz todos os favoritos, pelo vencimento', () => {
  assert.equal(contractFavoritesApiQuery(), 'favoritesOnly=true&sort=expiryAsc');
});

test('contratos: atalhos de vencimento de 30, 90, 180 e 365 dias', () => {
  assert.deepEqual(expiryWithinDays(90, TODAY), { expiryFrom: '2026-10-14', expiryTo: '2027-01-12' });
  assert.equal(activeExpiryShortcut({ ...DEFAULT_CONTRACT_SEARCH_STATE, ...expiryWithinDays(365, TODAY) }, TODAY), 365);
  assert.equal(activeExpiryShortcut({ ...DEFAULT_CONTRACT_SEARCH_STATE, expiryFrom: TODAY }, TODAY), null);
});

test('contratos: dias até o vencimento e o texto do selo', () => {
  assert.equal(daysUntilExpiry('2026-10-14', TODAY), 0);
  assert.equal(daysUntilExpiry('2026-10-13', TODAY), -1);
  assert.equal(expiryLabel('2026-10-14', TODAY), 'Vence hoje');
  assert.equal(expiryLabel('2026-10-15', TODAY), 'Vence amanhã');
  assert.equal(expiryLabel('2027-10-14', TODAY), 'Vence em 365 dias');
  assert.equal(expiryLabel('2026-10-01', TODAY), 'Vencido');
  assert.equal(expiryLabel(null, TODAY), 'Sem data de fim');
});

test('contratos: mudar filtro mantém os outros; Limpar tudo mantém a ordem', () => {
  const state: ContractSearchState = { ...DEFAULT_CONTRACT_SEARCH_STATE, q: 'limpeza', sort: 'relevance' };
  const changed = withContractFilters(state, { states: ['SP'] });
  assert.deepEqual(changed.states, ['SP']);
  assert.equal(changed.q, 'limpeza');
  assert.equal(withContractFilters(state, { q: '' }).sort, 'publishedDesc', 'sem texto, a relevância sai');
  assert.deepEqual(clearAllContractFilters({ ...state, sort: 'valueDesc' }), { ...DEFAULT_CONTRACT_SEARCH_STATE, sort: 'valueDesc' });
});

test('contratos: chips dos filtros ativos, cada um sem o seu filtro', () => {
  const state: ContractSearchState = {
    ...DEFAULT_CONTRACT_SEARCH_STATE,
    q: 'limpeza',
    categories: [8],
    supplierCnpjs: ['12345678000195'],
    expiryFrom: '2026-10-14',
    expiryTo: '2027-01-12',
    favoritesOnly: true,
  };
  const chips = contractFilterChips(state, { categoryName: (id) => (id === 8 ? 'Serviços' : undefined) });
  assert.deepEqual(
    chips.map((chip) => chip.label),
    ['Busca: "limpeza"', 'Categoria: Serviços', 'Fornecedor: 12.345.678/0001-95', 'Vencimento: de 14/10/2026 a 12/01/2027', 'Só favoritos'],
  );
  const withoutExpiry = chips.find((chip) => chip.key === 'expiry')?.without;
  assert.equal(withoutExpiry?.expiryFrom, null);
  assert.equal(withoutExpiry?.expiryTo, null);
  assert.deepEqual(contractFilterChips(DEFAULT_CONTRACT_SEARCH_STATE), []);
});

test('contratos: os chips removem os filtros de tipo e vigencia separadamente', () => {
  const state = withContractFilters(DEFAULT_CONTRACT_SEARCH_STATE, { vigency: 'encerrados', contractTypes: [7] });
  const chips = contractFilterChips(state, { contractTypeName: (id) => (id === 7 ? 'Empenho' : undefined) });
  assert.deepEqual(
    chips.map((chip) => chip.label),
    ['Tipo: Empenho', 'Encerrados'],
  );
  const withoutClosed = chips.find((chip) => chip.key === 'vigency')?.without;
  assert.equal(withoutClosed?.vigency, 'todos');
  assert.equal(withoutClosed?.sort, 'publishedDesc');
  assert.deepEqual(chips.find((chip) => chip.key === 'contractType:7')?.without.contractTypes, []);
});

test('contratos: chip de cada esfera, com o nome quando a lista já chegou; cada um remove só o seu', () => {
  const state = withContractFilters(DEFAULT_CONTRACT_SEARCH_STATE, { spheres: ['F', 'M'] });
  const chips = contractFilterChips(state, { sphereName: (code) => (code === 'F' ? 'Federal' : undefined) });
  assert.deepEqual(chips.map((chip) => chip.label), ['Esfera: Federal', 'Esfera: M']);
  assert.deepEqual(chips.find((chip) => chip.key === 'sphere:F')?.without.spheres, ['M']);
  assert.deepEqual(chips.find((chip) => chip.key === 'sphere:M')?.without.spheres, ['F']);
  assert.deepEqual(clearAllContractFilters(state).spheres, [], 'Limpar tudo tira a esfera');
});

test('contratos: anos da lista, do próximo até 6 anos atrás, com o escolhido fora da faixa', () => {
  assert.deepEqual(contractYearOptions(TODAY), [2027, 2026, 2025, 2024, 2023, 2022, 2021, 2020]);
  assert.deepEqual(contractYearOptions(TODAY, 2015).at(-1), 2015);
});
