import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import type { TendersDb } from '../collector/database';
import { accounts, type CnaeEntry } from '../db/identity';
import { RequestInputError } from '../utils/requestInput';
import {
  CompanyLookupUnavailableError,
  CompanyNotFoundError,
  type CompanyLookup,
  type CompanyLookupSource,
} from './companyLookup';
import type { CompanyUpdateInput } from './companyInput';
import { toBrasiliaIso } from './dates';

// Perfil da empresa (item 1C): os dados cadastrais da conta, que é a própria empresa. O titular edita razão social,
// nome fantasia, abertura, porte, tipo jurídico, endereço, telefone e e-mail; situação cadastral, natureza jurídica e
// CNAEs são fatos da Receita, gravados só pela consulta do CNPJ da conta.

const COMPANY_NOT_FOUND_MESSAGE = 'Empresa não encontrada';
const NO_DOCUMENT_MESSAGE = 'Esta conta não tem CNPJ cadastrado.';
const LOOKUP_NOT_FOUND_MESSAGE = 'Não encontramos esse CNPJ na consulta cadastral. Confira o CNPJ ou preencha os dados à mão.';
const LOOKUP_UNAVAILABLE_MESSAGE =
  'A consulta de CNPJ não está disponível agora. Tente de novo em instantes ou preencha os dados à mão.';
/** contas.nome: varchar(100). */
const MAX_ACCOUNT_NAME_LENGTH = 100;
const COMPANY_PREVIEW_AUDIENCE = 'licitacoes:company-lookup-preview';
const COMPANY_PREVIEW_SECONDS = 5 * 60;
const MAX_REVISION_LENGTH = 384 * 1024;
const STALE_PREVIEW_MESSAGE = 'Os dados da consulta mudaram ou expiraram. Consulte novamente antes de aplicar as alterações.';

/** O perfil como a API devolve. Texto vazio é `null`; o CNPJ vem só com os dígitos e não se edita aqui. */
export interface CompanyProfileView {
  accountId: number;
  document: string | null;
  legalName: string | null;
  tradeName: string | null;
  /** AAAA-MM-DD. */
  openingDate: string | null;
  /** Códigos das listas do módulo (`COMPANY_SIZES` e `LEGAL_TYPES`). */
  size: string | null;
  legalType: string | null;
  /** Fatos da Receita, só leitura. */
  legalNature: { code: string | null; description: string | null } | null;
  registrationStatus: { code: string; since: string | null } | null;
  mainCnae: CnaeEntry | null;
  secondaryCnaes: CnaeEntry[];
  zipCode: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
  /** Quando a consulta gravou os dados pela última vez (ISO de Brasília); nulo se nunca consultou. */
  lookedUpAt: string | null;
}

const profileColumns = {
  accountId: accounts.id,
  document: accounts.document,
  name: accounts.name,
  legalName: accounts.legalName,
  tradeName: accounts.tradeName,
  openingDate: accounts.openingDate,
  size: accounts.size,
  legalType: accounts.legalType,
  legalNatureCode: accounts.legalNatureCode,
  legalNature: accounts.legalNature,
  registrationStatus: accounts.registrationStatus,
  registrationStatusDate: accounts.registrationStatusDate,
  mainCnaeCode: accounts.mainCnaeCode,
  mainCnaeDescription: accounts.mainCnaeDescription,
  secondaryCnaes: accounts.secondaryCnaes,
  zipCode: accounts.zipCode,
  street: accounts.street,
  streetNumber: accounts.streetNumber,
  complement: accounts.complement,
  district: accounts.district,
  city: accounts.city,
  state: accounts.state,
  phone: accounts.phone,
  contactEmail: accounts.contactEmail,
  lookedUpAt: accounts.lookedUpAt,
};

function profileQuery(db: TendersDb, accountId: number) {
  return db.select(profileColumns).from(accounts).where(eq(accounts.id, accountId)).limit(1);
}

