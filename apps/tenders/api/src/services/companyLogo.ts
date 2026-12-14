import type { ObjectStorage } from '../objectStorage';
import { RequestInputError } from '../utils/requestInput';
import { photoLink, readPhotoUpload } from './userPhoto';

const MAX_LOGO_BYTES = 500 * 1024;
const companyLogoKey = (accountId: number) => `empresas/${accountId}/logo`;

export async function readCompanyLogo(storage: ObjectStorage | null, accountId: number) {
  if (!storage?.signedGetUrl) return { available: false, url: null };
  const key = companyLogoKey(accountId);
  const exists = (await storage.listKeys(key)).includes(key);
  return { available: true, url: exists ? await photoLink(storage, key) : null };
}

export async function changeCompanyLogo(storage: ObjectStorage | null, accountId: number, body: unknown, remove = false) {
  if (!storage?.signedGetUrl) {
    throw new RequestInputError('O logotipo da empresa está indisponível agora.', 503);
  }
  const key = companyLogoKey(accountId);
  if (remove) {
    await storage.deleteObject(key);
    return { available: true, url: null };
  }

  const { bytes, contentType } = readPhotoUpload(body);
  if (bytes.byteLength > MAX_LOGO_BYTES || !['image/jpeg', 'image/png'].includes(contentType)) {
    throw new RequestInputError('Envie um logotipo JPG ou PNG de até 500 KB.');
  }
  await storage.putObject(key, bytes, contentType, { contentDisposition: 'inline', cacheControl: 'private, no-store' });
  return { available: true, url: await storage.signedGetUrl(key, 15 * 60) };
}
