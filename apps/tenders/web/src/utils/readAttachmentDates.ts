import type { CertificateDates } from './certificateDates';

export async function readAttachmentDates(
  file: File, type: string, companyCnpj: string | null | undefined, signal: AbortSignal,
): Promise<CertificateDates> {
  try {
    const { readDocumentFile } = await import('./certificateReader');
    return await readDocumentFile(file, type, companyCnpj, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return { warning: 'Não foi possível ler o arquivo. Confira as datas manualmente.' };
  }
}
