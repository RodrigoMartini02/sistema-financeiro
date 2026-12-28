import { isValidCpf, onlyDigits } from '@ui/utils/brazilDocuments';
import {
  DEFAULT_DOCUMENT_VALIDITY_DAYS, DOCUMENT_GROUP_NAMES, SYSTEM_DOCUMENT_TYPES, documentExpiryRule, isAccountingDocument,
  isPersonalDocument, type DocumentExpiryRule,
} from '../../../api/src/domains';
import type {
  DocumentOwner,
  DocumentStatus,
  DocumentTypeInfo,
  NewVaultDocument,
  NewVaultPerson,
  VaultDocument,
  VaultDocumentChanges,
  VaultPerson,
} from '../types';
import { addDaysToIsoDate, isValidIsoDate } from './dates';
import type { DocumentDatesReading } from './documentDates';

// Agrupamento, formulários e validação de documentos e de pessoas.


// --- Limites (os da API) ------------------------------------------------------------------------------------------------

/** Arquivo de até 10 MB. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_PERSON_NAME_LENGTH = 120;
export const MAX_PERSON_EMAIL_LENGTH = 255;
export const MAX_PERSON_PHONE_LENGTH = 20;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// --- Situação e validade ------------------------------------------------------------------------------------------------

export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  VALID: 'Válido',
  EXPIRING: 'Vencendo',
  EXPIRED: 'Vencido',
};

/** Os tons do selo (`Pill`): verde, âmbar e vermelho. */
export const DOCUMENT_STATUS_TONES: Record<DocumentStatus, 'success' | 'warning' | 'danger'> = {
  VALID: 'success',
  EXPIRING: 'warning',
  EXPIRED: 'danger',
};

/** Faltando até 5 dias (inclusive), o documento está "vencendo" (a mesma regra da API, services/documentStatus.ts). */
export const DOCUMENT_WARNING_DAYS = 5;

/**
 * A situação na data de referência, para o que ainda não veio da API (anexo pendente). O dia do vencimento ainda vale; sem
 * vencimento, o documento é sempre válido.
 */
export function documentStandingOn(validUntil: string | null, today: string): Pick<VaultDocument, 'status' | 'daysToExpire'> {
  if (!validUntil) return { status: 'VALID', daysToExpire: null };
  const day = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  const daysToExpire = Math.round((day(validUntil) - day(today)) / 86_400_000);
  const status = daysToExpire < 0 ? 'EXPIRED' : daysToExpire <= DOCUMENT_WARNING_DAYS ? 'EXPIRING' : 'VALID';
  return { status, daysToExpire };
}

/**
 * O contador ao lado da situação: os dias até o vencimento, contados dia a dia; depois de vencer, há quantos dias venceu.
 * O próprio dia do vencimento ainda vale ("vence hoje").
 */
export function documentCountdownLabel(daysToExpire: number): string {
  if (daysToExpire === 0) return 'vence hoje';
  if (daysToExpire > 0) return daysToExpire === 1 ? 'vence em 1 dia' : `vence em ${daysToExpire} dias`;
  const overdue = -daysToExpire;
  return overdue === 1 ? 'vencido há 1 dia' : `vencido há ${overdue} dias`;
}

/** "340 KB", "1,5 MB". */
export function fileSizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

// --- Catálogo de tipos --------------------------------------------------------------------------------------------------

export function findDocumentTypeInfo(types: readonly DocumentTypeInfo[] | undefined, id: string): DocumentTypeInfo | undefined {
  return types?.find((type) => type.id === id);
}

/** O nome do tipo; com o catálogo ainda carregando ou um código que saiu dele, o próprio código. */
export function documentTypeName(types: readonly DocumentTypeInfo[] | undefined, id: string): string {
  return findDocumentTypeInfo(types, id)?.name ?? id;
}

/** O título do documento: o nome do tipo; o nome do arquivo fica para a linha de detalhe. */
export function documentTitle(document: Pick<VaultDocument, 'type'>, types: readonly DocumentTypeInfo[] | undefined): string {
  return documentTypeName(types, document.type);
}

