'use strict';

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: wait } = require('node:timers/promises');
const { acquirePidLock, releasePidLock } = require('./pidLock.cjs');

// Pasta de trabalho (diários baixados, progresso e catálogos): DIARY_WORK_DIR; o código fica no repositório.
const workRoot = () => { const dir = process.env.DIARY_WORK_DIR?.trim(); if (!dir) throw Error('Defina DIARY_WORK_DIR com a pasta de trabalho dos diários.'); return dir; };
const base = 'https://www.diariomunicipal.com.br';
const publisher = 'www-storage.voxtecnologia.com.br';
const portalHost = new URL(base).hostname;
const rateFile = () => path.join(workRoot(), 'sigpub-pausa.json');
const minimumCooldownMs = 60 * 60 * 1000;
const sources = Object.freeze({
  PR: 'amp', MG: 'amm-mg', PA: 'famep', RO: 'arom', PE: 'amupe', RN: 'femurn',
  CE: 'aprece', PB: 'famup', AL: 'ama', RS: 'famurs', GO: 'agm', RJ: 'aemerj', RR: 'amr',
});
const dayMs = 86_400_000;
const reserveBytes = 6_000_000_000;
const largestPdf = 96_000_000;
const nextRequest = new Map();
const blockedHosts = new Set();

function args() {
  const values = process.argv.slice(2);
  const waitOnLimit = values.at(-1) === '--aguardar-limite';
  if (waitOnLimit) values.pop();
  const year = values.shift() ?? '2021';
  const states = (values.shift() ?? 'PR,MG').toUpperCase().split(',');
  const from = values.shift() ?? year + '-01-01';
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
  const until = values.shift() ?? [year + '-12-31', today].sort()[0];
  const date = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (values.length || !/^20\d{2}$/.test(year) || new Set(states).size !== states.length ||
      states.some((state) => !Object.hasOwn(sources, state)) || !date(from) || !date(until) ||
      from.slice(0, 4) !== year || until.slice(0, 4) !== year || from > until || until > today) {
    throw Error('Uso: node coletar-sigpub.cjs 2021 PR,MG [AAAA-MM-DD início] [AAAA-MM-DD fim]');
  }
  return { year, states, from, until, waitOnLimit };
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}

async function saveJson(file, value) {
  const temp = file + '.partial';
  await fsp.writeFile(temp, JSON.stringify(value, null, 2) + '\n');
  for (let attempt = 0; ; attempt++) {
    try { await fsp.rename(temp, file); return; }
    catch (error) {
      if (attempt === 5 || !['EACCES', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
      await wait(100 * (attempt + 1));
    }
  }
}

async function throttle(host) {
  for (;;) {
    const now = Date.now();
    const allowed = nextRequest.get(host) ?? 0;
    if (allowed <= now) {
      nextRequest.set(host, now + (host === portalHost || host === publisher ? 10_000 : 2000));
      return;
    }
    await wait(allowed - now);
  }
}

async function request(url, options = {}) {
  const { hostname } = new URL(url);
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle(hostname);
    if (blockedHosts.has(hostname)) throw Error('HTTP 429 em ' + hostname + '; fonte pausada.');
    let response;
    try { response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(45_000) }); }
    catch (error) {
      if (attempt === 2) throw error;
      await wait((attempt + 1) * 1000);
      continue;
    }
    if (response.ok) return response;
    const retry = response.headers.get('retry-after');
    await response.body?.cancel();
    if (response.status === 429 && !blockedHosts.has(hostname)) {
      blockedHosts.add(hostname);
      if (hostname === portalHost || hostname === publisher) {
        const stated = retry === null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
        const duration = Math.max(minimumCooldownMs, Number.isFinite(stated) ? stated : 0);
        await saveJson(rateFile(), { host: hostname, resumeAt: new Date(Date.now() + duration).toISOString() });
      }
    }
    if (![408, 500, 502, 503, 504].includes(response.status) || attempt === 2) {
      throw Error('HTTP ' + response.status + ' em ' + hostname);
    }
    const stated = retry === null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    const pause = Math.max((attempt + 1) * 1500, Number.isFinite(stated) ? stated : 0);
    if (pause > 60_000) throw Error('Fonte solicitou espera longa. Retome a coleta mais tarde.');
    nextRequest.set(hostname, Math.max(nextRequest.get(hostname) ?? 0, Date.now() + pause));
  }
}