type ProfileRow = Awaited<ReturnType<typeof profileQuery>>[number];

function toProfileView(row: ProfileRow): CompanyProfileView {
  const hasNature = row.legalNatureCode !== null || row.legalNature !== null;
  return {
    accountId: row.accountId,
    document: row.document,
    legalName: row.legalName,
    tradeName: row.tradeName,
    openingDate: row.openingDate,
    size: row.size,
    legalType: row.legalType,
    legalNature: hasNature ? { code: row.legalNatureCode, description: row.legalNature } : null,
    registrationStatus: row.registrationStatus === null ? null : { code: row.registrationStatus, since: row.registrationStatusDate },
    mainCnae: row.mainCnaeCode === null ? null : { code: row.mainCnaeCode, description: row.mainCnaeDescription ?? '' },
    secondaryCnaes: Array.isArray(row.secondaryCnaes) ? row.secondaryCnaes : [],
    zipCode: row.zipCode,
    street: row.street,
    number: row.streetNumber,
    complement: row.complement,
    district: row.district,
    city: row.city,
    state: row.state,
    phone: row.phone,
    email: row.contactEmail,
    lookedUpAt: toBrasiliaIso(row.lookedUpAt),
  };
}

async function readProfileRow(db: TendersDb, accountId: number): Promise<ProfileRow> {
  const [row] = await profileQuery(db, accountId);
  if (!row) {
    throw new RequestInputError(COMPANY_NOT_FOUND_MESSAGE, 404);
  }
  return row;
}

export async function readCompanyProfile(db: TendersDb, accountId: number): Promise<CompanyProfileView> {
  return toProfileView(await readProfileRow(db, accountId));
}

type AccountColumns = Partial<typeof accounts.$inferInsert>;

export const COMPANY_LOOKUP_GROUPS = ['identity', 'address', 'contact'] as const;
type LookupGroup = (typeof COMPANY_LOOKUP_GROUPS)[number];

export interface CompanyLookupSelection {
  revision: string;
  groups: LookupGroup[];
}

export function readCompanyLookupSelection(body: unknown): CompanyLookupSelection | undefined {
  if (body === undefined || (body !== null && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0)) {
    return undefined;
  }
  const { revision, groups } = (body ?? {}) as Record<string, unknown>;
  if (typeof revision !== 'string' || revision.length === 0 || revision.length > MAX_REVISION_LENGTH || !Array.isArray(groups)
    || groups.length > COMPANY_LOOKUP_GROUPS.length || groups.some((group: unknown) => !COMPANY_LOOKUP_GROUPS.includes(group as LookupGroup))) {
    throw new RequestInputError('Selecione os grupos de dados da consulta.');
  }
  return { revision, groups: groups as LookupGroup[] };
}

/** O nome da conta (o que o app mostra) é o nome fantasia ou, sem ele, a razão social. */
function accountDisplayName(legalName: string | null, tradeName: string | null, fallback: string): string {
  return (tradeName ?? legalName ?? fallback).slice(0, MAX_ACCOUNT_NAME_LENGTH);
}