/** Os tipos que podem receber um arquivo anexado: os ativos das três abas (o Orçamento é emitido só no Comercial). */
export function attachableTypes(types: readonly DocumentTypeInfo[] | undefined): DocumentTypeInfo[] {
  return (types ?? []).filter((type) => !type.archived && type.page !== 'orcamento');
}

/** Os tipos da empresa ou os de pessoa (grupo Pessoais) que podem receber um arquivo, na ordem do catálogo. */
export function typesOfOwner(types: readonly DocumentTypeInfo[] | undefined, owner: DocumentOwner): DocumentTypeInfo[] {
  return attachableTypes(types).filter((type) => isPersonalDocument(type) === (owner === 'PESSOA'));
}

/** Os grupos na ordem das telas; os documentos de pessoa (PESSOAIS) aparecem junto com os da empresa. */
const GROUP_ORDER: Readonly<Record<DocumentTypeInfo['group'], number>> = { EMPRESA: 0, PESSOAIS: 0, CERTIDOES: 1, CONTABEIS: 2 };
const SYSTEM_ORDER = new Map(SYSTEM_DOCUMENT_TYPES.map((type, index) => [type.id, index]));

/** A ordem dos tipos nas telas: o grupo, os tipos padrão na ordem da lista do sistema e, depois, os da conta pelo nome. */
export function compareDocumentTypes(a: DocumentTypeInfo, b: DocumentTypeInfo): number {
  const order = (type: DocumentTypeInfo) => (type.system ? SYSTEM_ORDER.get(type.id) : undefined) ?? SYSTEM_ORDER.size;
  return GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || order(a) - order(b) || a.name.localeCompare(b.name, 'pt-BR');
}

// --- Agrupamento, resumo e filtro ---------------------------------------------------------------------------------------

/** Um documento vigente com os anteriores do mesmo tipo (e da mesma pessoa), que foram substituídos por ele. */
export interface DocumentEntry {
  document: VaultDocument;
  /** Do mais recente ao mais antigo; só os tipos em que o novo substitui o anterior têm histórico. */
  history: VaultDocument[];
}

/**
 * Os documentos vigentes na ordem do catálogo (o vigente de cada tipo, ou todos nos tipos que convivem), cada um com o seu
 * histórico. A API já diz o que é vigente e devolve cada grupo do mais recente ao mais antigo; aqui só se junta e se ordena.
 */
export function buildDocumentEntries(documents: readonly VaultDocument[], types: readonly DocumentTypeInfo[] | undefined): DocumentEntry[] {
  const groupOf = (document: VaultDocument) => `${document.originNoticeId ?? ''}:${document.type}:${document.personId ?? ''}`;
  const history = new Map<string, VaultDocument[]>();
  for (const document of documents) {
    if (!document.current) history.set(groupOf(document), [...(history.get(groupOf(document)) ?? []), document]);
  }
  const typeOrder = new Map((types ?? []).map((type, index) => [type.id, index]));
  const orderOf = (document: VaultDocument) => typeOrder.get(document.type) ?? Number.MAX_SAFE_INTEGER;
  return documents
    .filter((document) => document.current)
    .map((document) => ({ document, history: history.get(groupOf(document)) ?? [] }))
    .sort((a, b) => orderOf(a.document) - orderOf(b.document));
}

/** Os documentos da empresa: os que não têm pessoa. */
export function companyDocuments(documents: readonly VaultDocument[] | undefined): VaultDocument[] {
  return (documents ?? []).filter((document) => document.personId === null);
}

/** Grupo do documento cujo tipo saiu do catálogo da conta. */
const UNCLASSIFIED = 'A classificar';

/** O nome do grupo na tela: documento de pessoa aparece em Empresa e tipo fora do catálogo fica para classificar. */
export function documentCategory(type: DocumentTypeInfo | undefined, document?: Pick<VaultDocument, 'personId'>): string {
  if (document?.personId != null || isPersonalDocument(type)) return DOCUMENT_GROUP_NAMES.EMPRESA;
  return type ? DOCUMENT_GROUP_NAMES[type.group] : UNCLASSIFIED;
}

/**
 * Os grupos com alguma linha no acervo de habilitação, na ordem das telas, para o filtro da barra: os dos documentos
 * vigentes e os dos tipos ativos, que têm linha mesmo sem arquivo.
 */