async function session(source) {
  const referer = base + '/' + source + '/';
  const response = await request(referer);
  const cookie = response.headers.getSetCookie().map((item) => item.split(';')[0]).join('; ');
  const html = await response.text();
  const form = html.match(/<form name="calendar"[^>]*>([\s\S]*?)<\/form>/)?.[1];
  const token = form?.match(/name="calendar\[_token\]"[^>]*value="([^"]+)"/)?.[1];
  if (!token || !cookie) throw Error('Formulário público do calendário não localizado para ' + source);
  return { token, headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Origin: base, Referer: referer, Cookie: cookie } };
}

async function calendar(source, auth, date, extra) {
  const [year, month, day] = date.split('-');
  const body = new URLSearchParams({ 'calendar[year]': year, 'calendar[month]': String(Number(month)),
    'calendar[day]': String(Number(day)), 'calendar[_token]': auth.token });
  const endpoint = base + '/' + source + '/materia/calendario' + (extra ? '/extra' : '');
  const data = await (await request(endpoint, { method: 'POST', headers: auth.headers, body })).json();
  if (data.error) return { result: 'inconclusivo', returned: String(data.error).slice(0, 180), editions: [] };
  if (!Array.isArray(data.edicao) || !data.edicao.length || data.data_controle !== date) {
    throw Error('Calendário retornou metadados incompletos ou fora da data consultada.');
  }
  const editions = data.edicao.map((entry) => {
    const edition = String(entry.numero_edicao);
    const identifier = String(entry.link_diario);
    if (!/^[0-9]+[a-z0-9-]*$/i.test(edition) || !/^[a-z0-9_-]+$/i.test(identifier)) {
      throw Error('Identificador de edição inválido.');
    }
    const url = new URL(data.url_arquivos + identifier + '.pdf');
    if (url.protocol !== 'https:' || url.hostname !== publisher || url.searchParams.get('m') !== 'sigpub.publicacao') {
      throw Error('Endereço do arquivo fora da fonte esperada.');
    }
    return { edition, identifier, extra, url: url.href };
  });
  return { result: 'edicoes_encontradas', editions };
}

async function pdfSize(file) {
  let handle;
  try { handle = await fsp.open(file, 'r'); }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
  try {
    const { size } = await handle.stat();
    if (size < 16) return 0;
    const start = Buffer.alloc(5);
    const tail = Buffer.alloc(Math.min(size, 8192));
    await handle.read(start, 0, start.length, 0);
    await handle.read(tail, 0, tail.length, size - tail.length);
    return start.toString() === '%PDF-' && tail.includes('%%EOF') ? size : 0;
  } finally { await handle.close(); }
}


function distinguishArchives(editions, fallbackDate) {
  const byName = new Map();
  for (const entry of editions) {
    const key = [entry.date ?? fallbackDate, entry.extra, entry.edition].join('|');
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(entry);
  }
  for (const entries of byName.values()) {
    if (new Set(entries.map((entry) => entry.url)).size < 2) continue;
    for (const entry of entries) {
      entry.archiveKey = createHash('sha256').update(entry.url).digest('hex').slice(0, 16);
    }
  }
}

async function savePdf(directory, date, edition, { maxBytes = largestPdf, waitForDisk = false, resolveUrl } = {}) {
  const file = date + '-' + (edition.extra ? 'extra-' : '') + edition.edition + (edition.archiveKey ? '-' + edition.archiveKey : '') + '.pdf';
  const finalPath = path.join(directory, file);
  const receipt = await readJson(finalPath + '.r2.json');
  if (receipt?.status === 'arquivado_r2' && receipt.file === file && receipt.sourceUrl === edition.url &&
      receipt.key?.startsWith('producao/diarios-oficiais/originais/v1/') &&
      /^[a-f0-9]{64}$/.test(receipt.sha256 ?? '') && Number.isSafeInteger(receipt.bytes) && receipt.bytes > 0) {
    return { file, status: 'arquivado_r2', bytes: receipt.bytes, r2Key: receipt.key };
  }
  const existing = await pdfSize(finalPath);
  if (existing) return { file, status: 'validado', bytes: existing };
  const available = () => { const stat = fs.statfsSync(directory); return stat.bavail * stat.bsize; };
  const diskDeadline = Date.now() + (waitForDisk ? 30 * 60_000 : 0);
  while (available() < reserveBytes + maxBytes) {
    if (Date.now() >= diskDeadline) return { file, status: 'aguarda_espaco' };
    await wait(15_000);
  }
  const temp = finalPath + '.partial';
  try {
    const response = await request(resolveUrl ? await resolveUrl(edition) : edition.url);
    const expected = Number(response.headers.get('content-length'));
    if (!response.body || expected > maxBytes) {
      await response.body?.cancel();
      return { file, status: 'revisar_tamanho', expected };
    }
    let written = 0;
    const cap = new Transform({
      transform(chunk, encoding, callback) {
        written += chunk.length;
        callback(written <= maxBytes ? null : Error('Arquivo acima do limite de preparo local.'), chunk);
      }
    });
    await pipeline(Readable.fromWeb(response.body), cap, fs.createWriteStream(temp));
    const validated = await pdfSize(temp);
    if (!validated || (expected && !response.headers.get('content-encoding') && validated !== expected)) {
      throw Error('O arquivo recebido não passou na validação de PDF e tamanho.');
    }
    await fsp.rename(temp, finalPath);
    return { file, status: 'validado', bytes: validated };
  } catch (error) {
    await fsp.rm(temp, { force: true });
    return { file, status: 'pendente', error: error.message };
  }
}

