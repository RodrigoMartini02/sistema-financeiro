import { open } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { TenderContractRow } from './contractMapping';
import { brasiliaDate, isValidCalendarDate } from './dates';
import { mapDomScContract } from './domScRecord';
import { municipalPncpContractNumber, mapMunicipalContract, parseMunicipalWindow } from './municipalSources';
import { ingestMunicipalRecords, matchesMunicipalIdentity, normalizedContractNumber } from './municipalRecordIngest';
import { payloadHash } from './mapping';
import { COLLECTOR_LOCK_KEYS } from './repository';
import { RunContractStore, requireStorage } from './runContractStore';
import { withCollectionRun, type CollectorContext, type RunTally } from './runs';
import type { ContractStoreWriter } from '../contractStore/writer';
import {
  MunicipalActKind, MunicipalValueBasis, municipalImportSchema, readMunicipalCatalog,
  type MunicipalFileInput, type MunicipalRecordInput,
} from '../contractStore/municipalRecords';
import { readPncpContractDocuments, readPncpOriginDocuments } from '../services/contractDocuments';
import { isOfficialDocumentUrl } from '../services/officialDocuments';
import { readMunicipalDocuments } from '../services/municipalDocuments';
import { pncpAppReference } from './pncpAppReferences';
import { PNCP_CONTRACT_TERMS, PncpRequestError, type PncpContractKey } from './pncpClient';
import { readTceMaPublicContract, tceMaCompanyDocument, tceMaPublicContractId, tceMaPublicDocument } from './tceMaSource';
import { readTceRsContractEvidence, tceRsDetailLink } from './tceRsSource';
import { CANONICAL_PNCP_ORIGIN } from '../pncpEndpoints';

const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const REFRESH_BATCH = 8;
const REFRESH_TIME_MS = 120_000;
const DAY_MS = 86_400_000;
const PNCP_CONTRACT = /^(\d{14})-2-(\d+)\/(\d{4})$/;

/**
 * A consulta de termos esgotou as tentativas porque a API principal do PNCP está fora (conexão recusada, tempo
 * esgotado, 5xx ou 429). Depois dela, os outros contratos da mesma revisão pulam as consultas ao PNCP: cairiam do
 * mesmo jeito, com a trava de contratos ocupada. Prazo da revisão esgotado não conta.
 */
export function isPncpTermsOutage(error: unknown): boolean {
  if (!(error instanceof PncpRequestError) || error.details.endpoint !== PNCP_CONTRACT_TERMS || error.details.deadline) return false;
  const status = error.details.status;
  return status === undefined || status >= 500 || status === 429;
}
const PNCP_ORIGIN = /^(\d{14})-1-(\d+)\/(\d{4})$/;

function pncpKey(key: string | null, pattern: RegExp): PncpContractKey | null {
  const match = key && pattern.exec(key);
  return match && Number(match[2]) > 0 ? { agencyCnpj: match[1]!, year: Number(match[3]), sequence: Number(match[2]) } : null;
}

function identityOf(row: TenderContractRow) {
  return {
    contractKey: row.pncpControlNumber, supplierCnpj: row.supplierDocument, agencyCnpj: row.agencyCnpj,
    contractNumber: row.contractNumber, year: row.contractYear, sphere: row.governmentSphere,
  };
}

async function readImport(file: string) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(MAX_INPUT_BYTES + 1);
    let length = 0;
    for (;;) {
      const result = await handle.read(buffer, length, buffer.length - length, null);
      if (!result.bytesRead) break;
      length += result.bytesRead;
      if (length > MAX_INPUT_BYTES) throw new Error('O lote municipal excede o limite de 8 MB.');
    }
    return municipalImportSchema.parse(JSON.parse(buffer.subarray(0, length).toString('utf8').replace(/^\uFEFF/, '')));
  } finally {
    await handle.close();
  }
}

