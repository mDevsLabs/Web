/**
 * Contrats de domaine partagés (client + serveur) pour May.
 *
 * Module volontairement pur : aucun import `server-only`, aucune dépendance
 * vers `lib/chat/` ou `lib/agent/` afin d'éviter tout import circulaire.
 */

export const MAY_NAME = "May" as const;
export const MAY_DISPLAY_NAME_MAX_LENGTH = 40;

/**
 * Normalise le nom personnalisé de May (supprime les caractères de contrôle,
 * compresse les espaces et borne à 40 caractères). Retombe toujours sur « May ».
 */
export function resolveMayDisplayName(raw?: string | null): string {
  if (typeof raw !== "string") {
    return MAY_NAME;
  }
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAY_DISPLAY_NAME_MAX_LENGTH);
  return cleaned || MAY_NAME;
}

/** Modèle backing interne principal de May — jamais exposé dans l'interface. */
export const MAY_INTERNAL_MODEL_ID =
  (typeof process !== "undefined" &&
    process.env?.MAY_INTERNAL_MODEL_ID?.trim()) ||
  "nvidia/nemotron-3.5-super-vl:free";

/**
 * Modèle interne léger de May utilisé pour les réactions emoji aux messages
 * de l'utilisateur et les petits messages conversationnels.
 */
export const MAY_FAST_MODEL_ID =
  (typeof process !== "undefined" && process.env?.MAY_FAST_MODEL_ID?.trim()) ||
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free";

/** Constantes produit configurables côté serveur. */
export const MAY_DEFAULT_MAX_PARALLEL_TASKS = 3;
export const MAY_GRACE_PERIOD_DAYS = 30;
export const MAY_VERSION_RETENTION_DAYS = 90;
export const MAY_MAX_VERSIONS_PER_MESSAGE = 20;
export const MAY_MAX_REACTIONS_PER_ACTOR_MESSAGE = 8;
export const MAY_COMPACTION_TRIGGER_MESSAGES = 36;
export const MAY_COMPACTION_KEEP_RECENT = 14;

export const MAY_TONES = ["warm_natural", "direct", "calm", "playful"] as const;
export type MayTone = (typeof MAY_TONES)[number];

export const MAY_EMOJI_LEVELS = [
  "none",
  "subtle",
  "balanced",
  "expressive",
] as const;
export type MayEmojiLevel = (typeof MAY_EMOJI_LEVELS)[number];

export const MAY_RESPONSE_LENGTHS = [
  "concise",
  "balanced",
  "detailed",
] as const;
export type MayResponseLength = (typeof MAY_RESPONSE_LENGTHS)[number];

export const MAY_PROACTIVITY_LEVELS = ["low", "balanced", "high"] as const;
export type MayProactivityLevel = (typeof MAY_PROACTIVITY_LEVELS)[number];

export const MAY_REACTIONS_MODES = ["off", "discreet", "expressive"] as const;
export type MayReactionsMode = (typeof MAY_REACTIONS_MODES)[number];

/** Libellés français canoniques des réglages de May (source unique d'affichage). */
export const MAY_TONE_LABELS: Record<MayTone, string> = {
  calm: "Calme",
  direct: "Direct",
  playful: "Enjoué",
  warm_natural: "Chaleureux",
};

export const MAY_EMOJI_LEVEL_LABELS: Record<MayEmojiLevel, string> = {
  balanced: "Équilibrés",
  expressive: "Expressifs",
  none: "Aucun",
  subtle: "Discrets",
};

export const MAY_RESPONSE_LENGTH_LABELS: Record<MayResponseLength, string> = {
  balanced: "Équilibrées",
  concise: "Courtes",
  detailed: "Détaillées",
};

export const MAY_PROACTIVITY_LABELS: Record<MayProactivityLevel, string> = {
  balanced: "Équilibrée",
  high: "Élevée",
  low: "Peu",
};

export const MAY_REACTIONS_MODE_LABELS: Record<MayReactionsMode, string> = {
  discreet: "Discrètes",
  expressive: "Expressives",
  off: "Désactivées",
};

