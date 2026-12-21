import type { AgentMode } from "@/lib/agent/channel";
import type { DeepResearchDepth } from "./config";

export type DeepResearchSourceSelection = {
  connectorIds: string[];
  files: boolean;
  library: boolean;
  projects: boolean;
  web: boolean;
};

export type DeepResearchStatus =
  | "queued"
  | "planning"
  | "researching"
  | "synthesizing"
  | "completed"
  | "partial"
  | "cancelled"
  | "failed";

export type DeepResearchAngleStatus =
  "pending" | "running" | "completed" | "removed" | "failed";

export type DeepResearchOriginKind =
  | "web"
  | "wikipedia"
  | "arxiv"
  | "file"
  | "project"
  | "library"
  | "github"
  | "google"
  | "notion"
  | "vercel"
  | "custom_plugin";

export type ReliabilityBreakdown = {
  corroborationBonus: number;
  fetchPenalty: number;
  freshnessScore: number;
  label: "Élevée" | "Moyenne" | "Limitée";
  reason: string;
  sourceTypeScore: number;
};

export type CandidateSource = {
  angleId?: string | null;
  contentExcerpt: string | null;
  fetchedOk: boolean;
  isPersonal: boolean;
  originKind: DeepResearchOriginKind;
  publishedAt: string | null;
  snippet: string;
  title: string;
  url: string | null;
};

export type DeepResearchJobDTO = {
  angles: Array<{
    error: string | null;
    id: string;
    position: number;
    queries: string[];
    question: string;
    round: number;
    status: DeepResearchAngleStatus;
    summary: string | null;
    title: string;
  }>;
  budget: Record<string, number>;
  chatId: string | null;
  completedAt: string | null;
  consumed: Record<string, number>;
  createdAt: string;
  depth: DeepResearchDepth;
  documentId: string | null;
  error: string | null;
  id: string;
  mode: AgentMode;
  planEvents: Array<{
    angleId: string | null;
    createdAt: string;
    detail: Record<string, unknown>;
    eventType: string;
    id: string;
  }>;
  planVersion: number;
  progress: Record<string, unknown>;
  query: string;
  selectedSources: DeepResearchSourceSelection;
  sources: Array<{
    angleId: string | null;
    fetchedOk: boolean;
    id: string;
    isPersonal: boolean;
    originKind: string;
    publishedAt: string | null;
    reliabilityBreakdown: Record<string, unknown>;
    reliabilityScore: number;
    snippet: string;
    title: string;
    url: string | null;
  }>;
  startedAt: string | null;
  status: DeepResearchStatus;
  updatedAt: string;
};