export async function runMunicipalRecordsImport(context: CollectorContext, file: string, maxMinutes: number) {
  const absolute = resolve(file);
  const { records: inputs } = await readImport(absolute);
  const storage = requireStorage(context);
  return withCollectionRun(context, 'MANUAL', COLLECTOR_LOCK_KEYS.contracts, async (tally, archive, runId) => {
    const deadlineAt = Date.now() + maxMinutes * 60_000;
    const store = await RunContractStore.open(context, tally, runId, brasiliaDate(context.now()));
    try {
      const current = await readMunicipalCatalog(storage);
      const previousChecks = new Map(current.records.map((record) => [record.contractKey, record.checkedAt]));
      const keys = inputs.map(({ contractKey }) => contractKey);
      const direct = new Map((await store.writer.readMunicipalEvidenceTargets({ keys })).map((row) => [row.contractKey, row]));
      const accepted: MunicipalRecordInput[] = [];
      const newRows: TenderContractRow[] = [];
      for (const { municipalSource, domSc, ...input } of inputs) {
        if (Date.now() >= deadlineAt) {
          tally.incomplete = true;
          break;
        }
        let key = input.contractKey;
        let identity = direct.get(key);
        let newRow: TenderContractRow | null = null;
        if (domSc || (!identity && municipalSource)) {
          const window = municipalSource && parseMunicipalWindow(municipalSource.window);
          const row = domSc ? mapDomScContract(domSc, input)
            : window && municipalSource ? mapMunicipalContract(window, municipalSource.row) : null;
          if (!row && domSc) {
            tally.addDetailCount('municipalUnmatchedRecords', 1);
            tally.incomplete = true;
            continue;
          }
          if (row && matchesMunicipalIdentity(input, identityOf(row))) {
            const explicitControl = domSc?.officialControlNumber
              ?? (window && municipalSource ? municipalPncpContractNumber(window.source, municipalSource.row) : null);
            const ambiguous = new Set<string>();
            const matches = await store.writer.findMunicipalContractMatches([{
              row, officialControlNumber: explicitControl,
            }], domSc ? { ambiguous, includeMunicipal: true } : undefined);
            const official = matches.get(key);
            if (official) {
              key = official;
              [identity] = await store.writer.readMunicipalEvidenceTargets({ keys: [key] });
            } else if (domSc && (explicitControl || ambiguous.has(key))) {
              tally.addDetailCount('municipalUnmatchedRecords', 1);
              tally.incomplete = true;
              continue;
            } else {
              newRow = row;
            }
          }
        }
        const canonical = { ...input, contractKey: key };
        const resolved = identity ?? (newRow ? identityOf(newRow) : undefined);
        if (!resolved || !matchesMunicipalIdentity(canonical, resolved)) {
          tally.addDetailCount('municipalUnmatchedRecords', 1);
          tally.incomplete = true;
          continue;
        }
        if (newRow) newRows.push(newRow);
        accepted.push({
          ...canonical,
          agencyCnpj: resolved.agencyCnpj ?? undefined,
          contractNumber: canonical.contractNumber ?? resolved.contractNumber ?? undefined,
          checkedAt: canonical.checkedAt ?? previousChecks.get(key) ?? new Date().toISOString(),
        });
      }
      const changed = await store.writer.upsert(newRows);
      tally.newCount += changed.insertedCount;
      tally.updatedCount += changed.updatedCount;
      if (changed.insertedCount || changed.updatedCount) await store.publish(archive);
      const result = await ingestMunicipalRecords(storage, current, accepted, { localDirectory: dirname(absolute), deadlineAt });
      tally.incomplete ||= result.failedRecords.size > 0 || result.pendingReview > 0;
      tally.details['municipalArchive'] = {
        checked: accepted.length, archived: result.archived, failedFiles: result.failures, pendingReview: result.pendingReview,
      };
    } finally {
      await store.close();
    }
  });
}

const decimal = (value: unknown) => {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  return /^-?\d{1,16}(?:\.\d{1,6})?$/.test(text) && Number(text) !== 0 ? text : undefined;
};
const civilDate = (value: unknown) => {
  const text = typeof value === 'string' ? value.slice(0, 10) : '';
  return isValidCalendarDate(text) ? text : undefined;
};
const label = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 160) || undefined : undefined;

