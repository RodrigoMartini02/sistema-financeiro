import type { AnalyzedRequirement } from '../../../../api/src/services/proposalAnalysisTypes';
import type { RequirementFile, RequirementRow } from './requirementRows';

// Linhas e arquivos do de/para para os testes: cada um informa só o que interessa a ele.

export function analyzed(extra: Partial<AnalyzedRequirement>): AnalyzedRequirement {
  return {
    label: '', type: null, condition: null, maxAgeDays: null,
    evidence: { source: 1, page: 5, clause: '9.1.2 e', excerpt: 'e) prova de regularidade relativa ao FGTS', verified: true, clauseVerified: true },
    ...extra,
  };
}

export function requirementRow({ item, ...extra }: Partial<Omit<RequirementRow, 'item'>> & { item?: Partial<RequirementRow['item']> }): RequirementRow {
  return {
    page: 'habilitacao', group: 'main', signal: 'ok', reasons: [], action: 'view', versions: [], suggestedType: null, reviewable: true,
    ids: [], deliverable: [], reviewed: null,
    item: {
      id: 'linha', label: 'Exigência', type: null, reference: '', condition: '', notes: '', officialModel: '', maxAgeDays: null,
      scope: 'current', files: [], ...item,
    },
    ...extra,
  };
}

export function requirementFile(extra: Partial<RequirementFile>): RequirementFile {
  return {
    id: 1, type: 'CERTIDAO_FGTS', personId: null, issuedOn: '2026-12-20', validUntil: null, accountingYear: null, fileName: 'fgts.pdf',
    fileType: 'application/pdf', fileSize: 15, status: 'VALID', daysToExpire: null, current: true, version: 'v1',
    createdAt: '2026-12-20T10:00:00-03:00', updatedAt: '2026-12-20T10:00:00-03:00', ...extra,
  };
}