export const MAY_LIFECYCLE_STATES = [
  "active",
  "frozen",
  "deletion_scheduled",
] as const;
export type MayLifecycleState = (typeof MAY_LIFECYCLE_STATES)[number];

export const MAY_WRITE_CATEGORIES = [
  "memory",
  "reminders",
  "documents",
  "computer",
  "plugins",
  "mcp",
  "skills",
] as const;
export type MayWriteCategory = (typeof MAY_WRITE_CATEGORIES)[number];

export type MayWriteCategoriesConfig = Record<MayWriteCategory, boolean>;

export const DEFAULT_MAY_WRITE_CATEGORIES: MayWriteCategoriesConfig = {
  computer: true,
  documents: true,
  mcp: true,
  memory: true,
  plugins: true,
  reminders: true,
  skills: true,
};

export const MAY_WRITE_CATEGORY_LABELS: Record<
  MayWriteCategory,
  { description: string; label: string }
> = {
  computer: {
    description:
      "Exécuter des commandes dans le terminal isolé, écrire des fichiers et télécharger de petits fichiers publics dans l'espace temporaire VM (jamais de suppression, effacement ou envoi de formulaire sans accord).",
    label: "Machine virtuelle cloud",
  },
  documents: {
    description:
      "Créer et modifier des notes, documents et fichiers dans votre espace mAI (jamais de suppression sans accord).",
    label: "Documents et fichiers",
  },
  mcp: {
    description:
      "Effectuer des écritures non destructives via vos serveurs MCP cloud connectés.",
    label: "MCP cloud",
  },
  memory: {
    description:
      "Enregistrer des faits utiles, préférences et centres d'intérêt dans la mémoire partagée.",
    label: "Mémoire",
  },
  plugins: {
    description:
      "Exécuter des actions non destructives proposées par vos plugins cloud installés.",
    label: "Plugins",
  },
  reminders: {
    description:
      "Créer, ajuster et planifier des rappels, veilles, objectifs et tâches de fond.",
    label: "Rappels, tâches et veilles",
  },
  skills: {
    description:
      "Activer ou exécuter des Skills cloud compatibles en écriture non destructive.",
    label: "Skills",
  },
};

export const MAY_TASK_KINDS = [
  "conversation",
  "briefing",
  "plugin_review",
  "watch",
  "reminder",
  "background_task",
] as const;
export type MayTaskKind = (typeof MAY_TASK_KINDS)[number];

export const MAY_CONNECTOR_WRITE_CATEGORIES = [
  "canva",
  "discord",
  "github",
  "google_gmail",
  "google_calendar",
  "google_drive",
  "linear",
  "notion",
  "todoist",
  "vercel",
] as const;
export type MayConnectorWriteCategory =
  (typeof MAY_CONNECTOR_WRITE_CATEGORIES)[number];

export type MayConnectorWriteCategoriesConfig = Record<
  MayConnectorWriteCategory,
  boolean
>;

/** Opt-in strict : aucune écriture connecteur n'est automatique par défaut dans May. */
export const DEFAULT_MAY_CONNECTOR_WRITE_CATEGORIES: MayConnectorWriteCategoriesConfig =
  {
    canva: false,
    discord: false,
    github: false,
    google_calendar: false,
    google_drive: false,
    google_gmail: false,
    linear: false,
    notion: false,
    todoist: false,
    vercel: false,
  };

export const MAY_CONNECTOR_WRITE_CATEGORY_LABELS: Record<
  MayConnectorWriteCategory,
  { description: string; label: string }