/** Edição do titular: só o que veio no pedido muda. Recalcula o nome da conta quando a razão social ou o fantasia mudam. */
export async function updateCompanyProfile(
  db: TendersDb,
  accountId: number,
  input: CompanyUpdateInput,
): Promise<CompanyProfileView> {
  const current = await readProfileRow(db, accountId);

  const columns: AccountColumns = {};
  if (input.legalName !== undefined) columns.legalName = input.legalName;
  if (input.tradeName !== undefined) columns.tradeName = input.tradeName;
  if (input.openingDate !== undefined) columns.openingDate = input.openingDate;
  if (input.size !== undefined) columns.size = input.size;
  if (input.legalType !== undefined) columns.legalType = input.legalType;
  if (input.zipCode !== undefined) columns.zipCode = input.zipCode;
  if (input.street !== undefined) columns.street = input.street;
  if (input.number !== undefined) columns.streetNumber = input.number;
  if (input.complement !== undefined) columns.complement = input.complement;
  if (input.district !== undefined) columns.district = input.district;
  if (input.city !== undefined) columns.city = input.city;
  if (input.state !== undefined) columns.state = input.state;
  if (input.phone !== undefined) columns.phone = input.phone;
  if (input.email !== undefined) columns.contactEmail = input.email;

  if (input.legalName !== undefined || input.tradeName !== undefined) {
    columns.name = accountDisplayName(
      input.legalName ?? current.legalName,
      input.tradeName !== undefined ? input.tradeName : current.tradeName,
      current.name ?? '',
    );
  }

  await db.update(accounts).set(columns).where(eq(accounts.id, accountId));
  return readCompanyProfile(db, accountId);
}

/**
 * O que a consulta grava. Nunca apaga: o que a fonte não informou (`null`) fica como está. A lista de CNAEs
 * secundários é a exceção, porque lista vazia da fonte é um fato ("sem CNAE secundário"), e `null` é "não veio".
 */
const editableLookupColumns = {
  identity: ['legalName', 'tradeName', 'openingDate', 'size', 'legalType'],
  address: ['zipCode', 'street', 'streetNumber', 'complement', 'district', 'city', 'state'],
  contact: ['phone', 'contactEmail'],
} as const satisfies Record<LookupGroup, readonly (keyof AccountColumns)[]>;

export function lookupColumns(lookup: CompanyLookup, groups: readonly LookupGroup[] = COMPANY_LOOKUP_GROUPS) {
  const columns: Partial<ProfileRow> = { legalName: lookup.legalName };
  if (lookup.tradeName !== null) columns.tradeName = lookup.tradeName;
  if (lookup.openingDate !== null) columns.openingDate = lookup.openingDate;
  if (lookup.size !== null) columns.size = lookup.size;
  if (lookup.legalType !== null) columns.legalType = lookup.legalType;
  if (lookup.legalNatureCode !== null) columns.legalNatureCode = lookup.legalNatureCode;
  if (lookup.legalNature !== null) columns.legalNature = lookup.legalNature;
  if (lookup.registrationStatus !== null) columns.registrationStatus = lookup.registrationStatus;
  if (lookup.registrationStatusDate !== null) columns.registrationStatusDate = lookup.registrationStatusDate;
  if (lookup.mainCnae !== null) {
    columns.mainCnaeCode = lookup.mainCnae.code;
    columns.mainCnaeDescription = lookup.mainCnae.description;
  }
  if (lookup.secondaryCnaes !== null) columns.secondaryCnaes = lookup.secondaryCnaes;
  if (lookup.zipCode !== null) columns.zipCode = lookup.zipCode;
  if (lookup.street !== null) columns.street = lookup.street;
  if (lookup.number !== null) columns.streetNumber = lookup.number;
  if (lookup.complement !== null) columns.complement = lookup.complement;
  if (lookup.district !== null) columns.district = lookup.district;
  if (lookup.city !== null) columns.city = lookup.city;
  if (lookup.state !== null) columns.state = lookup.state;
  if (lookup.phone !== null) columns.phone = lookup.phone;
  if (lookup.email !== null) columns.contactEmail = lookup.email;
  for (const group of COMPANY_LOOKUP_GROUPS) {
    if (!groups.includes(group)) {
      for (const column of editableLookupColumns[group]) delete columns[column];
    }
  }
  return columns;
}

async function lookupOwnCompany(current: ProfileRow, source: CompanyLookupSource): Promise<CompanyLookup> {
  if (!current.document) {
    throw new RequestInputError(NO_DOCUMENT_MESSAGE);
  }

  try {
    return await source.lookup(current.document);
  } catch (error) {
    if (error instanceof CompanyNotFoundError) {
      throw new RequestInputError(LOOKUP_NOT_FOUND_MESSAGE, 422);
    }
    if (error instanceof CompanyLookupUnavailableError) {
      console.error('Company lookup unavailable:', { accountId: current.accountId, reason: error.message });
      throw new RequestInputError(LOOKUP_UNAVAILABLE_MESSAGE, 503);
    }
    throw error;
  }
}

