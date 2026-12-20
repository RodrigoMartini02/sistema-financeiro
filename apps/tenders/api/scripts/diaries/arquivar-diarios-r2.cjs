'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const { setTimeout: wait } = require('node:timers/promises');
const { acquirePidLock, releasePidLock } = require('./pidLock.cjs');

const prefix = 'producao/diarios-oficiais/originais/v1';
// Dependências (cliente S3) da API ao lado; credenciais do R2 nas variáveis de ambiente do coletor.
const defaultApi = path.resolve(__dirname, '..', '..');

async function readJson(file) {
  try {
    return JSON.parse((await fsp.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function validName(file, extension) {
  return typeof file === 'string' &&
    /^[a-z0-9][a-z0-9._-]*$/i.test(file) &&
    file.toLowerCase().endsWith('.' + extension);
}

async function inventory(root) {
  const candidates = [];
  const ambiguous = [];
  const sources = await readJson(path.join(root, 'fontes-por-uf.json'));
  for (const folder of await fsp.readdir(root, { withFileTypes: true })) {
    if (!folder.isDirectory() || folder.isSymbolicLink()) continue;
    const directory = path.join(root, folder.name);
    if (/^dom-sc-20\d{2}-(0[1-9]|1[0-2])$/.test(folder.name)) {
      const manifest = await readJson(path.join(directory, 'manifesto.json'));
      const manifests = new Map((Array.isArray(manifest) ? manifest : []).map((row) => [row.file, row]));
      const progress = path.join(directory, 'progresso');
      const entries = await fsp.readdir(progress).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const name of entries.filter((name) => /^[a-f0-9-]{36}\.json$/i.test(name))) {
        const row = await readJson(path.join(progress, name));
        if (row?.file) manifests.set(row.file, row);
      }
      for (const row of manifests.values()) {
        if (row.status !== 'validado' || !validName(row.file, 'zip') ||
            !/^[a-f0-9]{64}$/i.test(row.sha256 ?? '') ||
            !Number.isInteger(row.publications) || row.publications !== row.expected) continue;
        candidates.push({
          file: path.join(directory, row.file),
          kind: 'zip', expectedSha: row.sha256.toLowerCase(), sourceUrl: row.url,
        });
      }
    } else {
      const sigpub = /^sigpub-([a-z]{2})-20\d{2}$/.exec(folder.name);
      const regional = /^diario-([a-z]{2})-20\d{2}$/.exec(folder.name);
      const supported = regional && sources?.[regional[1].toUpperCase()]?.motor === 'regional';
      if (!supported && !(sigpub && sources?.[sigpub[1].toUpperCase()]?.motor === 'sigpub')) continue;
      const progress = path.join(directory, 'progresso');
      const grouped = new Map();
      const names = await fsp.readdir(progress).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const name of names.filter((file) => /^20\d{2}-\d{2}(?:-\d{2})?\.json$/.test(file))) {
        const entry = await readJson(path.join(progress, name));
        const results = entry?.listed ? [entry.listed] : Object.values(entry?.results ?? {});
        for (const row of results.flatMap((data) => data.editions ?? [])) {
          if (!validName(row.archive?.file, 'pdf')) continue;
          const file = path.join(directory, 'edicoes', row.archive.file);
          if (!grouped.has(file)) grouped.set(file, []);
          grouped.get(file).push(row);
        }
      }
      for (const [file, group] of grouped) {
        const links = new Set(group.map((row) => row.url));
        if (links.size > 1) { ambiguous.push(path.relative(root, file)); continue; }
        const entry = group.find((row) =>
          ['validado', 'arquivado_r2'].includes(row.archive.status) &&
          Number.isSafeInteger(row.archive.bytes) && row.archive.bytes > 0 &&
          typeof row.url === 'string' && row.url.startsWith('https://'));
        if (entry) {
          candidates.push({ file, kind: 'pdf', expectedSize: entry.archive.bytes, sourceUrl: entry.url });
        }
      }
    }
  }
  return { candidates, ambiguous };
}

async function digest(stream) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), bytes };
}

const resolved = (file) => process.platform === 'win32' ? file.toLowerCase() : file;
function sameFile(before, after) {
  return ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every((name) => before[name] === after[name]);
}

