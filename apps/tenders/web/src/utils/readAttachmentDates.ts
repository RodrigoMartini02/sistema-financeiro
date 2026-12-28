import type { DocumentDatesReading } from './documentDates';

/**
 * As datas do arquivo, lidas no navegador; a leitura (pdf.js e OCR) só carrega quando alguém anexa um arquivo. `expires`
 * falso: o documento não vence e só a emissão é procurada.
 */
export async function readAttachmentDates(file: File, signal: AbortSignal, expires: boolean): Promise<DocumentDatesReading> {
  try {
    const { readDocumentFile } = await import('./documentReader');
    return await readDocumentFile(file, signal, expires);
  } catch (error) {
    if (signal.aborted) throw error;
    return { warning: 'Não foi possível ler o arquivo. Confira as datas manualmente.' };
  }
}
