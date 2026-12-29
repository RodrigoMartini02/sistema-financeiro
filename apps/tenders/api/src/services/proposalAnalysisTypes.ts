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
  /** O número do item, como está no edital. */
  clause: string | null;
  /** O texto do edital a partir do item; sem confirmação, o que a IA escreveu. */
  excerpt: string;
  /** O trecho foi encontrado no texto do edital, e a página é a dele. */
  verified: boolean;
  /** O número do item está junto do trecho. Ausente nas leituras antigas. */
  clauseVerified?: boolean;
}

/** Uma exigência lida do edital. Os campos opcionais faltam nas leituras antigas. */
export interface AnalyzedRequirement {
  label: string;
  /** Código do tipo da conta que atende a exigência; nulo quando a conta não tem tipo equivalente. */
  type: string | null;
  /** Sem tipo equivalente: o tipo que a IA sugere criar, com a página em que ele deve aparecer. */
  suggestedType?: SuggestedDocumentType | null;
  /** O anexo em que o item está; nulo no corpo do edital. */
  annex?: string | null;
  /** O que o documento precisa atender: prazo, quantidade mínima, índice, titular. */
  condition: string | null;
  /** Outro documento que o edital aceita no lugar deste. */
  alternative?: string | null;
  /** Quantos exercícios o documento contábil deve cobrir. */
  fiscalYears?: number | null;
  /** Limite de dias desde a emissão, mesmo com validade impressa. */
  maxAgeDays: number | null;
  /** Limite de dias desde a emissão que só vale para o documento sem validade impressa. */
  maxAgeDaysWithoutExpiry?: number | null;
  /** O anexo que traz o modelo a seguir. */
  officialModel?: string | null;
  /** Firma reconhecida, autenticação, timbre ou assinatura exigida. */
  form?: string | null;
  phase?: string | null;
  /** `portal`: a declaração é marcada no sistema da licitação, sem arquivo. */
  channel?: 'file' | 'portal';
  /** Quem deve entregar, quando não vale para todos. */
  onlyFor?: string | null;
  /** A última leitura não trouxe a exigência, mas o trecho dela continua no edital. */
  unconfirmed?: boolean;
  evidence: ProposalEvidence;
}

/** Visita, amostra, prova de conceito, garantias e regras que valem para todos os documentos. */
export interface AnalyzedNotice {
  kind: 'visit' | 'sample' | 'proof' | 'bid-bond' | 'contract-bond' | 'rule';
  text: string;
  mandatory: boolean;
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
  /** O ZIP de onde o arquivo saiu: o download é o do ZIP. */
  archive?: string;
  /** Texto corrido (Word, ODT, TXT): não há página para mostrar. */
  unpaged?: boolean;
  status: 'text' | 'visual' | 'partial' | 'unavailable';
}

export interface ProposalAnalysisResult {
  sources: ProposalSource[];
  complete: boolean;
  sourcesChanged: boolean;
  items: AnalyzedProposalItem[];
  requirements: AnalyzedRequirement[];
  /** Ausente nas leituras antigas. */
  notices?: AnalyzedNotice[];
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
