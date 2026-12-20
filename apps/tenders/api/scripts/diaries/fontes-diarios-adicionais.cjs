'use strict';

const { request } = require('./coletar-sigpub.cjs');

function listing(editions, emptyResult = 'inconclusivo') {
  return { result: editions.length ? 'edicoes_encontradas' : emptyResult, editions };
}

function brazilianDate(date) {
  return date.split('-').reverse().join('/');
}

async function acreMonth(key) {
  const base = 'https://diario.ac.gov.br';
  const body = new URLSearchParams({ mesano: brazilianDate(key) });
  const response = await request(base + '/', { method: 'POST', body });
  const html = new TextDecoder('windows-1252').decode(await response.arrayBuffer());
  if (!/<div class="resultados_busca">/.test(html)) throw Error('O portal do Acre nao devolveu a busca por mes.');
  const editions = [];
  const seen = new Set();
  for (const [, dateLabel, href, edition, description] of html.matchAll(/<td>\s*(\d{2}\/\d{2}\/\d{4})\s*<\/td>\s*<td>\s*<a href="([^"]+)"[^>]*>[^<]*?\b(\d{4,})\b([^<]*)<\/a>/gi)) {
    const date = dateLabel.split('/').reverse().join('-');
    const url = new URL(href.replaceAll('&amp;', '&'), base);
    if (!date.startsWith(key + '-') || url.origin !== base || url.pathname !== '/download.php' || !url.searchParams.has('arquivo')) {
      throw Error('Edicao ou URL inesperada no Diario Oficial do Acre.');
    }
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    editions.push({ date, edition, url: url.href, extra: /extra/i.test(description) });
  }
  if (editions.length !== [...html.matchAll(/<tr id="trId1_\d+"/g)].length) {
    throw Error('A listagem de edicoes do Acre ficou incompleta.');
  }
  return listing(editions);
}

async function ioesDate(base, date, type, theme = '') {
  const endpoint = new URL('/apifront/portal/edicoes/edicoes_from_data/' + date + '.json', base);
  if (theme) endpoint.searchParams.set('subtheme', theme);
  const result = await (await request(endpoint.href)).json();
  if (result.data !== date || !Array.isArray(result.itens)) throw Error('Calendario IOES retornou data ou formato inesperado.');
  if (result.erro && result.itens.length === 0 && /^Edi.{1,3}o n.o existente!?$/iu.test(result.msg ?? '')) return listing([]);
  if (result.erro) throw Error('O calendario IOES devolveu um erro.');
  const editions = result.itens.filter((item) => Number(item.tipo_edicao_id) === type).map((item) => {
    if (item.data !== brazilianDate(date) || !/^\d+$/.test(item.id) || !/^\d+$/.test(item.numero)) {
      throw Error('Edicao IOES fora da data ou com identificador invalido.');
    }
    return { date, edition: String(item.numero), extra: Number(item.suplemento) > 0,
      url: base + '/portal/edicoes/download/' + item.id };
  });
  return listing(editions);
}