function profileRevision(current: ProfileRow): string {
  return createHash('sha256').update(JSON.stringify(current)).digest('hex');
}

export async function previewCompanyLookup(
  db: TendersDb, accountId: number, source: CompanyLookupSource, now: Date, secret: string,
) {
  const current = await readProfileRow(db, accountId);
  const lookup = await lookupOwnCompany(current, source);
  const revision = jwt.sign({
    accountId,
    profileRevision: profileRevision(current),
    lookup,
    iat: Math.floor(now.getTime() / 1000),
  }, secret, { algorithm: 'HS256', audience: COMPANY_PREVIEW_AUDIENCE, expiresIn: COMPANY_PREVIEW_SECONDS });
  return {
    company: toProfileView({ ...current, ...lookupColumns(lookup) }),
    revision,
  };
}

/** Consulta e grava o CNPJ no fluxo antigo que envia o pedido sem revisão. */
export async function applyCompanyLookup(
  db: TendersDb, accountId: number, source: CompanyLookupSource, now: Date,
): Promise<CompanyProfileView> {
  const before = await readProfileRow(db, accountId);
  const lookup = await lookupOwnCompany(before, source);
  return saveCompanyLookup(db, accountId, lookup, now, { document: before.document });
}

/** Aplica o resultado conferido. A revisão é específica da conta, tem prazo curto e expira quando o cadastro muda. */
export async function applyCompanyLookupPreview(
  db: TendersDb, accountId: number, now: Date, selection: CompanyLookupSelection, secret: string,
): Promise<CompanyProfileView> {
  let preview: string | jwt.JwtPayload;
  try {
    preview = jwt.verify(selection.revision, secret, {
      algorithms: ['HS256'], audience: COMPANY_PREVIEW_AUDIENCE, clockTimestamp: Math.floor(now.getTime() / 1000),
    });
  } catch (error) {
    if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    throw new RequestInputError(STALE_PREVIEW_MESSAGE, 409);
  }
  if (typeof preview === 'string' || preview['accountId'] !== accountId || typeof preview['profileRevision'] !== 'string'
    || !preview['lookup'] || typeof preview['lookup'] !== 'object') {
    throw new RequestInputError(STALE_PREVIEW_MESSAGE, 409);
  }
  return saveCompanyLookup(db, accountId, preview['lookup'] as CompanyLookup, now, { revision: preview['profileRevision'] }, selection.groups);
}

async function saveCompanyLookup(
  db: TendersDb, accountId: number, lookup: CompanyLookup, now: Date,
  expected: { document: string | null } | { revision: string }, groups?: readonly LookupGroup[],
): Promise<CompanyProfileView> {
  return db.transaction(async (tx) => {
    const [current] = await profileQuery(tx, accountId).for('update');
    if (!current) throw new RequestInputError(COMPANY_NOT_FOUND_MESSAGE, 404);
    const changed = 'revision' in expected ? profileRevision(current) !== expected.revision : current.document !== expected.document;
    if (changed) {
      throw new RequestInputError(STALE_PREVIEW_MESSAGE, 409);
    }

    const columns = lookupColumns(lookup, groups);
    if (columns.legalName !== undefined || columns.tradeName !== undefined) {
      columns.name = accountDisplayName(columns.legalName ?? current.legalName, columns.tradeName ?? current.tradeName, current.name);
    }
    columns.lookedUpAt = now.toISOString();
    await tx.update(accounts).set(columns).where(eq(accounts.id, accountId));
    return readCompanyProfile(tx, accountId);
  });
}
