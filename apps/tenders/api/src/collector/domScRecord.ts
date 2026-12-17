import { z } from 'zod/v4';
import { MUNICIPAL_CONTRACT_KEY_PREFIX, PNCP_CONTRACT_KEY_PATTERN } from '../contractStore/layout';
import type { MunicipalRecordInput } from '../contractStore/municipalRecords';
import { IBGE_MUNICIPALITIES } from '../services/domainLists';
import type { TenderContractRow } from './contractMapping';
import { DOM_SC_ACT_ID, DOM_SC_PURCHASE_NUMBER, DOM_SC_PURCHASE_PREFIX, DOM_SC_SOURCE, domScActLink } from './domScLinks';
import { payloadHash } from './mapping';

export const domScContractEvidence = z.object({
  contractActId: z.string().regex(DOM_SC_ACT_ID),
  noticeActId: z.string().regex(DOM_SC_ACT_ID),
  cityIbgeCode: z.string().regex(/^42\d{5}$/),
  officialControlNumber: z.string().regex(PNCP_CONTRACT_KEY_PATTERN).optional(),
  purchaseNumber: z.string().regex(DOM_SC_PURCHASE_NUMBER),
  processNumber: z.string().trim().min(1).max(160).optional(),
  agencyName: z.string().trim().min(1).max(200),
  supplierName: z.string().trim().min(1).max(200),
  contractObject: z.string().trim().min(1).max(4000),
  initialValue: z.string().regex(/^\d{1,16}\.\d{2}$/).optional(),
  publishedAt: z.iso.date(),
  signedAt: z.iso.date(),
  termStart: z.iso.date().optional(),
  originalTermEnd: z.iso.date().optional(),
});

export type DomScContractEvidence = z.infer<typeof domScContractEvidence>;

export function mapDomScContract(evidence: DomScContractEvidence, record: MunicipalRecordInput): TenderContractRow | null {
  const city = IBGE_MUNICIPALITIES.find(({ code }) => code === evidence.cityIbgeCode);
  const contractKey = MUNICIPAL_CONTRACT_KEY_PREFIX + payloadHash([DOM_SC_SOURCE, evidence.contractActId]).slice(0, 40);
  const sourceLink = domScActLink(evidence.contractActId);
  const noticeLink = domScActLink(evidence.noticeActId);
  if (!city || city.state !== 'SC' || contractKey !== record.contractKey || !record.agencyCnpj
    || !record.contractNumber?.endsWith(`/${record.year}`)
    || !record.sources.includes(sourceLink) || !record.sources.includes(noticeLink)) return null;

  const latestTerm = record.terms
    .flatMap((term) => {
      const date = term.signedAt ?? term.publishedAt;
      return term.verified && term.changesTerm && term.effectiveUntil && date ? [{ date, end: term.effectiveUntil }] : [];
    })
    .sort((first, second) => second.date.localeCompare(first.date))[0];
  const expiresOn = latestTerm?.end ?? evidence.originalTermEnd ?? null;

  return {
    pncpControlNumber: contractKey,
    purchaseControlNumber: DOM_SC_PURCHASE_PREFIX + evidence.purchaseNumber,
    contractYear: record.year,
    contractSequence: 0,
    contractNumber: record.contractNumber,
    processNumber: evidence.processNumber ?? null,
    agencyCnpj: record.agencyCnpj,
    agencyName: evidence.agencyName,
    governmentSphere: 'M',
    unitCode: null,
    unitName: null,
    state: city.state,
    cityName: city.name,
    cityIbgeCode: city.code,
    categoryId: null,
    categoryName: null,
    contractObject: evidence.contractObject,
    additionalInformation: null,
    supplierPersonType: 'PJ',
    supplierDocument: record.supplierCnpj,
    supplierName: evidence.supplierName,
    initialValue: evidence.initialValue ?? null,
    globalValue: evidence.initialValue ?? null,
    signedAt: evidence.signedAt,
    termStart: evidence.termStart ?? null,
    originalTermEnd: evidence.originalTermEnd ?? null,
    expiresOn,
    contractTypeId: null,
    contractTypeName: 'Contrato',
    publishedAt: `${evidence.publishedAt}T00:00:00-03:00`,
    pncpUpdatedAt: null,
    pncpGlobalUpdatedAt: null,
    amendments: null,
    amendmentsReference: null,
    sourceLink,
    sourceDate: evidence.publishedAt,
    payloadHash: payloadHash([evidence, record.agencyCnpj, record.supplierCnpj, record.contractNumber, expiresOn]),
  };
}