async function matoGrossoDate(date) {
  const endpoint = new URL('https://amm.diariomunicipal.org/edicoes/');
  endpoint.searchParams.set('dates', date);
  const html = await (await request(endpoint.href)).text();
  if (!/search-filters-form/.test(html)) throw Error('O Jornal Oficial AMM-MT nao devolveu a listagem de edicoes.');
  const editions = new Map();
  for (const [, href, label] of html.matchAll(/<a\b[^>]*href=["'](https:\/\/cdn-amm\.diariomunicipal\.org\/[^"']+\.pdf)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const name = new URL(href).pathname;
    const legacy = name.match(/^\/publicacoes\/\d{4}\/\d{1,2}\/\d{1,2}\/(\d+)_[a-f0-9-]+_(\d{4}-\d{2}-\d{2})\.pdf$/i);
    const current = name.match(/^\/edicoes\/(\d{4})\/(\d{2})\/(\d{2})\/edicao-(\d+)-(\d{2})-(\d{2})-(\d{4})-[a-f0-9-]+\.pdf$/i);
    if (!legacy && !current) continue;
    const edition = legacy?.[1] ?? current[4];
    const returnedDate = legacy?.[2] ?? [current[7], current[6], current[5]].join('-');
    if (returnedDate !== date || (current && current.slice(1, 4).join('-') !== date)) {
      throw Error('O Jornal Oficial AMM-MT retornou um PDF de outra data.');
    }
    const extra = /\bextra\b/i.test(label.replace(/<[^>]+>/g, ' '));
    editions.set(href, { date, edition, url: href, extra });
  }
  if (/class="page-item next"|rel="next"/.test(html)) throw Error('A consulta diaria do Jornal Oficial AMM-MT veio paginada.');
  return listing([...editions.values()]);
}

async function distritoFederalMonth(key) {
  const base = 'https://sinj.df.gov.br/sinj/';
  const referer = base + 'PesquisarDiretorioDiario.aspx';
  const initial = await request(referer);
  const cookie = initial.headers.getSetCookie().map((value) => value.split(';')[0]).join('; ');
  await initial.body?.cancel();
  const [ano, mes] = key.split('-');
  const body = new URLSearchParams({ tipo_pesquisa: 'diretorio_diario', ch_tipo_fonte: '1', ano, mes: String(Number(mes)) });
  const resource = base + 'ashx/Consulta/DiarioConsulta.ashx?iDisplayStart=0&iDisplayLength=300';
  const headers = { 'X-Requested-With': 'XMLHttpRequest', Referer: referer };
  if (cookie) headers.Cookie = cookie;
  const data = await (await request(resource, { method: 'POST', headers, body })).json();
  const rows = data.hits?.hits;
  if (data.error_message || !Array.isArray(rows) || data.hits.total !== rows.length) {
    throw Error('O diretorio do DODF devolveu listagem incompleta.');
  }
  const editions = [];
  const seen = new Set();
  for (const result of rows) {
    const row = result.fields?.partial?.[0];
    const date = row?.dt_assinatura?.split('/').reverse().join('-');
    if (!date?.startsWith(key + '-') || row.nm_tipo_fonte !== 'DODF' || !/^[a-f0-9-]{32,36}$/i.test(row.ch_diario) || !/^\d+$/.test(row.nr_diario)) {
      throw Error('O diretorio do DODF devolveu edicao fora do recorte.');
    }
    const files = row.arquivos?.map(({ arquivo_diario }) => arquivo_diario) ?? [row.ar_diario];
    if (!files.length) throw Error('O DODF listou uma edicao sem arquivo.');
    for (const [index, file] of files.entries()) {
      if (!file || !/^[a-f0-9-]{32,36}$/i.test(file.id_file) || typeof file.filename !== 'string' || !/^[^/\\]+\.pdf$/i.test(file.filename)) {
        throw Error('O DODF listou um arquivo invalido.');
      }
      const url = base + 'Diario/' + row.ch_diario + '/' + file.id_file + '/arq/' + index + '/' + encodeURIComponent(file.filename);
      if (seen.has(url)) continue;
      seen.add(url);
      editions.push({ date, edition: String(row.nr_diario), extra: row.st_suplemento === true, url });
    }
  }
  return listing(editions);
}

const marianopolisPortal = 'https://diariooficial.marianopolis.to.gov.br';
const marianopolisId = '5056f283-97ed-4ce2-ba7c-a7b3e034d637';
const marianopolisDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Araguaina' });
let marianopolisLinks = { month: null, loadedAt: 0, editions: new Map() };

async function marianopolisMonth(month) {
  const [year, number] = month.split('-').map(Number);
  const startDate = new Date(Date.UTC(year, number - 1, 1, 3));
  const endDate = new Date(Date.UTC(year, number, 1, 3) - 1);
  const editions = new Map();
  const downloads = new Map();
  const endpoint = new URL('https://api.futturo.tec.br/organizations/' + marianopolisId + '/journals/active');
  let total;
  let pageCount = 1;
  for (let page = 0; page < pageCount; page++) {
    endpoint.search = new URLSearchParams({ page: String(page), limit: '20', startDate: startDate.toISOString(),
      endDate: endDate.toISOString(), orderBy: 'publishedAt:desc' });
    const result = await (await request(endpoint.href, { headers: { Origin: marianopolisPortal, Accept: 'application/json' } })).json();
    const data = result.data;
    if (!Array.isArray(data?.nodes) || !Number.isSafeInteger(data.totalCount) || !Number.isSafeInteger(data.totalPages) ||
        data.page !== page || data.totalPages < 0 || data.totalPages > 60 || data.totalCount < 0 ||
        (total !== undefined && data.totalCount !== total)) {
      throw Error('O diario de Marianopolis devolveu uma listagem mensal incompleta.');
    }
    total = data.totalCount;
    pageCount = data.totalPages;
    for (const row of data.nodes) {
      const date = marianopolisDate.format(new Date(row.publishedAt));
      if (row.organizationId !== marianopolisId || !date.startsWith(month + '-') ||
          !/^[a-f0-9-]{36}$/.test(row.id) || !/^\d+$/.test(row.number) || editions.has(row.id)) {
        throw Error('Edicao duplicada ou fora do recorte em Marianopolis.');
      }
      const signed = new URL(row.presignedUrl);
      if (signed.protocol !== 'https:' || signed.hostname !== 's3.us-east-1.amazonaws.com' ||
          !signed.pathname.startsWith('/transparency-journals-bucket/' + marianopolisId + '/') ||
          !signed.searchParams.has('X-Amz-Signature')) throw Error('Arquivo fora do acervo de Marianopolis.');
      const url = signed.origin + signed.pathname;
      editions.set(row.id, { date, edition: String(row.number), extra: row.type !== 'NORMAL', sourceId: row.id, url });
      downloads.set(row.id, { url, signed: signed.href });
    }
  }
  if (editions.size !== total) throw Error('Paginacao incompleta no diario de Marianopolis.');
  marianopolisLinks = { month, loadedAt: Date.now(), editions: downloads };
  return listing([...editions.values()], 'sem_resultado');
}

async function marianopolisDownload(edition) {
  const month = edition.date.slice(0, 7);
  if (marianopolisLinks.month !== month || Date.now() - marianopolisLinks.loadedAt > 120_000) {
    await marianopolisMonth(month);
  }
  const source = marianopolisLinks.editions.get(edition.sourceId);
  if (!source || source.url !== edition.url) throw Error('A edicao de Marianopolis mudou desde a listagem.');
  return source.signed;
}

const additionalSources = Object.freeze({
  TO: { period: 'month', scope: 'municipal:marianopolis', collect: marianopolisMonth, download: marianopolisDownload },
  DF: { period: 'month', scope: 'distrital', collect: distritoFederalMonth },
  AC: { period: 'month', scope: 'estadual', collect: acreMonth },
  AP: { period: 'day', scope: 'estadual', collect: (date) => ioesDate('https://diofe.portal.ap.gov.br', date, 1) },
  ES: { period: 'day', scope: 'municipal', collect: (date) => ioesDate('https://ioes.dio.es.gov.br', date, 13, 'dom') },
  MT: { period: 'day', scope: 'municipal', collect: matoGrossoDate, listingRevision: 2, maxBytes: 192_000_000 },
});

module.exports = { additionalSources };
