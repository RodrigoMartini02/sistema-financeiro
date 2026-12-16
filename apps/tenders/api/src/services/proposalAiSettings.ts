import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { eq, isNotNull } from 'drizzle-orm';
import type { TendersDb } from '../collector/database';
import { tenderProposalAiSettings as settings } from '../db/schema';
import { RequestInputError } from '../utils/requestInput';
import { PROPOSAL_PROVIDERS, type ProposalAiSettings, type ProposalProvider } from './proposalAnalysisTypes';

function encryptionKey(value: string | undefined) {
  return value && /^[A-Za-z0-9+/]{43}=$/.test(value) ? Buffer.from(value, 'base64') : null;
}

function associatedData(accountId: number, provider: ProposalProvider) {
  return Buffer.from(`proposal-ai:v1:${accountId}:${provider}`);
}

export function sealProposalKey(key: Buffer, accountId: number, provider: ProposalProvider, apiKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(associatedData(accountId, provider));
  const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

export function openProposalKey(key: Buffer, accountId: number, provider: ProposalProvider, sealed: string) {
  const bytes = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(associatedData(accountId, provider));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

function primaryKey() {
  const key = encryptionKey(process.env['TENDERS_PROPOSAL_AI_ENCRYPTION_KEY']);
  if (!key) throw new RequestInputError('A integração de IA ainda não está disponível neste ambiente.', 503);
  return key;
}

export async function getProposalAiSettings(db: TendersDb, accountId: number): Promise<ProposalAiSettings> {
  if (!encryptionKey(process.env['TENDERS_PROPOSAL_AI_ENCRYPTION_KEY'])) {
    return { available: false, configured: [], preferred: null };
  }
  const [row] = await db.select({
    openai: isNotNull(settings.openai),
    anthropic: isNotNull(settings.anthropic),
    preferred: settings.preferred,
  }).from(settings).where(eq(settings.accountId, accountId));
  const configured = PROPOSAL_PROVIDERS.filter((provider) => row?.[provider]);
  return { available: true, configured, preferred: row?.preferred && configured.includes(row.preferred)
    ? row.preferred : configured[0] ?? null };
}

export async function setProposalAiKey(db: TendersDb, accountId: number, provider: ProposalProvider, apiKey: string | null) {
  const encrypted = apiKey === null ? null : sealProposalKey(primaryKey(), accountId, provider, apiKey);
  const changes = { [provider]: encrypted };
  await db.insert(settings).values({ accountId, ...changes })
    .onConflictDoUpdate({ target: settings.accountId, set: changes });
  return getProposalAiSettings(db, accountId);
}

export async function setPreferredProposalProvider(db: TendersDb, accountId: number, provider: ProposalProvider) {
  const availability = await getProposalAiSettings(db, accountId);
  if (!availability.configured.includes(provider)) {
    throw new RequestInputError('Cadastre a chave desse provedor antes de selecioná-lo.');
  }
  await db.update(settings).set({ preferred: provider }).where(eq(settings.accountId, accountId));
  return getProposalAiSettings(db, accountId);
}

export async function getProposalAiKey(db: TendersDb, accountId: number, provider: ProposalProvider) {
  const current = primaryKey();
  const [row] = await db.select({ sealed: settings[provider] }).from(settings).where(eq(settings.accountId, accountId));
  if (!row?.sealed) throw new RequestInputError('Cadastre a chave desse provedor nas Configurações.', 409);
  try {
    return openProposalKey(current, accountId, provider, row.sealed);
  } catch {
    const previous = encryptionKey(process.env['TENDERS_PROPOSAL_AI_PREVIOUS_ENCRYPTION_KEY']);
    if (previous) {
      try {
        return openProposalKey(previous, accountId, provider, row.sealed);
      } catch {
        throw new RequestInputError('A chave cadastrada precisa ser substituída nas Configurações.', 409);
      }
    }
    throw new RequestInputError('A chave cadastrada precisa ser substituída nas Configurações.', 409);
  }
}
