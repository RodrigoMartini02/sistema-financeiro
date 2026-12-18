import { z } from 'zod/v4';
import type { ObjectStorage } from '../objectStorage';

export const DIARY_ORIGINALS = 'diarios-oficiais/originais/v1/';
export const DIARY_WORK = 'diarios-oficiais/incorporacao/v1/';
const pdfKey = /^((diario|sigpub)-([a-z]{2})-(20\d{2}))\/edicoes\/([a-f0-9]{64})\/(20\d\d-\d{2}-\d{2})[-\w.]*\.pdf$/i;
const zipKey = /^(dom-sc-(20\d{2})-(?:0[1-9]|1[0-2]))\/([a-f0-9]{64})\/dom-sc-publicacoes-(20\d{2}-\d{2}-\d{2})[-\w.]*\.zip$/i;
const day = z.iso.date();

export function diaryArchiveOf(key: string) {
  if (!key.startsWith(DIARY_ORIGINALS) || key.length > 380) return null;
  const relative = key.slice(DIARY_ORIGINALS.length);
  const pdf = pdfKey.exec(relative);
  if (pdf && day.safeParse(pdf[6]).success && pdf[6]?.startsWith(pdf[4]!)) {
    return { key, partition: pdf[1]!, publisher: pdf[2]!.toLowerCase(), state: pdf[3]!.toUpperCase(),
      sha256: pdf[5]!, date: pdf[6]!, format: 'pdf' as const };
  }
  const zip = zipKey.exec(relative);
  if (zip && day.safeParse(zip[4]).success && zip[1]?.endsWith(zip[4]!.slice(0, 7))) {
    return { key, partition: zip[1]!, publisher: 'dom-sc', state: 'SC', sha256: zip[3]!, date: zip[4]!, format: 'zip' as const };
  }
  return null;
}

export type DiaryArchive = NonNullable<ReturnType<typeof diaryArchiveOf>>;

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const label = z.string().trim().min(1).max(160);
export const storedOfficialFileSchema = z.object({
  digest, name: label, typeName: label.optional(), contentType: z.string().regex(/^[\w.+-]+\/[\w.+-]+$/),
  bytes: z.number().int().positive(), sourceUrl: z.url({ protocol: /^https$/ }).optional(),
  archiveKey: z.string().max(380).optional(), page: z.number().int().positive().optional(),
}).refine(({ archiveKey, digest: sha, contentType }) => {
  if (!archiveKey) return true;
  const archive = diaryArchiveOf(archiveKey);
  return archive?.format === 'pdf' && archive.sha256 === sha && contentType === 'application/pdf';
}, 'O arquivo oficial não corresponde ao original arquivado.');

export type StoredOfficialFile = z.infer<typeof storedOfficialFileSchema>;

const noticeFileKey = (noticeId: number) => `${DIARY_WORK}editais/${noticeId}.json`;
const noticeFilesSchema = z.object({ version: z.literal(1), files: z.array(storedOfficialFileSchema) });

export async function readDiaryNoticeFiles(storage: Pick<ObjectStorage, 'getObject'>, noticeId: number): Promise<StoredOfficialFile[]> {
  const data = await storage.getObject(noticeFileKey(noticeId), AbortSignal.timeout(2500));
  return data === null ? [] : noticeFilesSchema.parse(JSON.parse(Buffer.from(data).toString('utf8'))).files;
}

/** The notices collector lock protects this read, merge and publication. */
export async function publishDiaryNoticeFiles(storage: ObjectStorage, noticeId: number, additions: StoredOfficialFile[]) {
  const files = new Map((await readDiaryNoticeFiles(storage, noticeId)).map((file) => [file.digest, file]));
  const before = files.size;
  for (const file of additions) if (!files.has(file.digest)) files.set(file.digest, file);
  if (before === files.size) return;
  const entry = noticeFilesSchema.parse({ version: 1, files: [...files.values()] });
  await storage.putObject(noticeFileKey(noticeId), Buffer.from(JSON.stringify(entry)), 'application/json', { cacheControl: 'private, no-store' });
}
