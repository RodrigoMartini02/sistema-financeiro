import type { CertificateDates } from './certificateDates';

export async function readAttachmentDates(
  file: File, type: string, companyCnpj: string | null | undefined, signal: AbortSignal,
): Promise<CertificateDates> {
  const timeout = AbortSignal.timeout(45_000);
  try {
    const { readDocumentFile } = await import('./certificateReader');
    return await readDocumentFile(file, type, companyCnpj, AbortSignal.any([signal, timeout]));
  } catch (error) {
    if (signal.aborted) throw error;
    return { warning: timeout.aborted ? 'A leitura excedeu o tempo disponível. Confira as datas no arquivo.'
      : 'Não foi possível ler o arquivo. Confira as datas manualmente.' };
  }
}
