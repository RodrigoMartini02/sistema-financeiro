'use strict';

const path = require('node:path');
const fsp = require('node:fs/promises');
const { acquirePidLock, releasePidLock } = require('./pidLock.cjs');
const { request, readJson, saveJson, savePdf, distinguishArchives, workRoot } = require('./coletar-sigpub.cjs');

const { additionalSources } = require('./fontes-diarios-adicionais.cjs');

const maPortal = 'https://diariooficial.famem.org.br/dom/dom/';
const maFiles = 'https://painel.siganet.net.br/upload/0000000002/cms/publicacoes/diario/';
const msPortal = 'https://diariooficialms.com.br/';
const msArchiveHosts = new Set(['diariooficialms.com.br', 'www.diariooficialms.com.br', 'diario-oficial-prd.nyc3.digitaloceanspaces.com']);
const dayMs = 86_400_000;

function brazilianDate(date) {
  return date.split('-').reverse().join('/');
}

async function maMonth(year, month) {
  const start = year + '-' + String(month).padStart(2, '0') + '-01';
  const end = new Date(Date.UTC(Number(year), month, 0)).toISOString().slice(0, 10);
  const home = await request(maPortal + 'todasEdicoes');
  const cookie = home.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
  await home.body?.cancel();
  if (!cookie) throw Error('FAMEM não iniciou uma sessão pública de consulta.');
  const body = new URLSearchParams({ caxPesquisa: '', caxDtInicio: brazilianDate(start), caxDtFim: brazilianDate(end) });
  const headers = { Cookie: cookie, Referer: home.url };
  const filter = await request(maPortal + 'todasEdicoes/', { method: 'POST', headers, body });
  await filter.body?.cancel();
  const list = await request(maPortal + 'pesquisaEdicoes/', { headers: { ...headers, 'X-Requested-With': 'XMLHttpRequest' } });
  const result = await list.json();
  if (!Array.isArray(result.data) || Number(result.recordsFiltered) !== result.data.length) throw Error('Listagem mensal da FAMEM incompleta.');
  const seen = new Set();
  const editions = result.data.map((row) => {
    const date = String(row.TDO_DT_GERACAO).slice(0, 10);
    const edition = String(row.TDO_EDICAO);
    const file = String(row.TDO_ASSINADO_ARQUIVO);
    if (date < start || date > end || !/^\d+[a-z0-9-]*$/i.test(edition) || !/^[a-z0-9_.-]+\.pdf$/i.test(file) || seen.has(file)) {
      throw Error('Edição fora do mês consultado ou identificador inválido na FAMEM.');
    }
    seen.add(file);
    return { date, edition, url: maFiles + file, extra: row.TDO_EDICAO_EXTRA !== 'Normal' };
  });
  return { result: editions.length ? 'edicoes_encontradas' : 'sem_resultado', editions };
}

async function msDate(date) {
  const url = new URL(msPortal);
  url.searchParams.set('data', brazilianDate(date));
  const response = await request(url.href, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
  const html = await response.text();
  const editions = [];
  const identified = new Set();
  for (const match of html.matchAll(/href="([^"]+\.pdf(?:\?[^"]*)?)"/gi)) {
    const link = new URL(match[1].replaceAll('&amp;', '&'), msPortal);
    const name = path.posix.basename(decodeURIComponent(link.pathname));
    const edition = name.match(/^(\d+[a-z]?)\s*-/i)?.[1];
    if (link.protocol !== 'https:' || !msArchiveHosts.has(link.hostname)) throw Error('PDF fora do Diário Oficial da ASSOMASUL.');
    if (!edition || identified.has(link.href)) continue;
    identified.add(link.href);
    editions.push({ date, edition, url: link.href, extra: /extra/i.test(name) });
  }
  if (!editions.length && /<html|<title/i.test(html)) throw Error('A consulta da ASSOMASUL retornou uma página inesperada.');
  return { result: editions.length ? 'edicoes_encontradas' : 'sem_resultado', editions };
}

const regionalSources = {
  MA: { period: 'month', scope: 'municipal', collect: (key) => maMonth(key.slice(0, 4), Number(key.slice(-2))) },
  MS: { period: 'day', scope: 'municipal', collect: msDate },
  ...additionalSources,
};

async function collect(state, year, keys) {
  const source = regionalSources[state];
  const root = path.join(workRoot(), 'diario-' + state.toLowerCase() + '-' + year);
  const editionsPath = path.join(root, 'edicoes');
  const progress = path.join(root, 'progresso');
  await fsp.mkdir(editionsPath, { recursive: true });
  await fsp.mkdir(progress, { recursive: true });
  const lockFile = path.join(root, 'execucao.pid');
  const lock = await acquirePidLock(lockFile);
  try {
    for (const key of keys) {
      const checkpoint = path.join(progress, key + '.json');
      try {
        const saved = await readJson(checkpoint);
        const retryInconclusive = source.listingRevision !== undefined &&
          saved?.listed?.result === 'inconclusivo' && saved.listingRevision !== source.listingRevision;
        const result = !retryInconclusive && saved?.listed ? saved.listed : await source.collect(key);
        distinguishArchives(result.editions);
        const makeCheckpoint = () => saveJson(checkpoint, { state, key, scope: source.scope,
          listingRevision: source.listingRevision, listed: result, checkedAt: new Date().toISOString() });
        await makeCheckpoint();
        for (const edition of result.editions) {
          const download = { waitForDisk: true, maxBytes: source.maxBytes, resolveUrl: source.download };
          edition.archive = await savePdf(editionsPath, edition.date, edition, download);
          if (edition.archive.status === 'aguarda_espaco') process.exitCode = 1;
          if (edition.archive.status === 'validado') await makeCheckpoint();
        }
        await makeCheckpoint();
        const validated = result.editions.filter((edition) => ['validado', 'arquivado_r2'].includes(edition.archive.status)).length;
        console.log(state, key, result.editions.length + ' edições', validated + ' PDFs validados', result.result);
      } catch (error) {
        console.error(state, key, 'pendente:', error.message);
        process.exitCode = 1;
        if (/HTTP (?:401|403|429)|espera longa/.test(error.message)) break;
      }
    }
  } finally {
    await releasePidLock(lock, lockFile);
  }
}

(async () => {
  const [year = '2021', period = 'ano', selection = 'MA,MS', extra] = process.argv.slice(2);
  const states = selection.toUpperCase().split(',');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  if (extra || !/^20\d{2}$/.test(year) || year < '2021' || year > today.slice(0, 4) ||
      !/^(ano|janeiro|0[1-9]|1[0-2])$/.test(period) || new Set(states).size !== states.length ||
      states.some((state) => !Object.hasOwn(regionalSources, state))) {
    throw Error('Uso: node coletar-diarios-regionais.cjs 2021 [ano|janeiro|MM] [' + Object.keys(regionalSources).join(',') + ']');
  }
  const month = period === 'janeiro' ? '01' : period;
  const dailyEnd = period === 'ano' ? year + '-12-31' : new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10);
  const from = year + (period === 'ano' ? '-01' : '-' + month) + '-01';
  const until = [today, dailyEnd].sort()[0];
  if (from > until) throw Error('O mes solicitado ainda nao iniciou.');
  const days = [];
  for (let d = Date.parse(from); d <= Date.parse(until); d += dayMs) {
    days.push(new Date(d).toISOString().slice(0, 10));
  }
  const months = [...new Set(days.map((day) => day.slice(0, 7)))];
  const results = await Promise.allSettled(states.map((state) =>
    collect(state, year, regionalSources[state].period === 'month' ? months : days)));
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason.message); process.exitCode = 1; }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
