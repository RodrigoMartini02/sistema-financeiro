export const PROPOSAL_PROVIDERS = ['openai', 'anthropic'] as const;
export type ProposalProvider = (typeof PROPOSAL_PROVIDERS)[number];
export const PROPOSAL_PROVIDER_NAMES: Record<ProposalProvider, string> = { openai: 'OpenAI', anthropic: 'Anthropic' };

export interface ProposalAiSettings {
  available: boolean;
  configured: ProposalProvider[];
  preferred: ProposalProvider | null;
}

export interface ProposalNoticeOption {
  id: number;
  number: string | null;
  agency: string | null;
  deadline: string | null;
}

export interface ProposalEvidence {
  source: number;
  page: number;
  clause: string | null;
  excerpt: string;
  verified: boolean;
}

export interface AnalyzedRequirement {
  phase?:string|null;
  lot?:string|null;
  due?:string|null;
  signature?:boolean;
  officialModel?:string|null;
  anonymous?:boolean;
  label: string;
  /** Código do tipo da conta que atende a exigência; nulo quando a conta não tem tipo equivalente. */
  type: string | null;
  /** Sem tipo equivalente: o tipo que a IA sugere criar, com a página em que ele deve aparecer. */
  suggestedType?: SuggestedDocumentType | null;
  maxAgeDays: number | null;
  condition: string | null;
  evidence: ProposalEvidence;
}

export interface SuggestedDocumentType {
  name: string;
  page: 'proposta' | 'habilitacao' | 'declaracoes';
}

export interface AnalyzedProposalItem {
  number: number;
  description: string | null;
  unit: string | null;
  quantity: number | null;
  evidence?: ProposalEvidence;
  differsFromStructured?: boolean;
}

export interface ProposalSource {
  id: number;
  name: string;
  downloadId: string | null;
  contentHash?: string;
  status: 'text' | 'visual' | 'partial' | 'unavailable';
}

export interface ProposalAnalysisResult {
  sources: ProposalSource[];
  complete: boolean;
  sourcesChanged: boolean;
  items: AnalyzedProposalItem[];
  requirements: AnalyzedRequirement[];
}

export interface ProposalAnalysis {
  provider: ProposalProvider;
  status: 'idle' | 'running' | 'ready' | 'error';
  stage?:'fetch'|'read'|'extract'|'compare';
  updatedAt?: string;
  error?: string;
  result?: ProposalAnalysisResult;
  outdated?: boolean;
}
