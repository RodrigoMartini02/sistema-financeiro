import {
  findDocumentType, inDownloadSubject, isDeclaration, isPersonalDocument, type DocumentGroup, type DocumentTypeGroup, type DownloadSubject,
} from '../../../../api/src/domains';
import type { PreparationCommand, PreparationView } from '../../../../api/src/services/preparations';
import type { AnalyzedNotice, ProposalSource } from '../../../../api/src/services/proposalAnalysisTypes';
import type { DocumentTypeInfo } from '../../types';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';

// As linhas do de/para, sem React: o que a tela escreve em cada célula e o que ela manda para a API.

export type RequirementRow = PreparationView['rows'][number];
export type RequirementFile = PreparationView['files'][number];
/** Os campos que a pessoa preenche; "Não se aplica" fica no menu da linha. */
export type FormFields = Required<Omit<Extract<PreparationCommand, { action: 'edit' }>['fields'], 'scope'>>;

type WithoutRevision<Command> = Command extends unknown ? Omit<Command, 'revision'> : never;
/** O pedido de mudança; a revisão da lista entra na hora do envio. */
export type RequirementCommand = WithoutRevision<PreparationCommand>;

export const NOTICE_KIND_NAMES: Readonly<Record<AnalyzedNotice['kind'], string>> = {
  visit: 'Visita técnica',
  sample: 'Amostra',
  proof: 'Prova de conceito',
  'bid-bond': 'Garantia da proposta',
  'contract-bond': 'Garantia do contrato',
  rule: 'Regra geral',
};

/** Os arquivos da linha, na ordem em que ela os usa. */
export function filesOf({ ids }: RequirementRow, files: readonly RequirementFile[]): RequirementFile[] {
  return ids.flatMap((id) => files.find((file) => file.id === id) ?? []);
}

/** O que importa saber do arquivo: a assinatura, o exercício, até quando vale ou quando foi emitido. */
export function fileDetail(file: RequirementFile, type: DocumentTypeInfo | undefined): string {
  if (isDeclaration(type)) return file.signatureConfirmedAt ? 'assinatura registrada' : 'emitida em ' + formatIsoDate(file.issuedOn);
  if (file.accountingYear) return 'exercício ' + file.accountingYear;
  return file.validUntil ? 'vale até ' + formatIsoDate(file.validUntil) : 'emitido em ' + formatIsoDate(file.issuedOn);
}

/** "Ana, 28/12", no dia de Brasília. */
export function reviewText({ name, at }: NonNullable<RequirementRow['reviewed']>): string {
  const [, month, day] = getBrasiliaTodayIso(new Date(at)).split('-');
  return [name.split(' ')[0], day + '/' + month].filter(Boolean).join(', ');
}

const tidy = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).replace(/\.$/, '');

/** O que acompanha a exigência em letra menor: a condição, a forma, o que mais serve e para quem é. */
export function requirementDetails({ item, reasons }: RequirementRow): string {
  const { form, alternative, onlyFor } = item.source ?? {};
  return [
    item.condition,
    form,
    alternative && 'Aceita também: ' + alternative,
    onlyFor && !reasons.some((reason) => reason.includes(onlyFor)) && 'Só para: ' + onlyFor,
  ].filter((part): part is string => !!part).map(tidy).join(' · ');
}

/** O editor já com o edital, o tipo e o modelo da declaração; com um rascunho dela, ele mesmo. */
export function writeDeclarationLink({ item, draft }: RequirementRow, noticeId: number, sources: readonly ProposalSource[]): string {
  const search = new URLSearchParams({ aba: 'declaracoes', edital: String(noticeId) });
  if (draft) {
    search.set('editar', draft.id);
    return '/documentos?' + search;
  }
  search.set('novo', '1');
  search.set('exigencia', item.id);
  search.set('nome', item.label);
  if (item.type) search.set('tipo', item.type);
  if (item.officialModel) {
    search.set('oficial', item.officialModel);
    const source = sources.find(({ id }) => id === item.source?.evidence.source);
    if (source?.downloadId) search.set('arquivo', source.downloadId);
  }
  if (item.anonymous) search.set('anonimo', '1');
  return '/documentos?' + search;
}

/**
 * Os arquivos a ligar depois de anexar. A escolha automática acha o documento novo pelo tipo; ela não basta quando a
 * declaração foi feita para esta exigência, quando o documento é de uma pessoa ou quando já havia uma escolha manual.
 */
export function filesToLink({ item, ids }: RequirementRow, saved: number, type: DocumentTypeInfo | undefined): number[] | null {
  if (item.files.length) return [...ids, saved];
  return isDeclaration(type) || isPersonalDocument(type) ? [saved] : null;
}

/** Os campos do formulário, como estão na linha; sem linha, os de uma exigência nova nesta aba. */
export function formFields(row: RequirementRow | undefined, page: DocumentGroup): FormFields {
  const { label = '', type = null, reference = '', condition = '', notes = '', officialModel = '', maxAgeDays = null,
    fiscalYears = null, channel = 'file' } = row?.item ?? {};
  return { label, type, page: row?.page ?? page, reference, condition, notes, officialModel, maxAgeDays, fiscalYears, channel };
}

/** Só o que a pessoa mudou vai para a API: o que ela envia fica protegido da próxima leitura do edital. */
export function changedFields(before: FormFields, after: FormFields): Partial<FormFields> {
  return Object.fromEntries(Object.entries(after).filter(([field, value]) => value !== before[field as keyof FormFields]));
}

/** O que a janela de baixar diz de um assunto: o que vai no ZIP, o que falta e o que ninguém conferiu ainda. */
export function downloadSummary(
  subject: DownloadSubject, rows: readonly RequirementRow[], files: readonly RequirementFile[], types: readonly DocumentTypeInfo[] | undefined,
) {
  const listed = rows.filter((row) => row.group === 'main' && inDownloadSubject(subject, row.page, findDocumentType(types, row.item.type)));
  const ids = new Set(listed.flatMap(({ deliverable }) => deliverable));
  return {
    count: ids.size,
    bytes: files.reduce((total, { id, fileSize }) => total + (ids.has(id) ? fileSize : 0), 0),
    missing: listed.filter(({ signal }) => signal === 'missing'),
    check: listed.filter(({ signal }) => signal === 'check'),
    unreviewed: listed.filter(({ signal, reviewed }) => signal === 'ok' && !reviewed).length,
  };
}

/** O grupo mais provável de um documento de habilitação: o que se emite de novo de tempos em tempos é certidão. */
export function likelyGroup(name: string): DocumentTypeGroup {
  return /certid|certificad|licen[cç]|alvar[aá]|cadastr|inscri[cç]|registro/i.test(name) ? 'CERTIDOES' : 'EMPRESA';
}
