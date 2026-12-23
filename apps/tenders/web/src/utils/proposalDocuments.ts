import { findDocumentType, isAccountingDocument, isDeclaration, isPrivateDocument } from '../../../api/src/domains';
import type { AnalyzedRequirement } from '../../../api/src/services/proposalAnalysisTypes';
import type { ProposalDocument, ProposalRequirement } from '../services/proposalDraftService';
import type { DocumentTypeInfo, VaultDocument } from '../types';
import { addDaysToIsoDate, isValidIsoDate } from './dates';

export function proposalDocumentIssue(
  document: ProposalDocument, referenceDate: string, maxAgeDays: number | null = null,
  types: readonly DocumentTypeInfo[] | undefined = undefined,
): string | null {
  const type = findDocumentType(types, document.type);
  if (isDeclaration(type) && !document.signatureConfirmedAt) return 'Assinatura pendente';
  if (!isValidIsoDate(referenceDate)) return 'Informe a data de conferência';
  if (document.issuedOn && document.issuedOn > referenceDate) return 'Emitido após a data de conferência';
  if (document.validUntil && document.validUntil < referenceDate) return 'Vencido na data de conferência';
  if (maxAgeDays !== null) {
    if (!document.issuedOn) return 'Confira a data de emissão';
    if (addDaysToIsoDate(document.issuedOn, maxAgeDays) < referenceDate) return 'Fora do prazo de emissão exigido';
  }
  if (type?.validityRequired && !document.validUntil && maxAgeDays === null) {
    return 'Confira o prazo exigido pelo edital';
  }
  return null;
}

export function proposalRequirementIssue(requirement: ProposalRequirement, selected: ProposalDocument[], referenceDate: string,
  types?: readonly DocumentTypeInfo[]) {
  const matching = selected.filter(({ type }) => type === requirement.type);
  if (!matching.length) return 'Selecione um documento deste tipo';
  const issues = matching.map((document) => proposalDocumentIssue(document, referenceDate, requirement.maxAgeDays, types));
  return issues.includes(null) ? null : issues[0];
}

export function matchProposalDocuments(
  requirements: AnalyzedRequirement[], available: VaultDocument[], selected: ProposalDocument[],
  referenceDate: string, representativeId: number | null, types: readonly DocumentTypeInfo[] | undefined,
) {
  const counts = new Map<string, number>();
  for (const { type } of requirements) if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  return requirements.map((requirement) => {
    const { type, condition, evidence, maxAgeDays } = requirement;
    const definition = findDocumentType(types, type);
    const conference = { status: 'Conferir' } as const;
    // Exercício, atestados e arquivos de pessoa que convivem (ex.: procurações) pedem escolha de quem confere.
    if (!definition || !type || !evidence.verified || condition || counts.get(type) !== 1 || isAccountingDocument(definition)
      || definition.linksContract || (definition.owner === 'PESSOA' && !definition.latestOnly)) return conference;
    if (maxAgeDays !== null && !new RegExp(`(?:^|[^\\d])${maxAgeDays}(?:[^\\d]|$)`).test(evidence.excerpt)) return conference;
    const personal = isPrivateDocument(definition);
    if (personal && !representativeId) return conference;
    const valid = (document: ProposalDocument) => document.type === type
      && document.personId === (personal ? representativeId : null)
      && !proposalDocumentIssue(document, referenceDate, maxAgeDays, types);
    const present = selected.filter((document) => document.type === type);
    if (present.length) {
      const document = present.length === 1 && present[0];
      return document && valid(document) ? { status: 'Selecionado', document } as const : conference;
    }
    const candidates = available.filter((document) => document.current && !document.supersededAt && document.version && valid(document));
    const [document] = candidates;
    if (candidates.length > 1) return conference;
    return document ? { status: 'Localizado', document } as const : { status: 'Pendente' } as const;
  });
}
