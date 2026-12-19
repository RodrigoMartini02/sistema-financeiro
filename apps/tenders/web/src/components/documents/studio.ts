import type {
  StudioPayload,
  StudioSettings,
  StudioWriting,
  StudioPaper,
  EditorNode,
} from '../../../../api/src/services/documentInput';
import { fetchTenderDownload, tendersRequest, tendersSummaryRequest } from '../../services/tendersApi';
import { readFileAsDataUrl } from '../../utils/vault';
import type { DocumentPage } from '../../types';
export type { StudioPayload, StudioSettings, StudioWriting, StudioPaper, EditorNode };
export type Piece = StudioPaper['pieces'][number];
export type Summary = {
  id: string;
  revision: number;
  title: string;
  kind: StudioPayload['kind'];
  final: boolean;
  documentType?: string | null;
  customType?: string | null;
  documentId?: number | null;
  noticeId?: number | null;
  updatedAt?: string;
};
export type Item = Summary & { payload: StudioPayload };
export const path = '/document-studio';
export const settingsId = '00000000-0000-4000-8000-000000000001';
export const emptySettings: StudioSettings = { kind: 'settings', fields: [], defaultId: 'company' };
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir a operação.');

/** Lista o estúdio página a página; `destination` filtra os modelos pela página do tipo (ex.: só os de orçamento). */
export async function listItems(signal: AbortSignal, history?: string, kind?: Summary['kind'], destination?: DocumentPage) {
  const items: Summary[] = [];
  for (let page = 0; ; page++) {
    const part = await tendersSummaryRequest<Summary[]>(
      path + '?page=' + page + (kind ? '&kind=' + kind : '') + (history ? '&history=' + history : '')
        + (destination ? '&destination=' + destination : ''),
      signal,
    );
    items.push(...part);
    if (part.length < (kind ? 20 : 100)) return items;
  }
}
export function openItem(id: string, revision?: number) {
  return tendersRequest<Item>(path + '/' + id + (revision ? '?revision=' + revision : ''));
}
export function saveItem(item: Item, pdf?: string) {
  const { revision, title, payload } = item;
  return tendersSummaryRequest<Summary>(path + '/' + item.id, undefined, 60000, {
    method: 'PUT',
    body: JSON.stringify({ revision, title, payload, pdf }),
  });
}
export function fresh(title: string, payload: StudioPayload): Item {
  return {
    id: crypto.randomUUID(),
    title: title.slice(0, 150),
    revision: 0,
    kind: payload.kind,
    payload,
    final: false,
  };
}
export const defaultLayout: StudioWriting['layout'] = {
  top: 30,
  bottom: 20,
  left: 30,
  right: 20,
  spacing: 1.5,
  after: 6,
  safety: 3,
  institutional: true,
};
export function newWriting(kind: StudioWriting['kind'], letterheadId: string, body?: EditorNode): StudioWriting {
  return {
    kind,
    body: body ?? { type: 'doc', content: [{ type: 'paragraph' }] },
    letterheadId,
    layout: { ...defaultLayout },
    values: {},
    noticeId: null,
    proposalId: null,
    representativeId: null,
    partnerId: null,
  };
}
export function newPiece(type: Piece['type'], changes: Partial<Piece> = {}): Piece {
  return {
    id: crypto.randomUUID(),
    type,
    text: '',
    x: 20,
    y: 20,
    width: 90,
    height: 12,
    align: 'left',
    bold: false,
    fontSize: 11,
    color: '#123e52',
    opacity: 1,
    pages: 'all',
    ...changes,
  };
}
export function companyPaper(logo: boolean): StudioPaper {
  const start = logo ? 51 : 20;
  return {
    numbers: true,
    watermark: '',
    pieces: [
      ...(logo ? [newPiece('image', { image: 'logo', x: 20, y: 8, width: 26, height: 23 })] : []),
      newPiece('text', {
        text: '{{company.name}}',
        x: start,
        y: 10,
        width: 190 - start,
        height: 13,
        bold: true,
        fontSize: 14,
      }),
      newPiece('text', { text: 'CNPJ {{company.cnpj}}', x: start, y: 24, width: 190 - start, height: 7, fontSize: 9 }),
      newPiece('line', { y: 34, width: 170, height: 0.7, color: '#087987' }),
      newPiece('line', { y: 269, width: 170, height: 0.4, color: '#087987' }),
      newPiece('text', { text: '{{company.address}}', y: 272, width: 170, height: 9, fontSize: 8, align: 'center' }),
      newPiece('text', { text: '{{company.contact}}', y: 282, width: 170, height: 7, fontSize: 8, align: 'center' }),
    ],
  };
}
export const noPaper: StudioPaper = { numbers: false, watermark: '', pieces: [] };
export const imageKey = (account: number, hash: string) => ['studio-image', account, hash] as const;
export const readImage = async (hash: string) => {
  const { blob, filename } = await fetchTenderDownload(path + '/images/' + hash);
  return readFileAsDataUrl(new File([blob], filename, { type: blob.type }));
};
export async function addImage(file: File) {
  if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2097152)
    throw Error('Escolha um PNG ou JPG de até 2 MB.');
  const bitmap = await createImageBitmap(file);
  const pixels = bitmap.width * bitmap.height;
  bitmap.close();
  if (pixels > 16000000) throw Error('Reduza a imagem para até 16 megapixels.');
  const image = await readFileAsDataUrl(file);
  const result = await tendersRequest<{ hash: string }>(path + '/images', {
    method: 'POST',
    body: JSON.stringify({ image }),
  });
  return result.hash;
}