export function pncpMunicipalTerm(raw: unknown, source: string): MunicipalRecordInput['terms'][number] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const term = raw as Record<string, unknown>;
  const sequence = Number(term['sequencialTermoContrato']);
  if (!Number.isSafeInteger(sequence) || sequence < 1) return null;
  const name = label(term['tipoTermoContratoNome']) ?? 'Termo';
  const kind = /apostil/i.test(name) ? MunicipalActKind.Apostille
    : /rescis/i.test(name) ? MunicipalActKind.Termination : /aditiv/i.test(name) ? MunicipalActKind.Amendment : MunicipalActKind.Other;
  const change = decimal(term['valorAcrescido']);
  const negative = Boolean(change?.startsWith('-'));
  return {
    id: `pncp:${sequence}`, pncpSequence: sequence, kind, label: name,
    number: label(term['numeroTermoContrato']), signedAt: civilDate(term['dataAssinatura']),
    effectiveFrom: civilDate(term['dataVigenciaInicio']), effectiveUntil: civilDate(term['dataVigenciaFim']),
    changesTerm: term['qualificacaoVigencia'] === true || kind === MunicipalActKind.Termination,
    increase: negative ? undefined : change, reduction: negative ? change?.slice(1) : undefined,
    valueBasis: change ? MunicipalValueBasis.Global : undefined,
    financialEffect: Boolean(change || term['qualificacaoAcrescimoSupressao'] === true || term['qualificacaoReajuste'] === true),
    sources: [source], files: [],
  };
}

function documentInputs(files: Array<{ url: string; title?: string | null; typeName?: string | null; kind?: string | null }>): MunicipalFileInput[] {
  return files.filter((file) => isOfficialDocumentUrl(file.url)).map((file, index) => ({
    url: file.url, title: label(file.title ?? file.typeName ?? file.kind) ?? `Documento ${index + 1}`,
    typeName: label(file.typeName ?? file.kind),
  }));
}

async function collectTceMaEvidence(
  input: MunicipalRecordInput, id: string, source: string, fetcher: typeof fetch,
) {
  const { header, terms } = await readTceMaPublicContract(id, fetcher);
  if (tceMaCompanyDocument(header['contratado']) !== input.supplierCnpj
    || (input.agencyCnpj && tceMaCompanyDocument(header['cnpjContratante']) !== input.agencyCnpj)
    || Number(header['anoContrato']) !== input.year || (input.contractNumber
    && normalizedContractNumber(String(header['numeroContrato'])) !== normalizedContractNumber(input.contractNumber))) {
    throw new Error('O contrato do TCE-MA diverge da identidade catalogada.');
  }
  const original = tceMaPublicDocument(header['idGdriveUploadDocumento']);
  if (original) input.files.push({ url: original, title: 'Contrato original' });
  for (const term of terms) {
    const name = label(term['nomeTipoTermo']) ?? 'Termo';
    const kind = /apostil/i.test(name) ? MunicipalActKind.Apostille : /rescis/i.test(name) ? MunicipalActKind.Termination
      : /altera|aditiv/i.test(name) ? MunicipalActKind.Amendment : MunicipalActKind.Other;
    const document = tceMaPublicDocument(term['idGdriveUploadDocumento']);
    const officialTerm = typeof term['numeroTermo'] === 'number' || typeof term['numeroTermo'] === 'string'
      ? label(String(term['numeroTermo'])) : undefined;
    const year = /^\d{4}$/.test(String(term['anoTermo'])) ? String(term['anoTermo']) : null;
    const number = officialTerm && year && !officialTerm.includes('/') ? `${officialTerm}/${year}` : officialTerm;
    input.terms.push({
      id: `tce-ma:${payloadHash([id, document ?? [number, term['archiveKind'], term['dataInicio'], term['dataFim'], term['objeto']]])}`,
      kind, label: name, number, effectiveFrom: civilDate(term['dataInicio']), effectiveUntil: civilDate(term['dataFim']),
      changesTerm: /prazo|vigência|rescis/iu.test(name),
      financialEffect: /valor|reajust|supress|acréscim/iu.test(name),
      sources: [source], files: document ? [{ url: document, title: number ? `${name} ${number}` : name }] : [],
    });
  }
}