export function qualificationCategories(
  documents: readonly VaultDocument[] | undefined, types: readonly DocumentTypeInfo[] | undefined,
): string[] {
  const categories = new Set<string>();
  for (const document of documents ?? []) {
    const type = findDocumentTypeInfo(types, document.type);
    if (document.current && (!type || type.page === 'habilitacao')) categories.add(documentCategory(type, document));
  }
  for (const type of types ?? []) {
    if (type.page === 'habilitacao' && !type.archived) categories.add(documentCategory(type));
  }
  const { EMPRESA, CERTIDOES, CONTABEIS } = DOCUMENT_GROUP_NAMES;
  return [EMPRESA, CERTIDOES, CONTABEIS, UNCLASSIFIED].filter((name) => categories.has(name));
}

// --- Arquivo ------------------------------------------------------------------------------------------------------------

/** O que a validação precisa do arquivo escolhido (o `File` do navegador serve). */
export interface PickedFile {
  name: string;
  size: number;
  type: string;
}

const MIME_BY_EXTENSION: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const ACCEPTED_MIME_TYPES = new Set(Object.values(MIME_BY_EXTENSION));

/** O atributo `accept` do campo de arquivo. */
export const DOCUMENT_FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
export const FILE_TYPE_MESSAGE = 'Envie um arquivo PDF, JPG ou PNG';
export const FILE_SIZE_MESSAGE = 'O arquivo deve ter no máximo 10 MB';

/** O tipo do arquivo: o que o navegador informou e, sem ele, o que a extensão diz; fora de PDF, JPG e PNG, null. */
export function documentFileMimeType(file: Pick<PickedFile, 'name' | 'type'>): string | null {
  if (ACCEPTED_MIME_TYPES.has(file.type)) return file.type;
  if (file.type !== '') return null;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[extension] ?? null;
}

/** Mensagem de erro do arquivo escolhido (tipo e tamanho); sem problema, null. A API confere de novo pelo conteúdo. */
export function validateDocumentFile(file: PickedFile): string | null {
  if (documentFileMimeType(file) === null) return FILE_TYPE_MESSAGE;
  if (file.size === 0) return 'O arquivo está vazio';
  if (file.size > MAX_DOCUMENT_BYTES) return FILE_SIZE_MESSAGE;
  return null;
}

/**
 * Lê o arquivo como data URL, com o tipo certo no prefixo (o do arquivo ou, se o navegador não informou, o da extensão), que
 * é o que a API espera e confere contra o conteúdo.
 */
export function readFileAsDataUrl(file: File): Promise<string> {
  const mime = documentFileMimeType(file);
  return new Promise((resolve, reject) => {
    if (mime === null) {
      reject(new Error(FILE_TYPE_MESSAGE));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(`data:${mime};base64,${result.slice(result.indexOf(',') + 1)}`);
    };
    reader.readAsDataURL(file);
  });
}

// --- Formulário de documento --------------------------------------------------------------------------------------------

/** Campos do formulário de documento: tudo texto, como nos campos da tela. */
export interface DocumentFormValues {
  /** Código do tipo (o de pessoa ou o da empresa, conforme o formulário). */
  type: string;
  /** Id da pessoa, como texto; vazio fora dos documentos de pessoa. */
  personId: string;
  /** AAAA-MM-DD, ou '' enquanto não preenchida (obrigatória para guardar). */
  issuedOn: string;
  /** AAAA-MM-DD, ou '' sem vencimento; o tipo diz se é obrigatório (`documentExpiryRule`). */
  validUntil: string;
  accountingYear?: number | null;
}

export const EMPTY_DOCUMENT_FORM: DocumentFormValues = { type: '', personId: '', issuedOn: '', validUntil: '' };

export function documentFormFrom(document: VaultDocument): DocumentFormValues {
  return {
    type: document.type,
    personId: document.personId === null ? '' : String(document.personId),
    issuedOn: document.issuedOn,
    validUntil: document.validUntil ?? '',
    ...(document.accountingYear != null ? { accountingYear: document.accountingYear } : {}),
  };
}

export type DocumentFormField = keyof DocumentFormValues | 'file';
export type DocumentFormErrors = Partial<Record<DocumentFormField, string>>;