async function inspectFile(root, candidate) {
  const stat = await fsp.lstat(candidate.file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw Error('O caminho não é um arquivo local regular.');
  const actual = await fsp.realpath(candidate.file);
  if (resolved(actual) !== resolved(path.resolve(candidate.file)) ||
      !resolved(actual).startsWith(resolved(root + path.sep))) throw Error('Caminho fora da pasta de trabalho.');
  if (stat.size < 12 || (candidate.expectedSize && stat.size !== candidate.expectedSize)) {
    throw Error('O tamanho local diverge do manifesto.');
  }
  const handle = await fsp.open(candidate.file, 'r');
  try {
    if (!sameFile(stat, await handle.stat())) throw Error('O arquivo foi substituído antes da validação.');
    const header = Buffer.alloc(5);
    await handle.read(header, 0, header.length, 0);
    if (candidate.kind === 'zip' && header.subarray(0, 4).toString('hex') !== '504b0304') {
      throw Error('Cabeçalho ZIP inválido.');
    }
    if (candidate.kind === 'pdf') {
      const tail = Buffer.alloc(Math.min(8192, stat.size));
      await handle.read(tail, 0, tail.length, stat.size - tail.length);
      if (header.toString() !== '%PDF-' || !tail.includes('%%EOF')) throw Error('PDF incompleto ou inválido.');
    }
  } finally { await handle.close(); }

  const measured = await digest(fs.createReadStream(candidate.file));
  if (measured.bytes !== stat.size || (candidate.expectedSha && measured.sha256 !== candidate.expectedSha)) {
    throw Error('O SHA-256 local diverge do manifesto.');
  }
  if (!sameFile(stat, await fsp.lstat(candidate.file))) throw Error('O arquivo mudou durante a leitura.');
  return { stat, ...measured };
}

function options() {
  const args = process.argv.slice(2);
  const result = { apply: false, release: false, smallest: false, follow: false, maxFiles: Infinity, workers: 2, api: defaultApi };
  while (args.length) {
    const option = args.shift();
    if (option === '--apply') result.apply = true;
    else if (option === '--delete-local') result.release = true;
    else if (option === '--smallest') result.smallest = true;
    else if (option === '--follow') result.follow = true;
    else if (option === '--max-files') result.maxFiles = Number(args.shift());
    else if (option === '--workers') result.workers = Number(args.shift());
    else if (option === '--kind') result.kind = args.shift() ?? '';
    else if (option === '--api-dir') result.api = args.shift() ?? '';
    else throw Error('Opção desconhecida: ' + option);
  }
  if ((result.release || result.follow) && !result.apply) throw Error('Use --apply para enviar arquivos e habilitar a operação pedida.');
  if (!(result.maxFiles > 0) || (result.maxFiles !== Infinity && !Number.isInteger(result.maxFiles)) ||
      !Number.isInteger(result.workers) || result.workers < 1 || result.workers > 3 ||
      (result.kind !== undefined && !['pdf', 'zip'].includes(result.kind)) || !result.api) {
    throw Error('Parâmetros inválidos. Use --workers 1 a 3, --max-files N e --kind pdf|zip.');
  }
  return result;
}

function makeStorage(api) {
  const load = createRequire(path.join(path.resolve(api), 'package.json'));
  const { S3Client, PutObjectCommand, GetObjectCommand } = load('@aws-sdk/client-s3');
  const env = process.env;
  const value = (primary, legacy) => env[primary]?.trim() || env[legacy]?.trim();
  const endpoint = new URL(value('R2_ENDPOINT', 'TENDERS_ARCHIVE_ENDPOINT'));
  if (endpoint.protocol !== 'https:' || !endpoint.hostname.endsWith('.r2.cloudflarestorage.com') ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
    throw Error('Endpoint R2 inválido.');
  }
  const Bucket = value('R2_BUCKET', 'TENDERS_ARCHIVE_BUCKET');
  const accessKeyId = value('R2_ACCESS_KEY_ID', 'TENDERS_ARCHIVE_ACCESS_KEY_ID');
  const secretAccessKey = value('R2_SECRET_ACCESS_KEY', 'TENDERS_ARCHIVE_SECRET_ACCESS_KEY');
  if (!Bucket || !accessKeyId || !secretAccessKey) throw Error('Configuração R2 incompleta.');

  const client = new S3Client({
    region: 'auto', endpoint: endpoint.origin, forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return {
    async put(candidate, checksum, Key) {
      const body = fs.createReadStream(candidate.file);
      try {
        await client.send(new PutObjectCommand({
          Bucket, Key, Body: body, ContentLength: checksum.bytes,
          ContentType: candidate.kind === 'pdf' ? 'application/pdf' : 'application/zip',
          IfNoneMatch: '*', Metadata: { sha256: checksum.sha256 },
        }), { abortSignal: AbortSignal.timeout(300_000) });
        return true;
      } catch (error) {
        if (error.$metadata?.httpStatusCode === 412) return false;
        throw error;
      } finally { body.destroy(); }
    },
    async verify(Key) {
      const data = await client.send(new GetObjectCommand({ Bucket, Key }), {
        abortSignal: AbortSignal.timeout(300_000),
      });
      if (!data.Body) throw Error('O objeto no R2 retornou sem conteúdo.');
      return digest(data.Body);
    },
    close() { client.destroy(); },
  };
}

async function archiveFile(root, candidate, storage, release) {
  const checked = await inspectFile(root, candidate);
  const relative = path.relative(root, candidate.file).split(path.sep).join('/');
  const key = prefix + '/' + path.posix.dirname(relative) + '/' + checked.sha256 + '/' + path.basename(candidate.file);
  const uploaded = await storage.put(candidate, checked, key);
  const stored = await storage.verify(key);
  if (stored.sha256 !== checked.sha256 || stored.bytes !== checked.bytes) {
    throw Error('O conteúdo no R2 diverge do arquivo local. A cópia local foi preservada.');
  }

  const receipt = {
    status: 'arquivado_r2', file: path.basename(candidate.file), key, sha256: checked.sha256,
    bytes: checked.bytes, sourceUrl: candidate.sourceUrl, verifiedAt: new Date().toISOString(),
  };
  const receiptPath = candidate.file + '.r2.json';
  const temporary = receiptPath + '.partial';
  await fsp.writeFile(temporary, JSON.stringify(receipt, null, 2) + '\n', 'utf8');
  await fsp.rename(temporary, receiptPath);
  if (release) {
    const current = await fsp.lstat(candidate.file);
    if (!current.isFile() || current.isSymbolicLink() || !sameFile(checked.stat, current)) {
      throw Error('O arquivo local mudou antes da remoção; cópia local preservada.');
    }
    await fsp.unlink(candidate.file);
  }
  return { uploaded, receipt, released: release };
}

async function available(candidates) {
  const existing = [];
  let archived = 0;
  let missing = 0;
  for (const candidate of candidates) {
    const stat = await fsp.lstat(candidate.file).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (stat) { existing.push({ candidate, bytes: stat.size }); continue; }
    const receipt = await readJson(candidate.file + '.r2.json');
    if (receipt?.status === 'arquivado_r2') archived++;
    else missing++;
  }
  return { existing, archived, missing };
}

async function main() {
  const opt = options();
  const workDir = process.env.DIARY_WORK_DIR?.trim();
  if (!workDir) throw Error('Defina DIARY_WORK_DIR com a pasta de trabalho dos diários.');
  const root = await fsp.realpath(workDir);
  const lockFile = path.join(root, 'arquivar-diarios-r2.pid');
  let lock;
  let storage;
  let stopping = false;
  const stop = () => { stopping = true; };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let attempted = 0;
  const retryAt = new Map();
  try {
    if (opt.apply) {
      lock = await acquirePidLock(lockFile);
      storage = makeStorage(opt.api);
    }
    do {
      const { candidates, ambiguous } = await inventory(root);
      const selected = opt.kind ? candidates.filter((item) => item.kind === opt.kind) : candidates;
      const { existing, archived, missing } = await available(selected);
      existing.sort((left, right) => opt.smallest ? left.bytes - right.bytes : right.bytes - left.bytes);
      const now = Date.now();
      const batch = existing.filter(({ candidate }) => (retryAt.get(candidate.file) ?? 0) <= now)
        .slice(0, opt.maxFiles - attempted);
      const remainingBytes = existing.reduce((sum, item) => sum + item.bytes, 0);
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(), event: 'inventario', local: existing.length, bytes: remainingBytes,
        archived, missing, ambiguous: ambiguous.length, batch: batch.length, apply: opt.apply, release: opt.release,
      }));
      if (!opt.apply) return;

      const queue = batch.values();
      let consecutiveFailures = 0;
      let failures = 0;
      const work = async () => {
        for (const { candidate } of queue) {
          if (stopping || (opt.follow ? consecutiveFailures : failures) >= 3) break;
          attempted++;
          const relative = path.relative(root, candidate.file);
          try {
            const done = await archiveFile(root, candidate, storage, opt.release);
            if (consecutiveFailures < 3) consecutiveFailures = 0;
            retryAt.delete(candidate.file);
            console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'confirmado', file: relative,
              bytes: done.receipt.bytes, key: done.receipt.key, uploaded: done.uploaded, removed: done.released }));
          } catch (error) {
            failures++;
            consecutiveFailures++;
            if (opt.follow) retryAt.set(candidate.file, Date.now() + 300_000);
            if (!opt.follow || Number.isFinite(opt.maxFiles)) process.exitCode = 1;
            console.error(JSON.stringify({ timestamp: new Date().toISOString(), event: 'falha', file: relative,
              code: error.Code ?? error.code ?? error.name, message: String(error.message).slice(0, 180) }));
          }
        }
      };
      await Promise.all(Array.from({ length: opt.workers }, work));
      if (!opt.follow || stopping || attempted >= opt.maxFiles) break;
      if (batch.length > 0 && consecutiveFailures === 0) continue;
      for (let seconds = 0; seconds < (consecutiveFailures >= 3 ? 180 : 60) && !stopping; seconds++) await wait(1000);
    } while (!stopping);
  } finally {
    storage?.close();
    if (lock) {
      await releasePidLock(lock, lockFile);
    }
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(error.code ?? error.name, error.message); process.exitCode = 1; });
}
module.exports = { inventory, inspectFile, archiveFile };