async function collectTceRsEvidence(input: MunicipalRecordInput, source: string, fetcher: typeof fetch) {
  const evidence = await readTceRsContractEvidence(source, fetcher);
  if (!evidence || tceMaCompanyDocument(evidence.record['NR_DOCUMENTO']) !== input.supplierCnpj
    || Number(evidence.record['ANO_CONTRATO']) !== input.year || (input.contractNumber
    && normalizedContractNumber(String(evidence.record['NR_CONTRATO'])) !== normalizedContractNumber(input.contractNumber))) {
    throw new Error('O contrato do TCE-RS diverge da identidade catalogada.');
  }
  const terms = new Map<string, MunicipalRecordInput['terms'][number]>();
  for (const event of evidence.alters) {
    const id = String(event['SQ_EVENTO']);
    if (!/^[1-9]\d{0,14}$/.test(id)) continue;
    const term = terms.get(id) ?? {
      id: `tce-rs:${id}`, kind: MunicipalActKind.Other, label: 'Alteração contratual',
      sources: [source], files: [],
    };
    term.increase ??= decimal(event['VL_ACRESCIMO']);
    term.reduction ??= decimal(event['VL_REDUCAO'])?.replace(/^-/, '');
    if (term.increase || term.reduction) term.valueBasis = MunicipalValueBasis.Global;
    term.changesTerm ||= /^\d+$/.test(String(event['NR_DIAS_NOVO_PRAZO'])) && Number(event['NR_DIAS_NOVO_PRAZO']) > 0;
    term.signedAt ??= civilDate(event['DT_ASSINATURA']);
    terms.set(id, term);
  }
  for (const file of evidence.files) {
    const term = terms.get(file.event);
    if (!term) {
      if (file.documentKind === 'CTR') input.files.push(...documentInputs([file]));
      continue;
    }
    term.files.push(...documentInputs([file]));
    if (file.documentKind === 'TAD') {
      term.kind = MunicipalActKind.Amendment;
      term.label = 'Termo aditivo';
      const number = /\bTERMO[_ -]+ADITIVO[_ -]+(\d{1,5})(?:[_ -]*(?:ASSINADO|CONTRATO)|\.pdf$)/i.exec(file.title ?? '')?.[1];
      term.number ??= number;
    } else if (file.documentKind === 'APO' && term.kind === MunicipalActKind.Other) {
      term.kind = MunicipalActKind.Apostille;
      term.label = 'Termo de apostilamento';
    } else if (file.documentKind === 'RES') {
      term.kind = MunicipalActKind.Termination;
      term.label = 'Termo de rescisão';
    }
  }
  input.terms.push(...terms.values());
}