> = {
  canva: {
    description:
      "Créer des designs simples et lancer des exports PDF/PNG/JPG (sans Brand Templates ni Autofill).",
    label: "Canva",
  },
  discord: {
    description:
      "Envoyer des messages dans un salon Discord via votre bot (l'envoi externe reste soumis à approbation explicite).",
    label: "Discord",
  },
  github: {
    description:
      "Créer des issues, commenter et ouvrir des pull requests (jamais de merge, suppression ou push direct).",
    label: "GitHub",
  },
  google_calendar: {
    description:
      "Créer et modifier des événements d'agenda (jamais de suppression automatique).",
    label: "Google Agenda",
  },
  google_drive: {
    description:
      "Créer et mettre à jour des fichiers Drive créés avec mAI (jamais de partage externe automatique).",
    label: "Google Drive",
  },
  google_gmail: {
    description:
      "Créer et mettre à jour des brouillons Gmail (aucun envoi automatique en v1).",
    label: "Gmail (brouillons)",
  },
  linear: {
    description:
      "Créer des issues dans une équipe Linear (toujours soumis à approbation).",
    label: "Linear",
  },
  notion: {
    description: "Créer et mettre à jour des pages Notion accessibles.",
    label: "Notion",
  },
  todoist: {
    description:
      "Créer ou terminer des tâches Todoist dans vos projets (soumis à approbation).",
    label: "Todoist",
  },
  vercel: {
    description:
      "Déclencher un redéploiement Vercel non destructif (jamais d'accès aux variables d'environnement).",
    label: "Vercel",
  },
};

export const MAY_CONNECTOR_ALERT_TYPES = [
  "vercel_deploy_failed",
  "github_pr_review_requested",
  "github_workflow_failed",
  "calendar_conflict",
] as const;
export type MayConnectorAlertType = (typeof MAY_CONNECTOR_ALERT_TYPES)[number];

export type MayConnectorAlertPrefs = Partial<
  Record<MayConnectorAlertType, boolean>
>;

export const DEFAULT_MAY_CONNECTOR_ALERT_PREFS: Record<
  MayConnectorAlertType,
  boolean
> = {
  calendar_conflict: true,
  github_pr_review_requested: true,
  github_workflow_failed: true,
  vercel_deploy_failed: true,
};

export type MayConnectorBriefingHighlight = {
  category:
    | "pr_review"
    | "workflow_failed"
    | "important_mail"
    | "calendar_today"
    | "deployment";
  provider: string;
  subtitle?: string;
  title: string;
  url: string;
};

export const MAY_NEVER_AUTO_ACTIONS = [
  "delete",
  "payment",
  "external_send",
  "permission_change",
  "security_change",
] as const;
export type MayNeverAutoAction = (typeof MAY_NEVER_AUTO_ACTIONS)[number];

/** Cartes structurées rendues comme messages spéciaux dans le fil May. */
export const MAY_CARD_KINDS = [
  "briefing",
  "catchup",
  "plugin_review",
  "task_result",
  "approval",
  "urgent_alert",
  "quota_exhausted",
  "frozen",
] as const;
export type MayCardKind = (typeof MAY_CARD_KINDS)[number];

/** Cartes sur lesquelles May n'a jamais le droit de poser de réaction emoji. */
export const MAY_NO_AI_REACTION_CARD_KINDS: ReadonlySet<MayCardKind> = new Set([
  "approval",
  "quota_exhausted",
  "frozen",
]);

export type MayBriefingSource = {
  domain?: string;
  title: string;
  topic?: string;
  url: string;
};

export type MayBriefingTopic = {
  items: Array<{
    sourceTitle?: string;
    sourceUrl?: string;
    summary: string;
    title: string;
  }>;
  topic: string;
};

export type MayPluginFindingCardItem = {
  appKey: string;
  detail: string;
  findingType:
    | "update"
    | "new_matching_interest"
    | "security"
    | "permission_expanded"
    | "broken"
    | "unused";
  id: string;
  pluginName: string;
  proposedAction?: {
    kind: "install" | "update" | "disable" | "review_permissions";
    label: string;
    requiresApproval: boolean;
  } | null;
  severity: "info" | "warning" | "urgent";
};

