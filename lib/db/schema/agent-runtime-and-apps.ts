import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { AGENT_MODES } from "@/lib/agent/channel";
import type { ScheduleRule } from "@/lib/agent/contracts";
import type {
  AgentRunCheckpoint,
  AgentRunUsageNormalized,
  AgentScheduleRecord,
} from "@/lib/agent/db-schema";
import type {
  AgentExecutionBudget,
  AgentPlan,
  AgentPreferences,
  AgentRunUsage,
  ToolCategory,
  ToolPermission,
} from "@/lib/agent/types";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { REASONING_LEVELS } from "@/lib/ai/registry/reasoning";
import { agent, chat } from "./core";
import { mcpServer } from "./integrations-and-prefs";

export const userMemory = pgTable(
  "UserMemory",
  {
    agentId: uuid("agentId"),
    confidence: doublePrecision("confidence").notNull().default(1),
    content: text("content").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    isImportant: boolean("isImportant").notNull().default(false),
    kind: varchar("kind", {
      enum: ["fact", "preference", "interest"],
      length: 24,
    })
      .notNull()
      .default("fact"),
    lastConfirmedAt: timestamp("lastConfirmedAt"),
    origin: varchar("origin", {
      enum: [
        "manual",
        "chat",
        "agent",
        "may",
        "declared",
        "inferred",
        "may_declared",
        "may_inferred",
      ],
      length: 24,
    })
      .notNull()
      .default("manual"),
    projectId: uuid("projectId"),
    sourceExcerpt: text("sourceExcerpt"),
    sourceMessageId: text("sourceMessageId"),
    status: varchar("status", {
      enum: ["active", "deleted"],
      length: 16,
    })
      .notNull()
      .default("active"),
    tags: json("tags").$type<string[]>().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    agentIdIdx: index("UserMemory_agentId_idx").on(table.agentId),
    projectIdIdx: index("UserMemory_projectId_idx").on(table.projectId),
    userIdIdx: index("UserMemory_userId_idx").on(table.userId),
  })
);
export type UserMemory = InferSelectModel<typeof userMemory>;

export const scheduledMessage = pgTable(
  "ScheduledMessage",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "set null",
    }),
    chatId: uuid("chatId").references(() => chat.id, {
      onDelete: "set null",
    }),
    cloudFileUrls: json("cloudFileUrls").notNull().default([]),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createMode: varchar("createMode", {
      enum: ["new_chat", "existing_chat"],
    })
      .notNull()
      .default("new_chat"),
    customInstructions: text("customInstructions"),
    dayOfMonth: smallint("dayOfMonth"),
    enabledTools: json("enabledTools").notNull().default([]),
    executedAt: timestamp("executedAt"),
    hour: smallint("hour"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastError: text("lastError"),
    minute: smallint("minute"),
    modelId: text("modelId").notNull().default(DEFAULT_CHAT_MODEL),
    monthlyPolicy: varchar("monthlyPolicy", {
      enum: ["clamp", "report", "skip"],
      length: 12,
    })
      .notNull()
      .default("clamp"),
    prompt: text("prompt").notNull(),
    recurrence: varchar("recurrence", {
      enum: ["none", "hourly", "daily", "weekly", "monthly"],
    })
      .notNull()
      .default("none"),
    resultChatId: uuid("resultChatId"),
    scheduledAt: timestamp("scheduledAt").notNull(),
    status: varchar("status", {
      enum: ["pending", "processing", "completed", "failed", "cancelled"],
    })
      .notNull()
      .default("pending"),
    temperature: doublePrecision("temperature"),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Europe/Paris"),
    title: text("title").notNull().default("Envoi planifié"),
    // Périmètre d'outils de l'exécution planifiée (cf. lib/planning/tool-mode).
    toolMode: varchar("toolMode", {
      enum: ["auto", "plugins", "none"],
    })
      .notNull()
      .default("auto"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    scheduledAtIdx: index("ScheduledMessage_scheduledAt_idx").on(
      table.scheduledAt
    ),
    statusIdx: index("ScheduledMessage_status_idx").on(table.status),
    statusScheduledIdx: index(
      "ScheduledMessage_userId_status_scheduledAt_idx"
    ).on(table.userId, table.status, table.scheduledAt),
    userIdIdx: index("ScheduledMessage_userId_idx").on(table.userId),
  })
);
export type ScheduledMessage = InferSelectModel<typeof scheduledMessage>;

