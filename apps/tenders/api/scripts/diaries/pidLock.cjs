'use strict';
// Trava de execução dos coletores de diários: um arquivo com o número do processo.
// Se o processo da trava já não existe (desligamento, queda, encerramento forçado), a trava é
// assumida; se ele ainda existe, a execução é recusada. Um número reaproveitado pelo Windows
// faz a trava parecer viva: aí a execução é recusada, nunca duplicada.

const fsp = require('node:fs/promises');

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: o processo existe, só não pode receber sinal deste usuário.
    return error.code === 'EPERM';
  }
}

async function readLockPid(file) {
  const text = await fsp.readFile(file, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (text === null) return null;
  const pid = Number.parseInt(text.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

/** Cria a trava ou assume a de um processo que já terminou. Devolve o arquivo aberto. */
async function acquirePidLock(file) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const lock = await fsp.open(file, 'wx');
      await lock.writeFile(String(process.pid));
      return lock;
    } catch (error) {
      if (error.code !== 'EEXIST' || attempt > 0) throw error;
    }
    const pid = await readLockPid(file);
    if (pid !== null && pid !== 0 && processIsAlive(pid)) {
      const error = new Error(`Já em execução (pid ${pid}): ${file}`);
      error.code = 'LOCKED';
      throw error;
    }
    // Trava órfã (ou ilegível): remove e tenta criar de novo; com wx, só um processo vence.
    await fsp.unlink(file).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function releasePidLock(lock, file) {
  await lock.close();
  await fsp.unlink(file).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
}

module.exports = { acquirePidLock, releasePidLock, processIsAlive };