export type MayCardPart =
  | {
      cardKind: "briefing";
      connectorHighlights?: MayConnectorBriefingHighlight[];
      dateLabel: string;
      localDate: string;
      pluginHighlights: MayPluginFindingCardItem[];
      sources: MayBriefingSource[];
      summary: string;
      topics: MayBriefingTopic[];
      type: "data-may-card";
    }
  | {
      cardKind: "catchup";
      periodEnd: string;
      periodStart: string;
      sources: MayBriefingSource[];
      summary: string;
      topics: MayBriefingTopic[];
      type: "data-may-card";
    }
  | {
      cardKind: "plugin_review";
      findings: MayPluginFindingCardItem[];
      reviewId: string;
      summary: string;
      type: "data-may-card";
    }
  | {
      cardKind: "task_result";
      errorMessage?: string | null;
      files?: Array<{ name: string; url: string }>;
      links?: Array<{ title: string; url: string }>;
      retryPrompt?: string | null;
      status: "completed" | "failed" | "cancelled";
      summary: string;
      taskLabel: string;
      type: "data-may-card";
    }
  | {
      approvalId: string;
      cardKind: "approval";
      category: MayWriteCategory | "security";
      dataSummary: string;
      decidedAt?: string | null;
      effectDescription: string;
      expiresAt: string;
      neverAutoReason?: MayNeverAutoAction | null;
      status: "pending" | "approved" | "denied" | "expired";
      title: string;
      type: "data-may-card";
    }
  | {
      actionHref?: string | null;
      actionLabel?: string | null;
      cardKind: "urgent_alert";
      reason: string;
      recommendation: string;
      severity: "warning" | "urgent";
      title: string;
      type: "data-may-card";
    }
  | {
      cardKind: "quota_exhausted";
      resetAt: string | null;
      summary: string;
      type: "data-may-card";
    }
  | {
      cardKind: "frozen";
      graceDaysRemaining: number;
      graceEndsAt: string | null;
      summary: string;
      type: "data-may-card";
    };

export type MayFollowupOption = {
  id: string;
  kind?: "followup" | "choice";
  label: string;
  prompt: string;
};

export type MayFollowupsPart = {
  options: MayFollowupOption[];
  promptTitle?: string | null;
  type: "data-may-followups";
};

export const MAY_FEEDBACK_RATINGS = ["good", "bad"] as const;
export type MayFeedbackRating = (typeof MAY_FEEDBACK_RATINGS)[number];

export const MAY_FEEDBACK_REASONS: Record<
  MayFeedbackRating,
  Array<{ id: string; label: string }>
> = {
  bad: [
    { id: "inaccurate", label: "Inexact" },
    { id: "too_long", label: "Trop long" },
    { id: "off_topic", label: "Hors-sujet" },
    { id: "tone", label: "Ton inadapté" },
    { id: "incomplete", label: "Incomplet" },
  ],
  good: [
    { id: "accurate", label: "Précis et utile" },
    { id: "clear", label: "Clair et concis" },
    { id: "tone", label: "Bon ton" },
    { id: "proactive", label: "Bonne initiative" },
  ],
};

export type MayFeedbackView = {
  comment: string | null;
  rating: MayFeedbackRating;
  reasons: string[];
  updatedAt: string;
};

export type MayReplyPart = {
  replyToExcerpt: string;
  replyToMessageId: string;
  replyToRole: "user" | "assistant" | "system";
  type: "data-may-reply";
};

export const MAY_THREAD_FILTERS = [
  "all",
  "briefings",
  "tasks",
  "approvals",
  "files",
  "favorites",
] as const;
export type MayThreadFilter = (typeof MAY_THREAD_FILTERS)[number];

export type MayReactionView = {
  actor: "user" | "may";
  createdAt: string;
  emoji: string;
  id: string;
};

export type MayThreadMessage = {
  attachments: unknown[];
  createdAt: string;
  favorited: boolean;
  feedback?: MayFeedbackView | null;
  id: string;
  interrupted?: boolean;
  parts: unknown[];
  pinned: boolean;
  reactions: MayReactionView[];
  role: "user" | "assistant" | "system";
};

export type MaySettingsDTO = {
  connectorAlertPrefs?: MayConnectorAlertPrefs;
  connectorWriteCategories?: MayConnectorWriteCategoriesConfig;
  displayName: string;
  emojiLevel: MayEmojiLevel;
  frozenAt: string | null;
  graceEndsAt: string | null;
  lastOpenedDate: string | null;
  lifecycleState: MayLifecycleState;
  mayReactionsMode: MayReactionsMode;
  onboardingCompletedAt: string | null;
  proactivityLevel: MayProactivityLevel;
  quotaAlertPercent: number;
  responseLength: MayResponseLength;
  timezone: string;
  tone: MayTone;
  writeCategories: MayWriteCategoriesConfig;
};