// ─────────────────────────────────────────────
// Espace Agent : runs, steps, exécutions d'outils et réglages
// ─────────────────────────────────────────────

// Un run = une requête utilisateur exécutée par Agent. Une conversation peut en
// contenir plusieurs. Le run est la source de vérité de l'exécution côté serveur
// (le frontend ne fait que consommer le flux et restaurer l'état).
export const agentRun = pgTable(
  "AgentRun",
  {
    autonomy: varchar("autonomy", {
      enum: ["careful", "standard", "high"],
    })
      .notNull()
      .default("standard"),
    budget: json("budget").$type<AgentExecutionBudget>().notNull().default({
      maxDurationMs: 0,
      maxRetries: 0,
      maxSteps: 0,
      maxToolCalls: 0,
    }),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    checkpoint: json("checkpoint").$type<AgentRunCheckpoint>(),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    error: text("error"),
    executionLeaseUntil: timestamp("executionLeaseUntil"),
    executionOwner: text("executionOwner"),
    feedbackAt: timestamp("feedbackAt"),
    goalReached: boolean("goalReached"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    idempotencyKey: text("idempotencyKey"),
    mayTaskKind: varchar("mayTaskKind", {
      enum: [
        "conversation",
        "briefing",
        "plugin_review",
        "watch",
        "reminder",
        "background_task",
      ],
      length: 24,
    }),
    mayTaskLabel: text("mayTaskLabel"),
    messageId: text("messageId"),
    model: text("model").notNull(),
    originChannel: varchar("originChannel", {
      enum: ["agent", "plan", "may"],
      length: 16,
    })
      .notNull()
      .default("agent"),
    parentRunId: uuid("parentRunId"),
    plan: json("plan").$type<AgentPlan | null>(),
    reasoningLevel: varchar("reasoningLevel", { enum: REASONING_LEVELS })
      .notNull()
      .default("medium"),
    revision: integer("revision").notNull().default(0),
    startedAt: timestamp("startedAt"),
    status: varchar("status", {
      enum: [
        "queued",
        "running",
        "waiting_for_tool",
        "waiting_for_approval",
        "waiting_for_user",
        "completed",
        "failed",
        "cancelled",
        "timed_out",
      ],
    })
      .notNull()
      .default("queued"),
    stepCount: integer("stepCount").notNull().default(0),
    stopReason: text("stopReason"),
    suggestedActions: json("suggestedActions")
      .$type<unknown[]>()
      .notNull()
      .default([]),
    // L'utilisateur a explicitement activé l'option « Tâches » sur ce run. Le
    // plan existe toujours côté modèle (cadrage des tâches longues), mais la
    // liste n'est rendue que si ce drapeau est vrai — y compris après un
    // refresh, où l'interface se reconstruit depuis AgentRun.
    tasksEnabled: boolean("tasksEnabled").notNull().default(false),
    toolCallCount: integer("toolCallCount").notNull().default(0),
    toolPolicySnapshot: json("toolPolicySnapshot")
      .$type<Record<string, ToolPermission>>()
      .notNull()
      .default({}),
    usage: json("usage")
      .$type<AgentRunUsage | AgentRunUsageNormalized>()
      .notNull()
      .default({}),
    useful: boolean("useful"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatIdIdx: index("AgentRun_chatId_idx").on(table.chatId),
    createdAtIdx: index("AgentRun_createdAt_idx").on(table.createdAt),
    idempotencyUnique: uniqueIndex("AgentRun_idempotencyKey_key")
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    mayOriginStatusIdx: index("AgentRun_userId_originChannel_status_idx").on(
      table.userId,
      table.originChannel,
      table.status
    ),
    parentRunFk: foreignKey({
      columns: [table.parentRunId],
      foreignColumns: [table.id],
      name: "AgentRun_parentRunId_fkey",
    }).onDelete("set null"),
    userStatusIdx: index("AgentRun_userId_status_idx").on(
      table.userId,
      table.status
    ),
  })
);

export type AgentRun = InferSelectModel<typeof agentRun>;

// Chaque action importante du run devient un step visible (jamais de
// chain-of-thought : uniquement action, outil, progression, résultat utile).
export const agentStep = pgTable(
  "AgentStep",
  {
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    index: integer("index").notNull().default(0),
    runId: uuid("runId")
      .notNull()
      .references(() => agentRun.id, { onDelete: "cascade" }),
    status: varchar("status", {
      enum: ["pending", "running", "completed", "failed", "skipped"],
    })
      .notNull()
      .default("pending"),
    summary: text("summary"),
    title: text("title").notNull(),
    toolExecutionId: uuid("toolExecutionId"),
    type: varchar("type", {
      enum: [
        "planning",
        "tool_call",
        "tool_result",
        "artifact",
        "message",
        "verification",
        "error",
        "user_input_request",
        "user_input_answer",
        "approval_request",
      ],
    }).notNull(),
  },
  (table) => ({
    runIndexIdx: index("AgentStep_runId_index_idx").on(
      table.runId,
      table.index
    ),
  })
);

export type AgentStep = InferSelectModel<typeof agentStep>;

// Appels d'outils : entrée, sortie, statut, durée. Les secrets et identifiants
// ne sont jamais journalisés ici.
export const toolExecution = pgTable(
  "ToolExecution",
  {
    approvalStatus: varchar("approvalStatus", {
      enum: ["not_required", "pending", "approved", "denied"],
    })
      .notNull()
      .default("not_required"),
    // Tentatives : chaque retry est une ligne liée à sa tentative parente.
    attempt: integer("attempt").notNull().default(1),
    category: varchar("category", {
      enum: [
        "web",
        "files",
        "library",
        "project",
        "internal",
        "artifact",
        "plugins",
        "mcp",
        "skills",
      ],
    })
      .notNull()
      .default("internal"),
    // Chemin CHAT (migration 0036). `runId` valant NULL, la ligne décrit un
    // appel d'outil effectué dans une conversation et non dans un run Agent :
    // c'est ce qui permet de compter les plugins utilisés en mode Chat. La
    // conversation est un pointeur souple — sans clé étrangère, pour qu'une
    // suppression ne fasse pas disparaître l'historique d'appels, comme pour
    // `UsageEvent.chatId`.
    // Rattachement mAI Tools & audit unifié (migration 0124).
    appId: text("appId"),
    appInstallationId: uuid("appInstallationId"),
    channel: varchar("channel", {
      enum: ["chat", "agent", "plan", "may"],
      length: 16,
    }),
    chatId: uuid("chatId"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    durationMs: integer("durationMs"),
    error: text("error"),
    errorCategory: varchar("errorCategory", { length: 32 }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    input: json("input").$type<unknown>(),
    operationKey: text("operationKey"),
    output: json("output").$type<unknown>(),
    parentExecutionId: uuid("parentExecutionId"),
    permissionScope: text("permissionScope"),
    retryAfterMs: integer("retryAfterMs"),
    retryable: boolean("retryable").notNull().default(false),
    sourceKind: varchar("sourceKind", {
      enum: ["native", "plugin", "community", "connected", "mcp", "bot"],
      length: 24,
    }),
    // Nullable depuis la migration 0036 : `NULL` identifie une exécution du
    // chemin Chat, qui n'appartient à aucun run. La clé étrangère est
    // conservée — une valeur présente pointe toujours un run existant, et la
    // suppression du run supprime toujours ses exécutions.
    runId: uuid("runId").references(() => agentRun.id, { onDelete: "cascade" }),
    startedAt: timestamp("startedAt"),
    status: varchar("status", {
      enum: ["running", "completed", "failed", "denied", "cancelled"],
    })
      .notNull()
      .default("running"),
    stepId: uuid("stepId"),
    toolId: text("toolId").notNull(),
    userId: text("userId"),
  },
  (table) => ({
    operationUnique: uniqueIndex(
      "ToolExecution_runId_operationKey_attempt_key"
    ).on(table.runId, table.operationKey, table.attempt),
    runIdIdx: index("ToolExecution_runId_idx").on(table.runId),
    toolIdIdx: index("ToolExecution_toolId_idx").on(table.toolId),
    // Lecture « mes appels d'outils sur la période », tous chemins confondus.
    userAppCreatedIdx: index("ToolExecution_userId_appId_createdAt_idx").on(
      table.userId,
      table.appId,
      table.createdAt
    ),
    userCreatedIdx: index("ToolExecution_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type ToolExecution = InferSelectModel<typeof toolExecution>;

// Paramètres Agent (1 ligne par utilisateur), onglet « Agent » de /settings.
export const agentSettings = pgTable("AgentSettings", {
  autonomy: varchar("autonomy", {
    enum: ["careful", "standard", "high"],
  })
    .notNull()
    .default("standard"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  // Écran chargé à chaque arrivée sur la page d'accueil. "agent" n'est
  // proposé qu'aux comptes qui y ont droit (cf. /api/agent/settings PATCH).
  defaultMode: varchar("defaultMode", { enum: AGENT_MODES })
    .notNull()
    .default("chat"),
  defaultModel: text("defaultModel"),
  defaultProjectId: uuid("defaultProjectId"),
  enabledCategories: json("enabledCategories")
    .$type<ToolCategory[]>()
    .notNull()
    .default([]),
  // Confort d'affichage (migration 0084) : normalisé par `normaliserPreferences`.
  preferences: json("preferences").$type<AgentPreferences>().notNull().default({
    activityDays: 30,
    notifyBrowser: false,
    showPlan: false,
    timelineDensity: "detailed",
  }),
  // Surcharge spécifique au mode Agent. Si null, hérite du reasoningLevel
  // global de user_preferences.
  reasoningLevel: varchar("reasoningLevel", { enum: REASONING_LEVELS }),
  toolPolicies: json("toolPolicies")
    .$type<Record<string, ToolPermission>>()
    .notNull()
    .default({}),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type AgentSettings = InferSelectModel<typeof agentSettings>;

// ---------------------------------------------------------------------------
// Fondations Agent (migration 0017) : tâches planifiées, occurrences,
// approbations persistantes, instructions de réorientation.
// ---------------------------------------------------------------------------

// Tâche planifiée Agent : règle en heure LOCALE + fuseau IANA. La prochaine
// échéance est recalculée depuis la règle et le fuseau (jamais une suite de
// dates UTC). Suppression LOGIQUE : les runs passés restent consultables.
export const agentSchedule = pgTable(
  "AgentSchedule",
  {
    agentId: uuid("agentId"),
    config: json("config").$type<AgentScheduleRecord["config"]>().notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    deletedAt: timestamp("deletedAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull(),
    lastError: text("lastError"),
    lastRunAt: timestamp("lastRunAt"),
    modelId: text("modelId").notNull(),
    nextDueAt: timestamp("nextDueAt").notNull(),
    projectId: uuid("projectId"),
    revision: integer("revision").notNull().default(0),
    rule: json("rule").$type<ScheduleRule>().notNull(),
    status: varchar("status", {
      enum: ["active", "paused", "deleted"],
    })
      .notNull()
      .default("active"),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    title: text("title").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    // File d'attente du scheduler : échéances dues, par worker.
    dueIdx: index("AgentSchedule_status_nextDueAt_idx").on(
      table.status,
      table.nextDueAt
    ),
    userIdIdx: index("AgentSchedule_userId_idx").on(table.userId),
  })
);

export type AgentSchedule = InferSelectModel<typeof agentSchedule>;

export const agentScheduleVersion = pgTable(
  "AgentScheduleVersion",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    revision: integer("revision").notNull(),
    scheduleId: uuid("scheduleId")
      .notNull()
      .references(() => agentSchedule.id, { onDelete: "cascade" }),
    snapshot: json("snapshot").$type<AgentScheduleRecord>().notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    scheduleRevisionUnique: uniqueIndex(
      "AgentScheduleVersion_schedule_revision_key"
    ).on(table.scheduleId, table.revision),
  })
);

export type AgentScheduleVersion = InferSelectModel<
  typeof agentScheduleVersion
>;

// Une exécution prévue. UNIQUE(scheduleId, dueAt) garantit l'idempotence : un
// tick rejoué ou deux workers concurrents ne créent jamais deux occurrences.
export const agentScheduleOccurrence = pgTable(
  "AgentScheduleOccurrence",
  {
    attempt: integer("attempt").notNull().default(0),
    claimedAt: timestamp("claimedAt"),
    claimedBy: varchar("claimedBy", { length: 128 }),
    dueAt: timestamp("dueAt").notNull(),
    finishedAt: timestamp("finishedAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    // Lease anti-double-exécution : expirée => reprise après crash.
    leaseUntil: timestamp("leaseUntil"),
    runId: uuid("runId").references(() => agentRun.id, {
      onDelete: "set null",
    }),
    scheduleId: uuid("scheduleId")
      .notNull()
      .references(() => agentSchedule.id, { onDelete: "cascade" }),
    scheduleVersionId: uuid("scheduleVersionId").references(
      () => agentScheduleVersion.id,
      { onDelete: "set null" }
    ),
    status: varchar("status", {
      enum: [
        "pending",
        "claimed",
        "running",
        "waiting",
        "completed",
        "failed",
        "skipped",
      ],
    })
      .notNull()
      .default("pending"),
  },
  (table) => ({
    claimIdx: index("AgentScheduleOccurrence_status_leaseUntil_idx").on(
      table.status,
      table.leaseUntil
    ),
    occurrenceUnique: uniqueIndex(
      "AgentScheduleOccurrence_scheduleId_dueAt_key"
    ).on(table.scheduleId, table.dueAt),
    runIdIdx: index("AgentScheduleOccurrence_runId_idx").on(table.runId),
  })
);

export type AgentScheduleOccurrence = InferSelectModel<
  typeof agentScheduleOccurrence
>;

// Approbation persistante liée à un appel d'outil et à SES paramètres exacts
// (hash sha256 canonique) : toute modification de paramètres l'invalide.
export const approvalRequest = pgTable(
  "ApprovalRequest",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    decidedAt: timestamp("decidedAt"),
    denyReason: text("denyReason"),
    expiresAt: timestamp("expiresAt").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    params: json("params").$type<Record<string, unknown>>().notNull(),
    paramsHash: varchar("paramsHash", { length: 64 }).notNull(),
    runId: uuid("runId")
      .notNull()
      .references(() => agentRun.id, { onDelete: "cascade" }),
    status: varchar("status", {
      enum: ["pending", "approved", "denied", "expired"],
    })
      .notNull()
      .default("pending"),
    stepId: uuid("stepId"),
    // Identifiant de l'appel d'outil côté fournisseur : une demande par appel,
    // relue à la reprise sans dépendre de ce que transmet le client.
    toolCallId: text("toolCallId"),
    toolExecutionId: uuid("toolExecutionId"),
    toolId: text("toolId").notNull(),
  },
  (table) => ({
    pendingIdx: index("ApprovalRequest_runId_status_idx").on(
      table.runId,
      table.status
    ),
    toolCallIdx: uniqueIndex("ApprovalRequest_runId_toolCallId_key").on(
      table.runId,
      table.toolCallId
    ),
  })
);

export type ApprovalRequest = InferSelectModel<typeof approvalRequest>;

// Réorientations utilisateur : file ORDONNÉE (seq) appliquée au prochain
// point sûr, protégée par la révision optimiste du run.
export const agentRunInstruction = pgTable(
  "AgentRunInstruction",
  {
    appliedAt: timestamp("appliedAt"),
    appliedStepIndex: integer("appliedStepIndex"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    runId: uuid("runId")
      .notNull()
      .references(() => agentRun.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    status: varchar("status", {
      enum: ["pending", "applied", "discarded"],
    })
      .notNull()
      .default("pending"),
    stopRequested: boolean("stopRequested").notNull().default(false),
    text: text("text").notNull(),
  },
  (table) => ({
    pendingIdx: index("AgentRunInstruction_runId_status_seq_idx").on(
      table.runId,
      table.status,
      table.seq
    ),
  })
);

export type AgentRunInstruction = InferSelectModel<typeof agentRunInstruction>;

// Questionnaire posé par un outil d'attente utilisateur (ask_user) : les
// questions servent de contrat validé côté serveur, et la réponse est liée au
// ToolCall exact. Après refresh ou fermeture de l'application, la demande et sa
// réponse restent lisibles ; la réponse est validée puis réinjectée dans le
// même AgentRun.
export const agentUserInputRequest = pgTable(
  "AgentUserInputRequest",
  {
    answeredAt: timestamp("answeredAt"),
    answeredBy: text("answeredBy"),
    answers: json("answers").$type<unknown>(),
    chatId: uuid("chatId").notNull(),
    context: text("context"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    expiresAt: timestamp("expiresAt").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    questions: json("questions").$type<unknown>().notNull(),
    // Empreinte canonique des questions affichées : le questionnaire ne peut
    // pas être modifié après présentation sans invalider la réponse.
    questionsHash: varchar("questionsHash", { length: 64 }).notNull(),
    revision: integer("revision").notNull().default(0),
    runId: uuid("runId")
      .notNull()
      .references(() => agentRun.id, { onDelete: "cascade" }),
    status: varchar("status", {
      enum: ["pending", "answered", "expired", "cancelled"],
    })
      .notNull()
      .default("pending"),
    stepId: uuid("stepId"),
    title: text("title").notNull(),
    toolCallId: text("toolCallId").notNull(),
    toolExecutionId: uuid("toolExecutionId"),
    toolId: text("toolId").notNull(),
  },
  (table) => ({
    chatStatusIdx: index("AgentUserInputRequest_chatId_status_idx").on(
      table.chatId,
      table.status
    ),
    runStatusIdx: index("AgentUserInputRequest_runId_status_idx").on(
      table.runId,
      table.status
    ),
    toolExecutionKey: uniqueIndex(
      "AgentUserInputRequest_toolExecutionId_key"
    ).on(table.toolExecutionId),
  })
);

export type AgentUserInputRequest = InferSelectModel<
  typeof agentUserInputRequest
>;

/** Image de la galerie du profil social d'un Wakie. */

/**
 * Ami : abonnement d'un compte vers un Wakie public.
 * `ownerUserId` est dénormalisé pour purger sans jointure. La clé est
 * (abonné, Wakie) : on ne suit pas deux fois le même Wakie.
 */

/** Accès d'un Wakie à un espace (un Wakie accède à plusieurs espaces). */

/**
 * Conversation : l'équivalent du « thread » du gabarit. L'identifiant est
 * généré ici (le gabarit le/laissait à Intelligence) et sert de clé aux
 * messages, appels et pages qui s'y rattachent.
 */

/**
 * Message de conversation. `parts` porte les parties du protocole UI (AI SDK) :
 * texte, appels d'outils, demandes d'approbation, résultats. L'historique doit
 * se rejouer à l'identique : la forme est donc stockée, pas reconstruite.
 */

/** Une réponse terminée produit un événement durable, distinct des messages partiels. */

/** Page d'un espace : document éditable, versionné par `revision`. */

/**
 * Conversation attachée à une page pour un Wakie donné.
 *
 * `ready` distingue une conversation « chauffée » (elle connaît la page) d'une
 * conversation simplement liée ; `leaseUntil` réserve la création le temps de
 * l'initialisation, pour que deux onglets ouverts ensemble n'en lancent pas
 * deux.
 */

/**
 * Reçu de revue : garantit qu'un « Approuver et enregistrer » répété ne crée
 * pas deux pages (la clé est la conversation plus l'appel d'outil).
 */

/** Tâche planifiée : une recherche répétée dans une conversation. */

/** Exécution d'une tâche : `id` est le bail, donc une reprise le réutilise. */

/** Journal d'avancement lisible par l'utilisateur (le gabarit l'affichait). */

/** Conversation dans laquelle une tâche récurrente s'exécute. */

/** Mémoire du compte : préférences et contexte qui nourrissent la recherche. */

/** Reçu d'appel vocal : la transcription est conservée pour la reprise. */

/**
 * Capture d'une conversation (résultat mis de côté par le Wakie).
 * Le gabarit la stockait en JSON texte ; ici elle reste un JSONB opaque.
 */

/** Tour conversationnel durable : empêcher un rejeu ou deux générations concurrentes sur une conversation. */

// ─────────────────────────────────────────────
// Formulaires utilisateur & récompenses (migration 0054)
// ─────────────────────────────────────────────

// mAI Tools 1.0.0 — Système central d'applications (migration 0125).
// Convention d'identité canonique : `userId` / `ownerUserId` en `text`
// (`users.id::text`), sans clé étrangère vers l'ancienne table `User` (uuid).
// Les tables historiques (`PluginInstallation`, `UserPlugin`, `McpServer`,
// `IntegrationConnection`, `Agent`) restent intégralement préservées.
// ─────────────────────────────────────────────

export const maiApp = pgTable(
  "App",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "cascade",
    }),
    category: varchar("category", { length: 64 }).notNull().default("outils"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description").notNull().default(""),
    icon: jsonb("icon")
      .$type<{ name?: string; src?: string; type: "image" | "lucide" }>()
      .notNull()
      .default({ name: "Puzzle", type: "lucide" }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", {
      enum: ["community", "bot", "connected"],
      length: 24,
    })
      .notNull()
      .default("community"),
    latestVersion: varchar("latestVersion", { length: 32 })
      .notNull()
      .default("1.0.0"),
    legacyUserPluginId: uuid("legacyUserPluginId"),
    name: varchar("name", { length: 100 }).notNull(),
    ownerUserId: text("ownerUserId").notNull(),
    pendingVersion: varchar("pendingVersion", { length: 32 }),
    publishedVersion: varchar("publishedVersion", { length: 32 }),
    reviewNote: text("reviewNote"),
    reviewStatus: varchar("reviewStatus", {
      enum: ["draft", "pending_review", "published", "rejected"],
      length: 24,
    })
      .notNull()
      .default("draft"),
    reviewedAt: timestamp("reviewedAt", { withTimezone: true }),
    reviewedBy: text("reviewedBy"),
    shareToken: varchar("shareToken", { length: 64 }),
    slug: varchar("slug", { length: 96 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    visibility: varchar("visibility", {
      enum: ["private", "unlisted", "public"],
      length: 16,
    })
      .notNull()
      .default("private"),
  },
  (table) => ({
    agentUniqueIdx: uniqueIndex("App_agentId_key")
      .on(table.agentId)
      .where(sql`${table.agentId} IS NOT NULL`),
    ownerIdx: index("App_ownerUserId_idx").on(table.ownerUserId),
    publicReviewIdx: index("App_visibility_reviewStatus_idx").on(
      table.visibility,
      table.reviewStatus
    ),
    shareTokenUniqueIdx: uniqueIndex("App_shareToken_key")
      .on(table.shareToken)
      .where(sql`${table.shareToken} IS NOT NULL`),
    slugUniqueIdx: uniqueIndex("App_slug_key").on(table.slug),
  })
);

export type MaiApp = InferSelectModel<typeof maiApp>;

export const maiAppVersion = pgTable(
  "AppVersion",
  {
    appId: uuid("appId")
      .notNull()
      .references(() => maiApp.id, { onDelete: "cascade" }),
    changelog: text("changelog").notNull().default(""),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    manifest: jsonb("manifest").$type<Record<string, unknown>>().notNull(),
    permissionsDigest: varchar("permissionsDigest", { length: 64 }).notNull(),
    version: varchar("version", { length: 32 }).notNull(),
  },
  (table) => ({
    appVersionUniqueIdx: uniqueIndex("AppVersion_appId_version_key").on(
      table.appId,
      table.version
    ),
  })
);

export type MaiAppVersion = InferSelectModel<typeof maiAppVersion>;

export const maiAppInstallation = pgTable(
  "AppInstallation",
  {
    appId: uuid("appId").references(() => maiApp.id, { onDelete: "cascade" }),
    appKey: varchar("appKey", { length: 128 }).notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installedVersion: varchar("installedVersion", { length: 32 })
      .notNull()
      .default("1.0.0"),
    isEnabled: boolean("isEnabled").notNull().default(true),
    mcpServerId: uuid("mcpServerId").references(() => mcpServer.id, {
      onDelete: "set null",
    }),
    pendingUpdateVersion: varchar("pendingUpdateVersion", { length: 32 }),
    revokedPermissions: jsonb("revokedPermissions")
      .$type<string[]>()
      .notNull()
      .default([]),
    settings: jsonb("settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sourceKind: varchar("sourceKind", {
      enum: ["native", "community", "connected", "bot", "mcp"],
      length: 24,
    })
      .notNull()
      .default("native"),
    toolPolicies: jsonb("toolPolicies")
      .$type<Record<string, "always_ask" | "session_allow" | "auto_read">>()
      .notNull()
      .default({}),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userAppKeyUniqueIdx: uniqueIndex("AppInstallation_userId_appKey_key").on(
      table.userId,
      table.appKey
    ),
    userIdx: index("AppInstallation_userId_idx").on(table.userId),
  })
);

export type MaiAppInstallation = InferSelectModel<typeof maiAppInstallation>;

export const maiAppInstallationSecret = pgTable(
  "AppInstallationSecret",
  {
    encryptedValue: text("encryptedValue").notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installationId: uuid("installationId")
      .notNull()
      .references(() => maiAppInstallation.id, { onDelete: "cascade" }),
    secretKey: varchar("secretKey", { length: 80 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    installKeyUniqueIdx: uniqueIndex(
      "AppInstallationSecret_installationId_secretKey_key"
    ).on(table.installationId, table.secretKey),
    userIdx: index("AppInstallationSecret_userId_idx").on(table.userId),
  })
);

export type MaiAppInstallationSecret = InferSelectModel<
  typeof maiAppInstallationSecret
>;

export const maiAppAuthorSecret = pgTable(
  "AppAuthorSecret",
  {
    appId: uuid("appId")
      .notNull()
      .references(() => maiApp.id, { onDelete: "cascade" }),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    ownerUserId: text("ownerUserId").notNull(),
    secretKey: varchar("secretKey", { length: 80 }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    appKeyUniqueIdx: uniqueIndex("AppAuthorSecret_appId_secretKey_key").on(
      table.appId,
      table.secretKey
    ),
  })
);

export type MaiAppAuthorSecret = InferSelectModel<typeof maiAppAuthorSecret>;

export const maiAppSessionApproval = pgTable(
  "AppSessionApproval",
  {
    appKey: varchar("appKey", { length: 128 }).notNull(),
    chatId: uuid("chatId"),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
    grantedPermissions: jsonb("grantedPermissions")
      .$type<string[]>()
      .notNull()
      .default([]),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    revokedAt: timestamp("revokedAt", { withTimezone: true }),
    runId: uuid("runId"),
    toolId: text("toolId").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    lookupIdx: index("AppSessionApproval_userId_appKey_toolId_idx").on(
      table.userId,
      table.appKey,
      table.toolId
    ),
  })
);

export type MaiAppSessionApproval = InferSelectModel<
  typeof maiAppSessionApproval
>;
