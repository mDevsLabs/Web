import type { MayConnectorAlertType } from "@/lib/may/contracts";

/**
 * Types et libellés partagés entre l'onglet paramètres May et ses sous-sections.
 */
export const CONNECTOR_ALERT_LABELS: Record<
  MayConnectorAlertType,
  { description: string; label: string }
> = {
  calendar_conflict: {
    description:
      "Alerter lorsqu'un conflit horaire est détecté dans Google Agenda.",
    label: "Conflits d'agenda",
  },
  github_pr_review_requested: {
    description:
      "Alerter lorsqu'une pull request GitHub demande votre relecture.",
    label: "Relecture de PR GitHub",
  },
  github_workflow_failed: {
    description:
      "Alerter lorsqu'un workflow GitHub Actions échoue sur vos dépôts.",
    label: "Échec de workflow GitHub",
  },
  vercel_deploy_failed: {
    description: "Alerter lorsqu'un déploiement Vercel échoue.",
    label: "Échec de déploiement Vercel",
  },
};

export type InterestItem = {
  confidence: number;
  createdAt: string;
  id: string;
  label: string;
  origin: "declared" | "inferred" | "manual";
  sourceMessageDate: string | null;
  sourceMessageExcerpt: string | null;
  sourceMessageId: string | null;
};

export type SharedMemoryItem = {
  content: string;
  createdAt: string;
  id: string;
  isEnabled: boolean;
  isImportant: boolean;
  kind: string;
  origin: string;
  sourceMessageId: string | null;
};

export type ApprovalHistoryItem = {
  createdAt: string;
  decidedAt: string | null;
  denyReason: string | null;
  expiresAt: string;
  id: string;
  status: string;
  toolId: string;
};

export type PluginReviewItem = {
  createdAt: string;
  findings: Array<{
    detail: string;
    findingType: string;
    id: string;
    pluginName: string;
    reportStatus: string;
    severity: string;
  }>;
  id: string;
  status: string;
};

export type DeviceItem = {
  createdAt: string;
  deviceLabel: string | null;
  id: string;
  lastUsedAt: string;
  platform: "ios" | "android";
};

export type VersionItem = {
  author: "user" | "may";
  createdAt: string;
  excerpt: string;
  id: string;
  messageId: string;
  reason: "edit" | "regenerate";
};