/** Runs under the contracts lock from both the historical and recurring collectors. */
export async function refreshDueMunicipalRecords(
  context: CollectorContext, writer: ContractStoreWriter, tally: RunTally, stopAt = Infinity,
): Promise<void> {
  if (!context.storage || !writer.canContinue || Date.now() + 10_000 >= stopAt) return;
  // Uma queda da API principal do PNCP vale para o resto desta revisão.
  let pncpUnavailable = false;
  try {
    let catalog = await readMunicipalCatalog(context.storage);
    const suppliers = [...new Set(catalog.records.flatMap((record) => record.supplierCnpj ?? []))];
    if (!suppliers.length) return;
    const existing = new Map(catalog.records.map((record) => [record.contractKey, record]));
    const now = Date.now();
    const deadlineAt = Math.min(stopAt, now + REFRESH_TIME_MS);
    const candidates = (await writer.readMunicipalEvidenceTargets({ suppliers }))
      .filter((row) => row.sphere === 'M' && row.supplierCnpj && /^\d{14}$/.test(row.supplierCnpj))
      .flatMap((row) => {
        const reference = pncpKey(row.contractKey, PNCP_CONTRACT) ?? pncpAppReference(row.sourceLink, 'contratos');
        const previous = existing.get(row.contractKey);
        const localSource = previous?.sources.find((url) => tceMaPublicContractId(url) || tceRsDetailLink(url));
        const source = localSource ?? (row.sourceLink?.startsWith('https://') ? row.sourceLink : reference
          ? `${CANONICAL_PNCP_ORIGIN}/app/contratos/${reference.agencyCnpj}/${reference.year}/${reference.sequence}` : null);
        const refresh = previous?.refreshAfter ? Date.parse(previous.refreshAfter) : 0;
        return source && (refresh <= now || (row.sourceRevision && previous?.sourceRevision !== row.sourceRevision && refresh - DAY_MS <= now))
          ? [{ row, reference, source, refresh }] : [];
      })
      .sort((left, right) => left.refresh - right.refresh || left.row.contractKey.localeCompare(right.row.contractKey));
    for (const { row, reference, source } of candidates.slice(0, REFRESH_BATCH)) {
      if (Date.now() + 5_000 >= deadlineAt) break;
      const previous = existing.get(row.contractKey);
      const input: MunicipalRecordInput = {
        contractKey: row.contractKey, supplierCnpj: row.supplierCnpj!, year: row.year,
        agencyCnpj: row.agencyCnpj ?? undefined, contractNumber: row.contractNumber ?? undefined,
        sources: [source], refreshAfter: new Date(now + DAY_MS).toISOString(),
        sourceRevision: row.sourceRevision ?? undefined, files: [], originFiles: [], terms: [],
      };
      const purchase = pncpKey(row.purchaseKey, PNCP_ORIGIN);
      const timedFetch: typeof fetch = async (request, init) => {
        const remaining = Math.max(1, deadlineAt - Date.now());
        const deadline = AbortSignal.timeout(remaining);
        return fetch(request, { ...init, signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline });
      };
      let checked = false;
      const check = async (operation: () => Promise<void>) => {
        try {
          await operation();
          checked = true;
        } catch {
          tally.addDetailCount('municipalArchiveSourceFailures', 1);
        }
      };
      if (reference && pncpUnavailable) {
        input.sources.push(`${CANONICAL_PNCP_ORIGIN}/app/contratos/${reference.agencyCnpj}/${reference.year}/${reference.sequence}`);
        tally.addDetailCount('municipalTermsSkipped', 1);
      } else if (reference) {
        const pncpSource = `${CANONICAL_PNCP_ORIGIN}/app/contratos/${reference.agencyCnpj}/${reference.year}/${reference.sequence}`;
        input.sources.push(pncpSource);
        await check(async () => {
          const terms = await context.termsPncp.fetchContractTerms(reference, () => deadlineAt - Date.now()).catch((error: unknown) => {
            if (isPncpTermsOutage(error)) pncpUnavailable = true;
            throw error;
          });
          if (terms === null) throw new Error('Termos do contrato indisponíveis na fonte.');
          for (const raw of terms) {
            const term = pncpMunicipalTerm(raw, pncpSource);
            if (!term) continue;
            input.terms.push(term);
            await check(async () => {
              term.files = documentInputs(await readPncpContractDocuments(reference, term.pncpSequence, timedFetch));
            });
          }
        });
        if (!pncpUnavailable) await check(async () => {
          input.files = documentInputs(await readPncpContractDocuments(reference, undefined, timedFetch));
        });
        if (purchase && !pncpUnavailable) await check(async () => {
          input.originFiles = documentInputs(await readPncpOriginDocuments(purchase, timedFetch));
        });
      }
      const tceMaId = tceMaPublicContractId(source);
      if (tceMaId) await check(() => collectTceMaEvidence(input, tceMaId, source, timedFetch));
      else if (tceRsDetailLink(source)) await check(() => collectTceRsEvidence(input, source, timedFetch));
      else if (row.sourceLink && isOfficialDocumentUrl(row.sourceLink)) {
        input.files.push({ url: row.sourceLink, title: 'Contrato original' });
      } else if (!reference) {
        await check(async () => {
          const originals = (await readMunicipalDocuments(row.sourceLink, 'contracts', timedFetch))
            .filter(({ title, kind }) => /^(contrato|termo de contrato|instrumento contratual|carta-contrato)(?:\.pdf)?$/i.test(title ?? kind ?? ''));
          input.files.push(...documentInputs(originals));
        });
      }
      input.checkedAt = checked ? new Date(now).toISOString() : previous?.checkedAt;
      const result = await ingestMunicipalRecords(context.storage, catalog, [input], {
        deadlineAt, fetcher: timedFetch, officialReferences: { contract: reference, origin: purchase },
      });
      tally.addDetailCount('municipalArchiveContracts', 1);
      tally.addDetailCount('municipalArchiveFiles', result.archived);
      tally.addDetailCount('municipalArchiveFailedFiles', result.failures);
      tally.addDetailCount('municipalArchivePendingReview', result.pendingReview);
      catalog = result.catalog;
    }
  } catch (error) {
    tally.addDetailCount('municipalArchiveErrors', 1);
    context.logger.warn('Não foi possível atualizar o catálogo municipal agora.', { error });
  }
}