/** Clés d'idempotence déterministes pour tout message proactif serveur May. */
export const mayIdempotencyKey = {
  briefing: (userId: string, localDate: string) =>
    `may:briefing:${userId}:${localDate}`,
  catchup: (userId: string, fromDate: string, toDate: string) =>
    `may:catchup:${userId}:${fromDate}:${toDate}`,
  freeze: (userId: string, periodKey: string) =>
    `may:freeze:${userId}:${periodKey}`,
  pluginReview: (userId: string, snapshotHash: string) =>
    `may:plugin-review:${userId}:${snapshotHash}`,
  quotaExhausted: (userId: string, weekStart: string) =>
    `may:quota-exhausted:${userId}:${weekStart}`,
  taskResult: (runId: string) => `may:task:${runId}:result`,
  urgentAlert: (userId: string, dedupeKey: string) =>
    `may:urgent:${userId}:${dedupeKey}`,
};

export const MAY_QUICK_EMOJIS = [
  "❤️",
  "😂",
  "😮",
  "😢",
  "👍",
  "👏",
  "🔥",
  "🎉",
] as const;

/** Libellés accessibles en français pour les emojis courants. */
export const MAY_EMOJI_FRENCH_LABELS: Record<string, string> = {
  "❤️": "cœur rouge",
  "😂": "visage qui rit aux larmes",
  "😮": "visage surpris",
  "😢": "visage triste",
  "👍": "pouce levé",
  "👎": "pouce baissé",
  "👏": "applaudissements",
  "🔥": "feu",
  "🎉": "cotillons",
  "✨": "étincelles",
  "🙏": "merci",
  "💡": "idée",
  "🤔": "réflexion",
  "🥳": "fête",
  "💪": "encouragement",
  "🌟": "étoile brillante",
  "😍": "adoration",
  "🤯": "esprit soufflé",
  "🙌": "mains levées",
  "💛": "cœur jaune",
};

export function describeEmojiInFrench(emoji: string): string {
  return MAY_EMOJI_FRENCH_LABELS[emoji] ?? `emoji ${emoji}`;
}

const EMOJI_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const FORBIDDEN_EMOJI_TEXT_RE = /[a-zA-Z0-9<>:/\\{}[\]]/;

/** Valide qu'une chaîne correspond à exactement un seul graphème emoji Unicode. */
export function validateSingleUnicodeEmoji(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > 24 ||
    FORBIDDEN_EMOJI_TEXT_RE.test(trimmed)
  ) {
    return null;
  }
  if (!EMOJI_PICTOGRAPHIC_RE.test(trimmed)) {
    return null;
  }
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    const segmenter = new Intl.Segmenter("fr", { granularity: "grapheme" });
    const segments = [...segmenter.segment(trimmed)];
    if (segments.length !== 1) {
      return null;
    }
  }
  return trimmed;
}

export function extractSearchTextFromParts(parts: unknown): string {
  if (!Array.isArray(parts)) {
    return "";
  }
  const chunks: string[] = [];
  for (const part of parts as Record<string, unknown>[]) {
    if (!part || typeof part !== "object") {
      continue;
    }
    if (part.type === "text" && typeof part.text === "string") {
      chunks.push(part.text);
    } else if (part.type === "data-may-followups") {
      if (typeof part.promptTitle === "string" && part.promptTitle.trim()) {
        chunks.push(part.promptTitle);
      }
    } else if (part.type === "data-may-card") {
      if (typeof part.summary === "string") chunks.push(part.summary);
      if (typeof part.title === "string") chunks.push(part.title);
      if (typeof part.taskLabel === "string") chunks.push(part.taskLabel);
      if (typeof part.reason === "string") chunks.push(part.reason);
      if (Array.isArray(part.topics)) {
        for (const t of part.topics as Record<string, unknown>[]) {
          if (typeof t.topic === "string") chunks.push(t.topic);
          if (Array.isArray(t.items)) {
            for (const item of t.items as Record<string, unknown>[]) {
              if (typeof item.title === "string") chunks.push(item.title);
              if (typeof item.summary === "string") chunks.push(item.summary);
            }
          }
        }
      }
    }
  }
  return chunks.join(" ").replace(/\s+/g, " ").trim();
}