/** Nos tipos com vencimento obrigatório, a sugestão é a emissão mais 60 dias (a pessoa pode alterar). */
export function suggestedValidUntil(issuedOn: string): string {
  return isValidIsoDate(issuedOn) ? addDaysToIsoDate(issuedOn, DEFAULT_DOCUMENT_VALIDITY_DAYS) : '';
}

/**
 * Aplica as datas lidas do arquivo nos campos que a pessoa não mexeu. Sem vencimento lido, sugere emissão + 60 dias nos
 * tipos em que ele é obrigatório; no tipo que não vence, só a emissão conta. Pede conferência (o primeiro "Salvar" para)
 * quando a leitura avisou algo, quando as datas vieram de imagem, quando sugeriu o vencimento ou quando a leitura difere do
 * que já estava no formulário; datas fora de ordem não mudam nada.
 */
export function applyDocumentDateReading(
  values: DocumentFormValues,
  reading: DocumentDatesReading,
  edited: Readonly<Record<'issuedOn' | 'validUntil', boolean>>,
  expiry: DocumentExpiryRule,
): { values: DocumentFormValues; needsReview: boolean } {
  const issued = reading.issuedOn?.date;
  const validity = expiry === 'none' ? undefined : reading.validUntil?.date;
  const issuedOn = !values.issuedOn && !edited.issuedOn && issued ? issued : values.issuedOn;
  let validUntil = !values.validUntil && !edited.validUntil && validity ? validity : values.validUntil;
  const suggested = Boolean(expiry === 'required' && issuedOn && !validUntil && !edited.validUntil);
  if (suggested) validUntil = suggestedValidUntil(issuedOn);
  if (issuedOn && validUntil && issuedOn > validUntil) {
    return { values, needsReview: true };
  }
  return {
    values: { ...values, issuedOn, validUntil },
    needsReview: Boolean(reading.warning || reading.fromImage || suggested || (issued && issued !== issuedOn)
      || (validity && validity !== validUntil)),
  };
}

/**
 * Confere o formulário antes de enviar (a API confere de novo): o tipo, a pessoa (documentos de pessoa), o exercício
 * (contábeis), a emissão, o vencimento (nos tipos que o exigem) e o arquivo (obrigatório ao guardar; ao editar, só se
 * trocar).
 */
export function validateDocumentForm(
  values: DocumentFormValues,
  file: PickedFile | null,
  types: readonly DocumentTypeInfo[] | undefined,
  mode: 'create' | 'edit' | 'draft',
): DocumentFormErrors {
  const errors: DocumentFormErrors = {};
  const type = findDocumentTypeInfo(types, values.type);
  if (!type) {
    errors.type = 'Escolha o tipo de documento';
    return errors;
  }
  if (mode === 'create' && isPersonalDocument(type) && values.personId === '') {
    errors.personId = 'Escolha a pessoa do documento';
  }
  if (mode === 'create' && isAccountingDocument(type) && values.accountingYear == null) {
    errors.accountingYear = 'Informe o exercício contábil.';
  } else if (isAccountingDocument(type) && values.accountingYear != null
    && !(Number.isInteger(values.accountingYear) && values.accountingYear >= 1900 && values.accountingYear <= 2100)) {
    errors.accountingYear = 'Informe um exercício entre 1900 e 2100.';
  }
  if (!values.issuedOn) {
    errors.issuedOn = 'Informe a data de emissão';
  }
  const expiry = documentExpiryRule(type);
  if (expiry === 'required' && !values.validUntil) {
    errors.validUntil = 'Informe o vencimento do documento';
  }
  if (expiry !== 'none' && values.issuedOn !== '' && values.validUntil !== '' && values.issuedOn > values.validUntil) {
    errors.issuedOn = 'A emissão não pode ser depois do vencimento';
  }
  if (file) {
    const fileError = validateDocumentFile(file);
    if (fileError) errors.file = fileError;
  } else if (mode !== 'edit') {
    errors.file = 'Escolha o arquivo do documento';
  }
  return errors;
}

