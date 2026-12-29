import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import type { TendersDb } from '../collector/database';
import {
  DOWNLOAD_SUBJECT_NAMES, findDocumentType, inDownloadSubject, isAccountingDocument, type DocumentTypeDefinition, type DownloadSubject,
} from '../domains';
import { errorLogDetails } from '../utils/errorLog';
import { RequestInputError } from '../utils/requestInput';
import type { Candidate, PreparationRow } from './preparationRules';
import { loadPreparation } from './preparations';
import { readVaultDocumentFile, type VaultActor, type VaultDeps } from './vaultDocuments';
import { writeZip, type ZipEntry } from './zipWriter';

// "Baixar documentos": um ZIP com os arquivos do de/para, numerados na ordem do edital. Os originais não mudam.

const MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const MAX_TITLE_LENGTH = 80;
const MAX_NUMBER_LENGTH = 24;
/** Um arquivo que atende muitos itens mostra os primeiros. */
const MAX_NUMBERS = 3;

const FOLDERS = { habilitacao: '1 - Habilitação/', declaracoes: '2 - Declarações/' } as const;
const EXTENSIONS: Readonly<Record<string, string>> = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

export interface DownloadEntry { documentId: number; name: string }
export interface Download { fileName: string; entries: DownloadEntry[] }

/** Um pedaço de nome que o Windows aceita, cortado no fim de uma palavra. */
function safeName(text: string, limit: number): string {
  const clean = text.normalize('NFC').replace(/[\\/]/g, '-').replace(/[\u0000-\u001f\u007f:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  const letters = [...clean];
  const short = letters.length > limit ? letters.slice(0, limit).join('').replace(/\s+\S*$/, '') : clean;
  return short.replace(/[\s.,;-]+$/, '');
}

/** "9.1.1 b", "8.2 e 8.4" ou "8.2, 8.4, 8.5 e mais 3". */
function itemNumbers(rows: readonly PreparationRow[]): string {
  const numbers = [...new Set(rows.map(({ item }) => safeName(item.reference || item.source?.annex || '', MAX_NUMBER_LENGTH)))].filter(Boolean);
  const hidden = numbers.length - MAX_NUMBERS;
  if (hidden > 0) return numbers.slice(0, MAX_NUMBERS).join(', ') + ' e mais ' + hidden;
  return [numbers.slice(0, -1).join(', '), numbers.at(-1)].filter(Boolean).join(' e ');
}

/**
 * Os arquivos do assunto, na ordem do edital, cada um uma vez só. Fica de fora o que não está na lista da aba, como o que não
 * se aplica e o que só vale depois de vencer.
 */
export function planDownload(rows: readonly PreparationRow[], subject: DownloadSubject, catalog: readonly DocumentTypeDefinition[]): DownloadEntry[] {
  const uses = new Map<number, { file: Candidate; rows: PreparationRow[] }>();
  for (const row of rows) {
    if (row.group !== 'main' || !inDownloadSubject(subject, row.page, findDocumentType(catalog, row.item.type))) continue;
    for (const file of row.deliverable) {
      const use = uses.get(file.id);
      if (use) use.rows.push(row);
      else uses.set(file.id, { file, rows: [row] });
    }
  }
  const positions = new Map<string, number>();
  const repeated = new Map<string, number>();
  const next = (counter: Map<string, number>, key: string) => {
    const value = (counter.get(key) ?? 0) + 1;
    counter.set(key, value);
    return value;
  };
  return [...uses.values()].map(({ file, rows: [first, ...others] }) => {
    const folder = subject === 'tudo' && first!.page !== 'proposta' ? FOLDERS[first!.page] : '';
    const type = findDocumentType(catalog, file.type);
    const sameLabel = others.every(({ item }) => item.label === first!.item.label);
    const title = [safeName(sameLabel ? first!.item.label : type?.name ?? first!.item.label, MAX_TITLE_LENGTH),
      isAccountingDocument(type) && file.accountingYear].filter(Boolean).join(' ');
    const name = [itemNumbers([first!, ...others]), title].filter(Boolean).join(' - ');
    const copy = next(repeated, folder + name);
    const position = String(next(positions, folder)).padStart(2, '0');
    return { documentId: file.id, name: folder + position + ' - ' + name + (copy > 1 ? ` (${copy})` : '') + (EXTENSIONS[file.fileType] ?? '') };
  });
}

/** O que vai no ZIP. O que impede o download é dito aqui: depois de começar o envio, não dá mais para responder com uma mensagem. */
export async function readDownload(db: TendersDb, actor: VaultActor, noticeId: number, subject: DownloadSubject): Promise<Download> {
  const { rows, catalog, number } = await loadPreparation(db, actor, noticeId, false);
  const entries = planDownload(rows, subject, catalog);
  if (!entries.length) throw new RequestInputError('Ainda não há arquivo para baixar.', 404);
  const sizes = new Map(rows.flatMap(({ files }) => files.map(({ id, fileSize }) => [id, fileSize] as const)));
  if (entries.reduce((total, { documentId }) => total + (sizes.get(documentId) ?? 0), 0) > MAX_DOWNLOAD_BYTES) {
    throw new RequestInputError('Os arquivos passam de 300 MB juntos. Baixe por assunto.', 413);
  }
  const title = subject === 'tudo' ? 'Documentos' : DOWNLOAD_SUBJECT_NAMES[subject];
  return { fileName: safeName([title, number].filter(Boolean).join(' '), MAX_TITLE_LENGTH) + '.zip', entries };
}

/** A pessoa cancelou ou fechou a tela no meio: não é falha do sistema. */
const clientLeft = (error: unknown) => error instanceof Error
  && (error.name === 'AbortError' || (error as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE');

/** Envia o ZIP, um arquivo por vez. Cada arquivo passa pela conferência de conta do cofre. */
export async function sendDownload(res: Response, deps: VaultDeps, actor: VaultActor, { fileName, entries }: Download): Promise<void> {
  const closed = new AbortController();
  const stop = () => {
    if (!res.writableFinished) closed.abort();
  };
  res.once('close', stop);
  const limit = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  const signal = AbortSignal.any([closed.signal, limit]);
  const read = async ({ documentId, name }: DownloadEntry): Promise<ZipEntry> =>
    ({ name, bytes: (await readVaultDocumentFile(deps, actor, documentId, signal)).bytes });
  try {
    // O primeiro é lido antes do cabeçalho: com o armazenamento fora do ar, a resposta ainda é a mensagem.
    const opening = await read(entries[0]!);
    const contents = async function* () {
      yield opening;
      for (const entry of entries.slice(1)) yield read(entry);
    };
    res.attachment(fileName);
    res.set({ 'Content-Type': 'application/zip', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
    await pipeline(Readable.from(writeZip(contents(), deps.now())), res, { signal });
  } catch (error) {
    if (!res.headersSent && !res.destroyed) throw error;
    // Com o envio no meio, resta cortar a conexão: o navegador acusa a falha em vez de guardar um ZIP pela metade.
    if (limit.aborted || !clientLeft(error)) {
      console.error('Preparation download interrupted:', { userId: actor.userId, ...errorLogDetails(error) });
    }
    if (!res.destroyed) res.destroy();
  } finally {
    res.off('close', stop);
  }
}
