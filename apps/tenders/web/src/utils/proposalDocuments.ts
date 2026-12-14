import { isDeclarationType } from '../../../api/src/domains';
import type { ProposalDocument, ProposalRequirement } from '../services/proposalDraftService';
import { addDaysToIsoDate, isValidIsoDate } from './dates';

export function proposalDocumentIssue(
  document: ProposalDocument, referenceDate: string, maxAgeDays: number | null = null,
): string | null {
  if (isDeclarationType(document.type) && !document.signatureConfirmedAt) return 'Assinatura pendente';
  if (!isValidIsoDate(referenceDate)) return 'Informe a data de conferência';
  if (document.issuedOn && document.issuedOn > referenceDate) return 'Emitido após a data de conferência';
  if (document.validUntil && document.validUntil < referenceDate) return 'Vencido na data de conferência';
  if (maxAgeDays !== null) {
    if (!document.issuedOn) return 'Confira a data de emissão';
    if (addDaysToIsoDate(document.issuedOn, maxAgeDays) < referenceDate) return 'Fora do prazo de emissão exigido';
  }
  if (document.type.startsWith('CERTIDAO_') && !document.validUntil && maxAgeDays === null) {
    return 'Confira o prazo exigido pelo edital';
  }
  return null;
}

export function proposalRequirementIssue(requirement: ProposalRequirement, selected: ProposalDocument[], referenceDate: string) {
  const matching = selected.filter(({ type }) => type === requirement.type);
  if (!matching.length) return 'Selecione um documento deste tipo';
  const issues = matching.map((document) => proposalDocumentIssue(document, referenceDate, requirement.maxAgeDays));
  return issues.includes(null) ? null : issues[0];
}