/** Corpo de guardar: a pessoa só vai nos documentos de pessoa e o vencimento, só quando há. */
export function buildNewDocument(
  values: DocumentFormValues,
  file: { name: string; data: string },
  types: readonly DocumentTypeInfo[] | undefined,
): NewVaultDocument {
  const type = findDocumentTypeInfo(types, values.type);
  return {
    type: values.type,
    ...(isPersonalDocument(type) && values.personId !== '' ? { personId: Number(values.personId) } : {}),
    issuedOn: values.issuedOn,
    ...(values.validUntil !== '' && documentExpiryRule(type) !== 'none' ? { validUntil: values.validUntil } : {}),
    ...(values.accountingYear != null ? { accountingYear: values.accountingYear } : {}),
    file,
  };
}

/** Corpo de editar: manda as duas datas (vencimento vazio limpa) e o arquivo só se foi trocado. */
export function buildDocumentChanges(values: DocumentFormValues, file: { name: string; data: string } | null): VaultDocumentChanges {
  return {
    issuedOn: values.issuedOn,
    validUntil: values.validUntil,
    ...(values.accountingYear !== undefined ? { accountingYear: values.accountingYear } : {}),
    ...(file ? { file } : {}),
  };
}

// --- Formulário de pessoa -----------------------------------------------------------------------------------------------

export interface PersonFormValues {
  name: string;
  /** Com a máscara do CPF. */
  cpf: string;
  /** Códigos dos papéis marcados. */
  roles: string[];
  email: string;
  phone: string;
}

export function personFormFrom(
  person: VaultPerson | undefined,
  formatDocument: (digits: string) => string,
  user?: { name: string; cpf: string; email: string; phone: string },
): PersonFormValues {
  return {
    name: person?.name || user?.name || '',
    cpf: formatDocument(user?.cpf || person?.cpf || ''),
    roles: person ? [...person.roles] : ['EQUIPE'],
    email: user?.email ?? person?.email ?? '',
    phone: person?.phone || user?.phone || '',
  };
}

export type PersonFormField = keyof PersonFormValues;
export type PersonFormErrors = Partial<Record<PersonFormField, string>>;

/** Confere o formulário antes de enviar (a API confere de novo): nome, CPF válido e o e-mail, se houver. */
export function validatePersonForm(values: PersonFormValues): PersonFormErrors {
  const errors: PersonFormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = 'Informe o nome da pessoa';
  else if (name.length > MAX_PERSON_NAME_LENGTH) errors.name = `Até ${MAX_PERSON_NAME_LENGTH} caracteres`;
  if (!isValidCpf(values.cpf)) errors.cpf = 'Informe um CPF válido';
  if (values.email.trim() !== '' && !EMAIL_PATTERN.test(values.email.trim())) errors.email = 'Informe um e-mail válido';
  return errors;
}

/**
 * Os papéis com a marcação Representante ligada ou desligada (task E). Os papéis de sócio (da Receita) ficam; sem nenhum
 * papel, a pessoa vai como Equipe, o valor interno que não aparece na ficha.
 */
export function withRepresentative(roles: readonly string[], representative: boolean): string[] {
  const kept = roles.filter((role) => role !== 'REPRESENTANTE' && role !== 'EQUIPE');
  const next = representative ? [...kept, 'REPRESENTANTE'] : kept;
  return next.length > 0 ? next : ['EQUIPE'];
}

function optionalText(value: string): string | undefined {
  const text = value.trim();
  return text === '' ? undefined : text;
}

/** Corpo do cadastro: o que ficou em branco não vai. */
export function buildNewPerson(values: PersonFormValues): NewVaultPerson {
  return {
    name: values.name.trim(),
    cpf: onlyDigits(values.cpf),
    roles: values.roles,
    email: optionalText(values.email),
    phone: optionalText(values.phone),
  };
}

/** Os papéis da pessoa por extenso, na ordem da lista padrão: "Sócio, Procurador". */
export function personRolesText(roleIds: readonly string[], roles: ReadonlyArray<{ id: string; name: string }> | undefined): string {
  const known = roles ?? [];
  const names = known.filter((role) => roleIds.includes(role.id)).map((role) => role.name);
  const unknown = roleIds.filter((id) => !known.some((role) => role.id === id));
  return [...names, ...unknown].join(', ');
}