async function collectState(state, { year, from, until }) {
  const directory = path.join(workRoot(), 'sigpub-' + state.toLowerCase() + '-' + year);
  const editionsDirectory = path.join(directory, 'edicoes');
  const progressDirectory = path.join(directory, 'progresso');
  await fsp.mkdir(editionsDirectory, { recursive: true });
  await fsp.mkdir(progressDirectory, { recursive: true });
  const lockFile = path.join(directory, 'execucao.pid');
  const lock = await acquirePidLock(lockFile);
  try {
    let auth;
    for (let day = Date.parse(from); day <= Date.parse(until); day += dayMs) {
      const date = new Date(day).toISOString().slice(0, 10);
      const checkpoint = path.join(progressDirectory, date + '.json');
      const previous = await readJson(checkpoint);
      const results = {};
      for (const kind of ['ordinaria', 'extraordinaria']) {
        const cached = previous?.results?.[kind];
        if (cached && cached.result !== 'falha') {
          results[kind] = cached;
        } else {
          try {
            auth ??= await session(sources[state]);
            results[kind] = await calendar(sources[state], auth, date, kind === 'extraordinaria');
          } catch (error) {
            auth = undefined;
            if (/HTTP (?:401|403|429)\b|espera longa/i.test(error.message)) throw error;
            results[kind] = { result: 'falha', error: error.message, editions: [] };
          }
        }
        distinguishArchives(results[kind].editions, date);
        for (const edition of results[kind].editions) {
          edition.archive = await savePdf(editionsDirectory, date, edition);
        }
      }
      await saveJson(checkpoint, { state, date, source: sources[state], checkedAt: new Date().toISOString(), results });
      const statuses = Object.values(results).flatMap((result) => result.editions.map((edition) => edition.archive.status));
      const failures = Object.values(results).filter((result) => result.result === 'falha').map((result) => result.error);
      const inconclusive = Object.values(results).filter((result) => result.result === 'inconclusivo').length;
      console.log(state, date, statuses.length + ' edições', statuses.filter((item) => ['validado', 'arquivado_r2'].includes(item)).length +
        ' PDFs validados', inconclusive + ' consultas inconclusivas', failures.length ? 'falhas: ' + failures.join(' | ') : '');
    }
  } finally {
    await releasePidLock(lock, lockFile);
  }
}

async function waitForPortal(options) {
  const cooldown = await readJson(rateFile());
  const resumeAt = Date.parse(cooldown?.resumeAt);
  if (resumeAt > Date.now()) {
    const label = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }).format(resumeAt);
    const message = 'SIGPub pausado por HTTP 429. Proxima tentativa a partir de ' + label + ' (Brasilia).';
    if (!options.waitOnLimit) throw Error(message);
    console.log(message);
    while (resumeAt > Date.now()) await wait(Math.min(60_000, resumeAt - Date.now()));
  }
}

async function main() {
  const options = args();
  for (;;) {
    await waitForPortal(options);
    blockedHosts.clear();
    const settled = await Promise.allSettled(options.states.map((state) => collectState(state, options)));
    const rejected = settled.flatMap((result, index) => result.status === 'rejected'
      ? [{ state: options.states[index], error: result.reason.message }] : []);
    for (const { state, error } of rejected) console.error(state, error);
    if (!rejected.length) return;
    if (!options.waitOnLimit || !rejected.some(({ error }) => error.includes('HTTP 429'))) {
      process.exitCode = 1;
      return;
    }
  }
}

if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
module.exports = { sources, request, readJson, saveJson, savePdf, distinguishArchives, workRoot };
