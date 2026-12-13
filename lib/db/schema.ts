import { type InferSelectModel, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  jsonb,
  pgTable,
  primaryKey,
  serial,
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
import type { MaiSearchSourceKey } from "@/lib/search/sources";
import type { SummarySource } from "@/lib/search/summary-stream";

export const project = pgTable(
  "Project",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customInstructions: text("customInstructions"),
    defaultModel: text("defaultModel"),
    description: text("description").default(""),
    icon: text("icon").default("folder"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isArchived: boolean("isArchived").notNull().default(false),
    name: text("name").notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userCreatedIdx: index("Project_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("Project_userId_idx").on(table.userId),
  })
);

export type Project = InferSelectModel<typeof project>;

// ─────────────────────────────────────────────
// Projets partagés (migration 0020) : membres, invitations et fichiers.
// Un Projet devient un espace de travail persistant : le propriétaire conserve
// la ligne "Project" (userId inchangé pour la compatibilité legacy), les
// membres autorisés sont résolus via ProjectMember. Les conversations restent
// référencées par Chat.projectId (une seule copie, jamais dupliquée entre
// comptes) et les fichiers projet pointent vers le stockage cloud MAI (Z1),
// sans copie binaire en base.
// ─────────────────────────────────────────────
export const projectMember = pgTable(
  "ProjectMember",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    invitedBy: text("invitedBy"),
    joinedAt: timestamp("joinedAt").notNull().defaultNow(),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    // Rôles : "owner" (réglages, suppression, invitations) et "member"
    // (contributions). Enum volontairement minimal — de nouveaux rôles
    // pourront être ajoutés plus tard sans refonte.
    role: varchar("role", { enum: ["owner", "member"] })
      .notNull()
      .default("member"),
    // Identité canonique users.id (jamais email/username, contrairement aux
    // champs userId historiques).
    userId: text("userId").notNull(),
  },
  (table) => ({
    projectIdx: index("ProjectMember_projectId_idx").on(table.projectId),
    projectUserUnique: uniqueIndex("ProjectMember_projectId_userId_key").on(
      table.projectId,
      table.userId
    ),
    userIdIdx: index("ProjectMember_userId_idx").on(table.userId),
  })
);

export type ProjectMember = InferSelectModel<typeof projectMember>;

export const projectInvite = pgTable(
  "ProjectInvite",
  {
    // Code URL-safe (nanoid) : sert à la fois de lien partageable
    // (/projects/join/[code]) et de code manuel. Inguessable : aucune donnée
    // privée n'est servie sans session authentifiée, même avec le code.
    code: text("code").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createdBy: text("createdBy").notNull(),
    expiresAt: timestamp("expiresAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    maxUses: integer("maxUses"),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    revokedAt: timestamp("revokedAt"),
    useCount: integer("useCount").notNull().default(0),
  },
  (table) => ({
    codeUnique: uniqueIndex("ProjectInvite_code_key").on(table.code),
    projectIdx: index("ProjectInvite_projectId_idx").on(table.projectId),
  })
);

export type ProjectInvite = InferSelectModel<typeof projectInvite>;

export const projectFile = pgTable(
  "ProjectFile",
  {
    contentType: text("contentType")
      .notNull()
      .default("application/octet-stream"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    // Texte extrait (PDF/DOCX/CSV convertis en texte) borné : injecté dans la
    // requête modèle sous budget, jamais le binaire complet.
    extractedText: text("extractedText"),
    extractionStatus: varchar("extractionStatus", {
      enum: ["pending", "ready", "unsupported", "failed"],
    })
      .notNull()
      .default("pending"),
    fileName: text("fileName").notNull(),
    // Référence du fichier dans le stockage cloud MAI (Z1 Storage) — pas de
    // binaire ici : l'upload proxifie /api/library (même backend).
    fileRef: text("fileRef"),
    fileSize: integer("fileSize"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    projectId: uuid("projectId")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    storageUrl: text("storageUrl").notNull(),
    uploadedBy: text("uploadedBy").notNull(),
  },
  (table) => ({
    projectCreatedIdx: index("ProjectFile_projectId_createdAt_idx").on(
      table.projectId,
      table.createdAt
    ),
  })
);

export type ProjectFile = InferSelectModel<typeof projectFile>;

export const page = pgTable(
  "Page",
  {
    content: text("content").notNull().default(""),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customPrompt: text("customPrompt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    modelId: text("modelId"),
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    revision: integer("revision").notNull().default(1),
    title: text("title").notNull().default("Sans titre"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    // Migration 0102 : volume affiché dans la liste sans relire le contenu.
    wordCount: integer("wordCount").notNull().default(0),
  },
  (table) => ({
    projectIdx: index("Page_projectId_idx").on(table.projectId),
    userIdx: index("Page_userId_idx").on(table.userId),
    userUpdatedIdx: index("Page_userId_updatedAt_idx").on(
      table.userId,
      table.updatedAt
    ),
  })
);

export type Page = InferSelectModel<typeof page>;

// Migration 0103 : un lien public par page, révocable sans supprimer la page.
// Le jeton n'est jamais dérivé de l'identifiant : seul le Main le génère.
export const pageShare = pgTable(
  "PageShare",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    enabled: boolean("enabled").notNull().default(true),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    revokedAt: timestamp("revokedAt"),
    token: varchar("token", { length: 64 }).notNull(),
  },
  (table) => ({
    pageUnique: uniqueIndex("PageShare_pageId_idx").on(table.pageId),
    tokenUnique: uniqueIndex("PageShare_token_idx").on(table.token),
  })
);

export type PageShare = InferSelectModel<typeof pageShare>;

export const pageRevision = pgTable(
  "PageRevision",
  {
    content: text("content").notNull().default(""),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    createdBy: text("createdBy").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    source: varchar("source", {
      enum: ["manual", "assistant", "restore"],
    }).notNull(),
    title: text("title").notNull(),
  },
  (table) => ({
    pageCreatedIdx: index("PageRevision_pageId_createdAt_idx").on(
      table.pageId,
      table.createdAt
    ),
  })
);

export type PageRevision = InferSelectModel<typeof pageRevision>;

export const pageMessage = pgTable(
  "PageMessage",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    parts: json("parts").notNull(),
    role: varchar("role", { enum: ["user", "assistant", "system"] }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pageCreatedIdx: index("PageMessage_pageId_createdAt_idx").on(
      table.pageId,
      table.createdAt
    ),
  })
);

export type PageMessage = InferSelectModel<typeof pageMessage>;

export const pageProposal = pgTable(
  "PageProposal",
  {
    baseHash: text("baseHash").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    ops: jsonb("ops").notNull(),
    pageId: uuid("pageId")
      .notNull()
      .references(() => page.id, { onDelete: "cascade" }),
    resolvedAt: timestamp("resolvedAt"),
    status: varchar("status", {
      enum: ["pending", "accepted", "rejected", "stale"],
    })
      .notNull()
      .default("pending"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pageStatusIdx: index("PageProposal_pageId_status_idx").on(
      table.pageId,
      table.status
    ),
  })
);

export type PageProposal = InferSelectModel<typeof pageProposal>;

export const skill = pgTable(
  "Skill",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isEnabled: boolean("isEnabled").notNull().default(true),
    isPublic: boolean("isPublic").notNull().default(false),
    lastUsedAt: timestamp("lastUsedAt"),
    mcpServerIds: uuid("mcpServerIds").array().notNull().default([]),
    mcpToolFilter: json("mcpToolFilter").notNull().default({}),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    pinned: boolean("pinned").notNull().default(false),
    shareId: text("shareId"),
    tags: text("tags").array().notNull().default([]),
    // Slug du modèle de skill d'origine (ex : « sql-data-analyst »). Unique par
    // utilisateur : l'installation d'un modèle est idempotente. Voir
    // lib/skill-templates (source de vérité) et la migration 0019.
    templateId: text("templateId"),
    tools: json("tools").notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    usageCount: integer("usageCount").notNull().default(0),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).default("v1"),
  },
  (table) => ({
    shareIdIdx: index("Skill_shareId_idx").on(table.shareId),
    // Un lien public désigne UN Skill. Index unique PARTIEL : les Skills
    // privés ont `shareId IS NULL`, et un index complet les refuserait tous
    // sauf un (deux `NULL` sont distincts pour un index, pas pour une
    // contrainte). Une collision de génération devient une erreur, jamais
    // deux Skills servis derrière le même jeton.
    shareIdUnique: uniqueIndex("Skill_shareId_key")
      .on(table.shareId)
      .where(sql`${table.shareId} is not null`),
    userIdIdx: index("Skill_userId_idx").on(table.userId),
    userPinnedIdx: index("Skill_userId_pinned_idx").on(
      table.userId,
      table.pinned
    ),
  })
);

export type Skill = InferSelectModel<typeof skill>;

export const skillVersion = pgTable(
  "SkillVersion",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    mcpServerIds: json("mcpServerIds").notNull().default([]),
    mcpToolFilter: json("mcpToolFilter").notNull().default({}),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    skillId: uuid("skillId")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
    tags: text("tags").array().notNull().default([]),
    tools: json("tools").notNull().default([]),
    userId: text("userId").notNull(),
    versionLabel: varchar("versionLabel", { length: 20 }).default("v1"),
  },
  (table) => ({
    skillIdIdx: index("SkillVersion_skillId_idx").on(table.skillId),
    userIdIdx: index("SkillVersion_userId_idx").on(table.userId),
  })
);

export type SkillVersion = InferSelectModel<typeof skillVersion>;

export const skillUsage = pgTable(
  "SkillUsage",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    invocationCount: integer("invocationCount").notNull().default(0),
    lastInvokedAt: timestamp("lastInvokedAt"),
    skillId: uuid("skillId")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    skillIdIdx: index("SkillUsage_skillId_idx").on(table.skillId),
    skillUserUnique: uniqueIndex("SkillUsage_skillId_userId_key").on(
      table.skillId,
      table.userId
    ),
    userIdIdx: index("SkillUsage_userId_idx").on(table.userId),
  })
);

export type SkillUsage = InferSelectModel<typeof skillUsage>;

export const customCommand = pgTable(
  "CustomCommand",
  {
    actionType: varchar("actionType", {
      enum: ["mcp", "agent", "skill", "prompt", "tools", "navigation"],
    }).notNull(),
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    enabled: boolean("enabled").notNull().default(true),
    icon: text("icon").default("zap"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    kind: varchar("kind", { enum: ["slash", "mention"] }).notNull(),
    name: text("name").notNull(),
    payload: json("payload").notNull().default({}),
    pinned: boolean("pinned").notNull().default(false),
    trigger: varchar("trigger", { length: 32 }).notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    usageCount: integer("usageCount").notNull().default(0),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userIdIdx: index("CustomCommand_userId_idx").on(table.userId),
    userIdKindIdx: index("CustomCommand_userId_kind_idx").on(
      table.userId,
      table.kind
    ),
    userIdKindTriggerIdx: uniqueIndex(
      "CustomCommand_userId_kind_trigger_key"
    ).on(table.userId, table.kind, table.trigger),
  })
);

export type CustomCommand = InferSelectModel<typeof customCommand>;

export const chat = pgTable(
  "Chat",
  {
    agentId: uuid("agentId").references(() => agent.id, {
      onDelete: "set null",
    }),
    archivedAt: timestamp("archivedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    customInstructions: text("customInstructions"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isArchived: boolean("isArchived").notNull().default(false),
    lastMessageAt: timestamp("lastMessageAt").notNull().defaultNow(),

    // Conversation classique (chat) ou exécutée par Agent : évite de dupliquer
    // l'historique, la sidebar et les projets pour le mode Agent.
    mode: varchar("mode", { enum: ["chat", "agent"] })
      .notNull()
      .default("chat"),
    pinned: boolean("pinned").notNull().default(false),
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    publicCreatedAt: timestamp("publicCreatedAt"),
    publicRevokedAt: timestamp("publicRevokedAt"),
    publicTokenHash: varchar("publicTokenHash", { length: 64 }),
    skillId: uuid("skillId").references(() => skill.id, {
      onDelete: "set null",
    }),
    tags: text("tags").array().notNull().default([]),
    temperatureOverride: doublePrecision("temperatureOverride"),
    title: text("title").notNull().default("Nouvelle discussion"),
    userId: text("userId").notNull(),
    visibility: varchar("visibility", { enum: ["public", "private"] })
      .notNull()
      .default("private"),
  },
  (table) => ({
    projectIdx: index("Chat_projectId_idx").on(table.projectId),
    tagsGinIdx: index("Chat_tags_gin_idx").using("gin", table.tags),
    userArchivedIdx: index("Chat_userId_isArchived_idx").on(
      table.userId,
      table.isArchived
    ),
    userCreatedIdx: index("Chat_userId_createdAt_desc_idx").on(
      table.userId,
      table.createdAt
    ),
    userModeIdx: index("Chat_userId_mode_idx").on(table.userId, table.mode),
    userPinnedIdx: index("Chat_userId_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userPinnedLastMessageIdx: index("Chat_userId_pinned_lastMessageAt_idx").on(
      table.userId,
      table.pinned,
      table.lastMessageAt
    ),
    userProjectIdx: index("Chat_userId_projectId_idx").on(
      table.userId,
      table.projectId
    ),
  })
);

export type Chat = InferSelectModel<typeof chat>;

// ─────────────────────────────────────────────
// CONVERSATIONS SÉCURISÉES (migration 0069) : PIN par conversation
// ─────────────────────────────────────────────
//
// TABLE DÉDIÉE, PAS DES COLONNES SUR Chat
//
// `getChatById` sérialise toute la ligne Chat dans plusieurs réponses
// (`GET /api/chats/[id]`, `PATCH`, fork…). Un `pinHash` posé sur Chat aurait
// fuité par ces routes sans qu'aucun appelant ne le demande. La table est
// supprimée en cascade avec la conversation ; une conversation privée ne doit
// jamais conserver de ligne ici (voir `updateChatVisibilityById`).
//
// Le PIN est haché en scrypt salé (`lib/chat/pin-hash.ts`), au format
// auto-descriptif `scrypt$N$r$p$sel$hash`. Les hashes hérités (SHA-256 nu)
// restent vérifiables le temps d'être ré-encodés. Un code de 4 à 6 chiffres
// garde une faible entropie : la limitation des tentatives reste la protection
// contre l'attaque en ligne.
export const chatSecurity = pgTable("ChatSecurity", {
  chatId: uuid("chatId")
    .primaryKey()
    .notNull()
    .references(() => chat.id, { onDelete: "cascade" }),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  pinHash: text("pinHash").notNull(),
  // Horodatage informatif (affichage, audit) : il ne sert PLUS à invalider les
  // cookies de déverrouillage — une horloge qui recule, ou deux mises à jour
  // dans la même milliseconde, rendaient la comparaison inopérante.
  pinUpdatedAt: timestamp("pinUpdatedAt").notNull().defaultNow(),
  // Version monotone du PIN, incrémentée à chaque changement ou suppression.
  // Les jetons de déverrouillage portent cette valeur et la comparent
  // strictement.
  pinVersion: integer("pinVersion").notNull().default(1),
  resetAttempts: integer("resetAttempts").notNull().default(0),
  resetCodeExpiresAt: timestamp("resetCodeExpiresAt"),
  resetCodeHash: text("resetCodeHash"),
  resetLastSentAt: timestamp("resetLastSentAt"),
});

export type ChatSecurity = InferSelectModel<typeof chatSecurity>;

// Propositions de modifications ciblées d'un Artifact par l'IA. Une proposal
// décrit un patch typé (lib/artifacts/patch.ts) généré contre un état précis
// du document (baseHash) : elle n'est JAMAIS appliquée implicitement —// l'utilisateur accepte ou refuse explicitement. Le contenu du document reste
// dans Document ; cette table ne porte que des métadonnées de patch.
export const documentProposal = pgTable(
  "DocumentProposal",
  {
    // Hash FNV-1a du contenu de référence (lib/artifacts/hash.ts) : si le
    // document a changé entre la génération et l'acceptation, la proposal
    // est marquée stale au lieu d'écraser les modifications utilisateur.
    baseHash: text("baseHash").notNull(),
    chatId: uuid("chatId").references(() => chat.id, { onDelete: "set null" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    documentId: uuid("documentId").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    // Ops sérialisées au format strict DocumentPatchOp[] (jsonb).
    ops: jsonb("ops").notNull(),
    resolvedAt: timestamp("resolvedAt"),
    status: varchar("status", {
      enum: ["pending", "accepted", "rejected", "stale"],
    })
      .notNull()
      .default("pending"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    documentStatusIdx: index("DocumentProposal_documentId_status_idx").on(
      table.documentId,
      table.status
    ),
    userCreatedIdx: index("DocumentProposal_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
  })
);

export type DocumentProposal = InferSelectModel<typeof documentProposal>;

export const message = pgTable(
  "Message_v2",
  {
    attachments: json("attachments").notNull().default([]),
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
    parts: json("parts").notNull(),
    role: varchar("role").notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("Message_v2_chatId_createdAt_id_idx").on(
      table.chatId,
      table.createdAt,
      table.id
    ),
  })
);

export const DBMessage = message;
export type DBMessage = InferSelectModel<typeof message>;

export const vote = pgTable(
  "Vote_v2",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    isUpvoted: boolean("isUpvoted").notNull(),
    messageId: text("messageId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.chatId, table.messageId] }),
  })
);

export type Vote = InferSelectModel<typeof vote>;

export const document = pgTable(
  "Document",
  {
    content: text("content"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").notNull().defaultRandom(),
    kind: varchar("text", {
      enum: ["text", "code", "image", "sheet", "html"],
    })
      .notNull()
      .default("text"),
    // Rattachement facultatif d'un livrable à un projet : un résultat Agent
    // peut être conservé dans le projet sélectionné, sans changer de table.
    projectId: uuid("projectId").references(() => project.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    idUserCreatedIdx: index("Document_id_userId_createdAt_idx").on(
      table.id,
      table.userId,
      table.createdAt
    ),
    pk: primaryKey({ columns: [table.id, table.createdAt] }),
    projectIdx: index("Document_projectId_idx").on(table.projectId),
  })
);

export type Document = InferSelectModel<typeof document>;

export const suggestion = pgTable(
  "Suggestion",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description"),
    documentCreatedAt: timestamp("documentCreatedAt").notNull(),
    documentId: uuid("documentId").notNull(),
    id: uuid("id").notNull().defaultRandom(),
    isResolved: boolean("isResolved").notNull().default(false),
    originalText: text("originalText").notNull(),
    suggestedText: text("suggestedText").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    docUserCreatedIdx: index("Suggestion_documentId_userId_createdAt_idx").on(
      table.documentId,
      table.userId,
      table.createdAt
    ),
    documentRef: foreignKey({
      columns: [table.documentId, table.documentCreatedAt],
      foreignColumns: [document.id, document.createdAt],
    }),
    pk: primaryKey({ columns: [table.id] }),
  })
);

export type Suggestion = InferSelectModel<typeof suggestion>;

export const stream = pgTable(
  "Stream",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
  },
  (table) => ({
    chatCreatedIdx: index("Stream_chatId_createdAt_idx").on(
      table.chatId,
      table.createdAt
    ),
    chatRef: foreignKey({
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }),
    pk: primaryKey({ columns: [table.id] }),
  })
);

export type Stream = InferSelectModel<typeof stream>;

export const usageEvent = pgTable(
  "UsageEvent",
  {
    // Conversation à l'origine de l'appel (migration 0033). Volontairement
    // SANS clé étrangère vers `Chat.id` : les lignes de planification peuvent
    // être écrites avant que la conversation ne soit persistée, et une FK les
    // refuserait. Historique non backfillable → `chatId` peut être nul, la
    // page Statistiques lit donc `COALESCE` côté requête.
    chatId: uuid("chatId"),
    // Mode et projet de la conversation, FONDUS au moment de l'appel
    // (migration 0035). Sans ces deux colonnes, les filtres « mode » et
    // « projet » de la page Statistiques doivent joindre `Chat` — et cette
    // jointure disparaît avec la conversation : supprimer un chat faisait
    // baisser le total de tokens. Dénormalisé, ce n'est pas une redondance
    // mais la seule source qui survit à la suppression ; `Chat.projectId` est
    // de plus en `ON DELETE SET NULL`, donc l'autre source perd l'information
    // dès qu'un projet est supprimé. Volontairement sans clé étrangère :
    // l'écriture est sur le chemin critique du quota.
    chatMode: varchar("chatMode", { enum: ["chat", "agent"] }),
    chatProjectId: uuid("chatProjectId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: text("id").primaryKey().notNull(),
    inputTokens: integer("inputTokens").notNull().default(0),
    isGhostMode: boolean("isGhostMode").notNull().default(false),
    model: text("model"),
    outputTokens: integer("outputTokens").notNull().default(0),
    // Les tokens de réflexion sont un sous-ensemble des tokens de sortie côté
    // fournisseur : ils sont additionnés au quota mais gardés à part, pour que
    // la décomposition reste lisible (migration 0030).
    reasoningTokens: integer("reasoningTokens").notNull().default(0),
    totalTokens: integer("totalTokens").notNull().default(0),
    userId: text("userId").notNull(),
  },
  (table) => ({
    chatIdx: index("UsageEvent_chatId_idx").on(table.chatId),
    userCreatedIdx: index("UsageEvent_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userModeCreatedIdx: index("UsageEvent_userId_chatMode_createdAt_idx").on(
      table.userId,
      table.chatMode,
      table.createdAt
    ),
  })
);
export type UsageEvent = InferSelectModel<typeof usageEvent>;

export const tokenBlacklist = pgTable("token_blacklist", {
  expiresAt: timestamp("expires_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at").notNull().defaultNow(),
  token: text("token").primaryKey().notNull(),
});

export type TokenBlacklist = InferSelectModel<typeof tokenBlacklist>;

export const userTotp = pgTable("user_totp", {
  backupCodes: text("backup_codes").array().notNull().default([]),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  secret: text("secret").notNull(),
  userId: text("user_id").primaryKey().notNull(),
  verified: boolean("verified").notNull().default(false),
  verifiedAt: timestamp("verified_at"),
});

export type UserTotp = InferSelectModel<typeof userTotp>;

export const weeklySpeechUsage = pgTable(
  "weekly_speech_usage",
  {
    requestsCount: integer("requests_count").notNull().default(0),
    tokensUsed: bigint("tokens_used", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    userId: text("user_id").notNull(),
    weekStart: date("week_start").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.weekStart] }),
    userIdIdx: index("weekly_speech_usage_user_id_idx").on(table.userId),
    userWeekUnique: uniqueIndex("weekly_speech_usage_user_week_idx").on(
      table.userId,
      table.weekStart
    ),
    weekStartIdx: index("weekly_speech_usage_week_start_idx").on(
      table.weekStart
    ),
  })
);

export type WeeklySpeechUsage = InferSelectModel<typeof weeklySpeechUsage>;

export const mprojectsSpeechGenerations = pgTable(
  "mprojects_speech_generations",
  {
    audioUrl: text("audio_url"),
    characterCount: integer("character_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    id: serial("id").primaryKey().notNull(),
    inputText: text("input_text").notNull(),
    model: text("model").notNull().default("heygen/heygen-voice-1-turbo:free"),
    pinned: boolean("pinned").notNull().default(false),
    status: text("status").notNull().default("completed"),
    title: text("title"),
    tokensCount: integer("tokens_count").notNull().default(0),
    userId: text("user_id").notNull(),
    voice: text("voice").default("nadine"),
  },
  (table) => ({
    createdAtIdx: index("mprojects_speech_generations_created_at_idx").on(
      table.createdAt
    ),
    pinnedIdx: index("mprojects_speech_generations_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userIdIdx: index("mprojects_speech_generations_user_id_idx").on(
      table.userId
    ),
  })
);

export type MprojectsSpeechGenerations = InferSelectModel<
  typeof mprojectsSpeechGenerations
>;

export const mprojectsImageGenerations = pgTable(
  "mprojects_image_generations",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    height: integer("height").notNull().default(1024),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    imageUrl: text("image_url").notNull(),
    model: text("model").notNull().default("black-forest-labs/flux-schnell"),
    negativePrompt: text("negative_prompt"),
    pinned: boolean("pinned").notNull().default(false),
    prompt: text("prompt").notNull(),
    status: text("status").notNull().default("completed"),
    title: text("title"),
    userId: text("user_id").notNull(),
    width: integer("width").notNull().default(1024),
  },
  (table) => ({
    createdAtIdx: index("mprojects_image_generations_created_at_idx").on(
      table.createdAt
    ),
    pinnedIdx: index("mprojects_image_generations_pinned_idx").on(
      table.userId,
      table.pinned
    ),
    userIdIdx: index("mprojects_image_generations_user_id_idx").on(
      table.userId
    ),
  })
);

export type MprojectsImageGenerations = InferSelectModel<
  typeof mprojectsImageGenerations
>;

export const mprojectsApiKeys = pgTable(
  "mprojects_api_keys",
  {
    apiKey: text("api_key").notNull(),
    createdAt: timestamp("created_at").defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("is_active").default(true),
    // Migration 0106 : partie publique de la clé (référence affichable) et
    // quatre derniers caractères. `apiKey` ne contient plus le secret mais son
    // empreinte SHA-256 pour les clés créées après la migration.
    keyLast4: text("key_last4"),
    keyName: text("key_name"),
    keyPrefix: text("key_prefix"),
    lastUsedAt: timestamp("last_used_at"),
    maxLimit: integer("max_limit"),
    plan: text("plan"),
    requestCount: integer("request_count").default(0),
    // Migration 0105 : début de la période hebdomadaire du compteur, pour que
    // la réservation puisse remettre à zéro un compteur périmé (lundi 00:00 UTC).
    usagePeriodStart: date("usage_period_start"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    apiKeyIdx: index("mprojects_api_keys_api_key_idx").on(table.apiKey),
    keyPrefixIdx: index("mprojects_api_keys_key_prefix_idx").on(
      table.keyPrefix
    ),
    userIdIdx: index("mprojects_api_keys_user_id_idx").on(table.userId),
  })
);

export type MprojectsApiKey = InferSelectModel<typeof mprojectsApiKeys>;

export const mcpServer = pgTable(
  "McpServer",
  {
    args: json("args").notNull().default([]),
    authConfig: json("authConfig").notNull().default({}),
    authType: varchar("authType", {
      enum: ["none", "bearer", "basic", "oauth2", "custom_headers"],
    })
      .notNull()
      .default("none"),
    avgLatencyMs: integer("avgLatencyMs").notNull().default(0),
    callCount: integer("callCount").notNull().default(0),
    command: text("command"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    env: json("env").notNull().default({}),
    headers: json("headers").notNull().default({}),
    icon: text("icon").default("server"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    lastCallAt: timestamp("lastCallAt"),
    lastSyncAt: timestamp("lastSyncAt"),
    name: text("name").notNull(),
    rateLimitPerMin: integer("rateLimitPerMin").notNull().default(60),
    requireApproval: varchar("requireApproval", {
      enum: ["always_allow", "ask_permission", "write_only"],
    })
      .notNull()
      .default("write_only"),
    // Slug du modèle MCP d'origine (ex : « github »), vide pour un serveur
    // ajouté à la main. Unique par utilisateur : installer deux fois le même
    // modèle réutilise le serveur existant (voir lib/mcp-templates/install).
    templateId: text("templateId"),
    timeoutMs: integer("timeoutMs").notNull().default(15_000),
    toolOverrides: json("toolOverrides").notNull().default({}),
    toolsCache: json("toolsCache").notNull().default([]),
    transport: varchar("transport", {
      enum: ["sse", "http", "stdio", "websocket"],
    })
      .notNull()
      .default("sse"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    uptimeStatus: varchar("uptimeStatus", { length: 20 })
      .notNull()
      .default("unknown"),
    url: text("url"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userEnabledIdx: index("McpServer_userId_isEnabled_idx").on(
      table.userId,
      table.isEnabled
    ),
    userIdIdx: index("McpServer_userId_idx").on(table.userId),
  })
);

export type McpServer = InferSelectModel<typeof mcpServer>;

export const mcpLog = pgTable(
  "McpLog",
  {
    actionType: varchar("actionType", {
      enum: ["read", "write", "delete", "execute", "other"],
    })
      .notNull()
      .default("read"),
    approvalStatus: varchar("approvalStatus", {
      enum: ["pending", "approved", "denied", "auto_approved"],
    })
      .notNull()
      .default("auto_approved"),
    chatId: uuid("chatId"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    durationMs: integer("durationMs").default(0),
    error: text("error"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    inputPayload: json("inputPayload"),
    outputPayload: json("outputPayload"),
    serverId: uuid("serverId").references(() => mcpServer.id, {
      onDelete: "cascade",
    }),
    serverName: text("serverName").notNull(),
    toolName: text("toolName").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    createdAtIdx: index("McpLog_createdAt_idx").on(table.createdAt),
    serverIdIdx: index("McpLog_serverId_idx").on(table.serverId),
    userIdIdx: index("McpLog_userId_idx").on(table.userId),
  })
);

export type McpLog = InferSelectModel<typeof mcpLog>;

export const notification = pgTable(
  "Notification",
  {
    body: text("body"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    dedupeKey: text("dedupeKey"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isRead: boolean("isRead").notNull().default(false),
    link: text("link"),
    // Origine de l'événement : l'application qui l'a produit. `mai` par
    // défaut — une notification créée sans origine explicite est une
    // notification mAI, comme avant l'unification.
    origin: varchar("origin", { length: 20 }).notNull().default("mai"),
    sourceId: text("sourceId"),
    // Charge utile propre à la source (acteur, url, conversation, vignette…).
    sourceMeta: jsonb("sourceMeta"),
    title: text("title").notNull(),
    type: varchar("type", {
      enum: [
        "ai_response",
        "project_created",
        "mcp_created",
        "mcp_access_request",
        "news",
        "planning_task_completed",
        "project_member_joined",
        "quota_warning",
        "agent_run_finished",
        "agent_run_failed",
        "agent_approval_required",
        "agent_user_input_required",
        "vibe_like",
        "vibe_repost",
        "vibe_reply",
        "vibe_mention",
        "vibe_quote",
        "vibe_follow",
        "vibe_dm",
        "vibe_ai_digest",
        "vibe_system",
        "quizzly_reminder",
        "quizzly_league",
        "quizzly_gift",
        "quizzly_streak",
      ],
    }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    createdAtIdx: index("Notification_createdAt_idx").on(table.createdAt),
    dedupeUnique: uniqueIndex("Notification_userId_dedupeKey_key").on(
      table.userId,
      table.dedupeKey
    ),
    // Un seul événement par (origine, identifiant source) : c'est ce qui
    // rend la réplication idempotente. L'index est PARTIEL : les
    // notifications natives de mAI n'ont pas de `sourceId`, et un index
    // unique complet les refuserait (deux `NULL` sont distincts en SQL
    // pour un index, mais pas pour une contrainte `UNIQUE`).
    originSourceUnique: uniqueIndex("Notification_origin_sourceId_key")
      .on(table.origin, table.sourceId)
      .where(sql`${table.sourceId} is not null`),
    userIdIdx: index("Notification_userId_idx").on(table.userId),
    userOriginCreatedIdx: index("Notification_userId_origin_createdAt_idx").on(
      table.userId,
      table.origin,
      table.createdAt
    ),
    userReadIdx: index("Notification_userId_isRead_idx").on(
      table.userId,
      table.isRead
    ),
    userTypeIdx: index("Notification_userId_type_idx").on(
      table.userId,
      table.type
    ),
  })
);

export type Notification = InferSelectModel<typeof notification>;

export const userNotificationPrefs = pgTable("user_notification_prefs", {
  // Canaux Agent : in-app est toujours actif pour les événements importants ;
  // email et push restent désactivés tant que l'infrastructure mAI n'est pas
  // confirmée (aucune clé utilisateur, jamais les connexions Gmail).
  agentApprovalRequired: boolean("agentApprovalRequired")
    .notNull()
    .default(true),
  agentEmailEnabled: boolean("agentEmailEnabled").notNull().default(false),
  agentPushEnabled: boolean("agentPushEnabled").notNull().default(false),
  agentRunFailed: boolean("agentRunFailed").notNull().default(true),
  agentRunFinished: boolean("agentRunFinished").notNull().default(true),
  agentUserInputRequired: boolean("agentUserInputRequired")
    .notNull()
    .default(true),
  aiResponse: boolean("aiResponse").notNull().default(true),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  emailDigestFrequency: varchar("emailDigestFrequency", {
    enum: ["off", "daily", "weekly"],
    length: 16,
  })
    .notNull()
    .default("off"),
  enabled: boolean("enabled").notNull().default(false),
  lastDigestSentAt: timestamp("lastDigestSentAt"),
  mcpAccessRequest: boolean("mcpAccessRequest").notNull().default(true),
  mcpCreated: boolean("mcpCreated").notNull().default(true),
  news: boolean("news").notNull().default(true),
  planningTaskCompleted: boolean("planningTaskCompleted")
    .notNull()
    .default(true),
  projectCreated: boolean("projectCreated").notNull().default(true),
  pushEnabled: boolean("pushEnabled").notNull().default(false),
  quotaWarning: boolean("quotaWarning").notNull().default(true),
  regenerateMode: varchar("regenerateMode", {
    enum: ["truncate", "fork"],
  })
    .notNull()
    .default("truncate"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type UserNotificationPrefs = InferSelectModel<
  typeof userNotificationPrefs
>;

/**
 * Souscriptions Web Push par navigateur/appareil.
 * Les clés `p256dh`/`auth` sont chiffrées au repos via `MCP_ENCRYPTION_KEY`.
 */
export const pushSubscription = pgTable(
  "push_subscriptions",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    disabledAt: timestamp("disabled_at"),
    endpoint: text("endpoint").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    keysEncrypted: text("keys_encrypted").notNull(),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    userAgent: text("user_agent"),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    endpointUniqueIdx: uniqueIndex("push_subscriptions_endpoint_key").on(
      table.endpoint
    ),
    userIdx: index("push_subscriptions_user_id_idx").on(table.userId),
  })
);

export type PushSubscriptionRow = InferSelectModel<typeof pushSubscription>;

/**
 * Alertes de veille mAI Search (exécution événementielle QStash uniquement).
 */
export const maiSearchAlert = pgTable(
  "mai_search_alerts",
  {
    createdAt: timestamp("created_at").notNull().defaultNow(),
    enabled: boolean("enabled").notNull().default(true),
    frequency: varchar("frequency", {
      enum: ["daily", "weekly"],
      length: 16,
    })
      .notNull()
      .default("daily"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lang: varchar("lang", { length: 16 }).notNull().default("fr"),
    lastDigestHashes: jsonb("last_digest_hashes")
      .$type<string[]>()
      .notNull()
      .default([]),
    lastDigestPreview: jsonb("last_digest_preview")
      .$type<Array<{ title: string; url: string }>>()
      .notNull()
      .default([]),
    lastRunAt: timestamp("last_run_at"),
    nextRunAt: timestamp("next_run_at").notNull(),
    pauseReason: text("pause_reason"),
    query: text("query").notNull(),
    resultCount: integer("result_count").notNull().default(10),
    sources: jsonb("sources")
      .$type<string[]>()
      .notNull()
      .default(["web", "news"]),
    timezone: varchar("timezone", { length: 64 })
      .notNull()
      .default("Europe/Paris"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    userId: text("user_id").notNull(),
  },
  (table) => ({
    nextRunEnabledIdx: index("mai_search_alerts_next_run_enabled_idx")
      .on(table.nextRunAt)
      .where(sql`${table.enabled} = true`),
    userIdx: index("mai_search_alerts_user_id_idx").on(table.userId),
  })
);

export type MaiSearchAlertRow = InferSelectModel<typeof maiSearchAlert>;

export const userPreferences = pgTable("user_preferences", {
  customInstructions: text("customInstructions").notNull().default(""),
  customInstructionsEnabled: boolean("customInstructionsEnabled")
    .notNull()
    .default(false),
  defaultAgentId: uuid("defaultAgentId"),
  // Application ouverte par défaut (menu favori) : mAI, Site, Vibe ou Code.
  // Catalogue et normalisation fail-safe : lib/apps/catalog.ts.
  defaultApp: varchar("defaultApp", { length: 20 }).notNull().default("mai"),
  defaultAudioModel: text("defaultAudioModel")
    .notNull()
    .default("heygen/heygen-voice-1-turbo:free"),
  defaultAudioSpeed: doublePrecision("defaultAudioSpeed")
    .notNull()
    .default(1.0),
  defaultAudioVoice: varchar("defaultAudioVoice", { length: 100 })
    .notNull()
    .default("nadine"),
  defaultChatModel: text("defaultChatModel"),
  defaultChatVisibility: varchar("defaultChatVisibility", { length: 20 })
    .notNull()
    .default("private"),
  // Mode ouvert au clic sur Création ; les anciennes préférences restent valides.
  defaultCreationMode: varchar("defaultCreationMode", { length: 20 })
    .notNull()
    .default("image"),
  // Locale BCP-47 de la dictée vocale ; `auto` = langue du navigateur.
  // Liste de référence et repli : lib/i18n/languages.ts.
  defaultDictationLanguage: varchar("defaultDictationLanguage", { length: 20 })
    .notNull()
    .default("auto"),
  defaultImageModel: text("defaultImageModel")
    .notNull()
    .default("black-forest-labs/flux-1.1-pro"),
  defaultImageSize: varchar("defaultImageSize", { length: 50 })
    .notNull()
    .default("1024x1024"),
  defaultTemperature: doublePrecision("defaultTemperature")
    .notNull()
    .default(0.7),
  defaultTopP: doublePrecision("defaultTopP").notNull().default(0.9),
  // Cible DeepL du bouton « Traduire » sur une réponse de l'IA.
  defaultTranslationLanguage: varchar("defaultTranslationLanguage", {
    length: 10,
  })
    .notNull()
    .default("EN"),
  ghostMemoryEnabled: boolean("ghostMemoryEnabled").notNull().default(false),
  // Police de lecture des Pages (migration 0080). Elle ne se copie pas sur
  // le document : le texte sans marque la suit, y compris sur une page déjà
  // écrite. Une valeur illisible vaut « sans ».
  pagesDefaultFont: varchar("pagesDefaultFont", { length: 10 })
    .notNull()
    .default("sans"),
  // Modèle et consigne copiés sur chaque page nouvelle (migration 0076).
  // Un modèle vide laisse la page suivre le modèle du compte. La consigne
  // vide signifie « pas de consigne propre ».
  pagesDefaultModel: text("pagesDefaultModel"),
  pagesDefaultPrompt: text("pagesDefaultPrompt").notNull().default(""),
  reasoningLevel: varchar("reasoningLevel", { enum: REASONING_LEVELS })
    .notNull()
    .default("medium"),
  // Préférences de recherche mAI Search (migration 0062).
  // Langue de l'encyclopédie et des recherches (fr | en | de | es | it) :
  // normalisée par `normalizeMaiSearchLanguage`, une valeur illisible vaut
  // « fr ».
  searchLanguage: varchar("searchLanguage", { length: 10 })
    .notNull()
    .default("fr"),
  // Nombre de résultats renvoyés par une recherche (5 à 25). La borne
  // supérieure existe aussi comme contrainte en base : un client qui
  // triche ne doit pas pouvoir siphonner le quota du moteur.
  searchResultCount: integer("searchResultCount").notNull().default(10),
  // Filtre de sécurité des résultats (low | medium | strict) : même
  // vocabulaire que le filtre de contenu de Vibe.
  searchSafetyLevel: varchar("searchSafetyLevel", { length: 20 })
    .notNull()
    .default("medium"),
  // Sources activées dans mAI Search (web, news, images, videos,
  // wikipedia, github, arxiv). Une liste illisible ou vide vaut TOUTES les
  // sources : ne rien chercher n'est jamais l'intention d'un réglage
  // corrompu.
  searchSources: jsonb("searchSources")
    .notNull()
    .default([
      "web",
      "news",
      "images",
      "videos",
      "wikipedia",
      "github",
      "arxiv",
    ] as MaiSearchSourceKey[]),
  // Modèle de synthèse par défaut dans mAI Search (migration 0098).
  // Null signifie « modèle souverain par défaut (mAI-2.5 Omni) ».
  searchSummaryModel: text("searchSummaryModel"),
  showAgentChatIcons: boolean("showAgentChatIcons").notNull().default(true),
  theme: varchar("theme", { length: 10 }).notNull().default("system"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});

export type UserPreferences = InferSelectModel<typeof userPreferences>;

// Tables historiques des catalogues de modèles, alimentées par d'anciens
// fichiers de seed supprimés. Les catalogues sont désormais statiques et
// versionnés (lib/skill-templates, lib/mcp-templates) : ces tables ne sont plus
// lues ni écrites, et sont conservées uniquement pour ne pas casser les
// environnements existants (voir migration 0019).
export const skillTemplate = pgTable(
  "SkillTemplate",
  {
    color: varchar("color", { length: 7 }).default("#6366f1"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("sparkles"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(true),
    name: text("name").notNull(),
    parameters: json("parameters").notNull().default([]),
    tags: text("tags").array().notNull().default([]),
    tools: json("tools").notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    isPublicIdx: index("SkillTemplate_isPublic_idx").on(table.isPublic),
    nameIdx: index("SkillTemplate_name_idx").on(table.name),
  })
);
export type SkillTemplate = InferSelectModel<typeof skillTemplate>;

export const mcpTemplate = pgTable(
  "McpTemplate",
  {
    args: text("args"),
    authType: varchar("authType", {
      enum: ["none", "bearer", "basic", "oauth2", "custom_headers"],
    }).default("none"),
    command: text("command"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    icon: text("icon").default("server"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isPublic: boolean("isPublic").notNull().default(true),
    name: text("name").notNull(),
    tags: text("tags").array().notNull().default([]),
    transport: varchar("transport", {
      enum: ["sse", "http", "stdio", "websocket"],
    }).default("sse"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    url: text("url"),
  },
  (table) => ({
    isPublicIdx: index("McpTemplate_isPublic_idx").on(table.isPublic),
    nameIdx: index("McpTemplate_name_idx").on(table.name),
  })
);
export type McpTemplate = InferSelectModel<typeof mcpTemplate>;

export const mcpServerSecret = pgTable(
  "mcp_server_secret",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    key: text("key").notNull(),
    kind: varchar("kind", {
      enum: ["env", "auth", "header", "arg"],
    }).notNull(),
    serverId: uuid("serverId")
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    kindIdx: index("mcp_server_secret_kind_idx").on(table.kind),
    serverIdIdx: index("mcp_server_secret_serverId_idx").on(table.serverId),
    unique: uniqueIndex("mcp_server_secret_unique_idx").on(
      table.serverId,
      table.kind,
      table.key
    ),
    userIdIdx: index("mcp_server_secret_userId_idx").on(table.userId),
  })
);
export type McpServerSecret = InferSelectModel<typeof mcpServerSecret>;

export const userMcpPrefs = pgTable("user_mcp_prefs", {
  allowStdio: boolean("allowStdio").notNull().default(false),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  defaultRateLimitPerMin: integer("defaultRateLimitPerMin")
    .notNull()
    .default(60),
  defaultRequireApproval: varchar("defaultRequireApproval", {
    enum: ["always_allow", "write_only", "ask_permission"],
  })
    .notNull()
    .default("write_only"),
  defaultTimeoutMs: integer("defaultTimeoutMs").notNull().default(15_000),
  globalKillSwitch: boolean("globalKillSwitch").notNull().default(false),
  retentionDays: integer("retentionDays").notNull().default(30),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").primaryKey().notNull(),
});
export type UserMcpPrefs = InferSelectModel<typeof userMcpPrefs>;

export const pluginInstallation = pgTable(
  "PluginInstallation",
  {
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    installedAt: timestamp("installedAt").notNull().defaultNow(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    pluginId: varchar("pluginId", { length: 64 }).notNull(),
    settings: json("settings").notNull().default({}),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).notNull().default("1.0.0"),
  },
  (table) => ({
    userIdIdx: index("PluginInstallation_userId_idx").on(table.userId),
    userPluginUnique: uniqueIndex("PluginInstallation_userId_pluginId_key").on(
      table.userId,
      table.pluginId
    ),
  })
);

export type PluginInstallation = InferSelectModel<typeof pluginInstallation>;

// Plugin créé par l'utilisateur (migration 0070).
//
// Le catalogue `lib/plugins` reste la liste des plugins mAI. Cette table porte
// ce que le compte ajoute lui-même : un serveur MCP distant, ou une application
// OAuth dont il fournit les URL et le client. Les secrets (jeton bearer, secret
// client, jeton d'accès) ne sont pas ici : ils vivent chiffrés dans
// `UserPluginSecret`, ou, pour un serveur MCP, dans `mcp_server_secret`.
//
// `mcpServerId` relie le plugin au serveur déjà exécuté par le moteur MCP. Les
// Skills qui citent cet identifiant continuent de le trouver. La migration
// recopie chaque `McpServer` existant dans une ligne de cette table.
export const userPlugin = pgTable(
  "UserPlugin",
  {
    apiBaseUrl: text("apiBaseUrl"),
    authorizeUrl: text("authorizeUrl"),
    authType: varchar("authType", { length: 20 }),
    clientId: text("clientId"),
    connectedAccount: text("connectedAccount"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").notNull().default(""),
    hosts: json("hosts").notNull().default([]),
    icon: text("icon").notNull().default("Puzzle"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    kind: varchar("kind", { enum: ["mcp", "oauth"], length: 16 }).notNull(),
    mcpServerId: uuid("mcpServerId"),
    name: text("name").notNull(),
    rateLimitPerMin: integer("rateLimitPerMin").notNull().default(60),
    requireApproval: varchar("requireApproval", { length: 20 })
      .notNull()
      .default("write_only"),
    scopes: text("scopes").notNull().default(""),
    timeoutMs: integer("timeoutMs").notNull().default(15_000),
    tokenUrl: text("tokenUrl"),
    transport: varchar("transport", { length: 16 }),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    url: text("url"),
    userId: text("userId").notNull(),
    version: varchar("version", { length: 20 }).notNull().default("1.0.0"),
  },
  (table) => ({
    mcpServerUnique: uniqueIndex("UserPlugin_mcpServerId_key").on(
      table.mcpServerId
    ),
    userIdIdx: index("UserPlugin_userId_idx").on(table.userId),
  })
);

export type UserPlugin = InferSelectModel<typeof userPlugin>;

export const userPluginSecret = pgTable(
  "UserPluginSecret",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    encryptedValue: text("encryptedValue").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    key: text("key").notNull(),
    kind: varchar("kind", {
      enum: ["env", "auth", "header", "arg"],
    }).notNull(),
    pluginId: uuid("pluginId")
      .notNull()
      .references(() => userPlugin.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pluginIdIdx: index("UserPluginSecret_pluginId_idx").on(table.pluginId),
    unique: uniqueIndex("UserPluginSecret_plugin_kind_key").on(
      table.pluginId,
      table.kind,
      table.key
    ),
    userIdIdx: index("UserPluginSecret_userId_idx").on(table.userId),
  })
);

export type UserPluginSecret = InferSelectModel<typeof userPluginSecret>;

// Connexion d'un compte à une application externe (GitHub, Google Maps,
// YouTube, et les autres connecteurs à jeton). Les jetons sont chiffrés
// (AES-256-GCM, lib/mcp/encryption.ts) ; les
// métadonnées servant à décider un rafraîchissement restent en clair, parce que
// cette lecture se produit à chaque appel d'outil et ne doit pas faire du coffre
// un chemin chaud. `providerAccountId` garde le schéma prêt pour plusieurs
// comptes par fournisseur sans seconde migration destructive.
export const integrationConnection = pgTable(
  "IntegrationConnection",
  {
    accessToken: text("accessToken").notNull(),
    accountEmail: text("accountEmail"),
    accountLabel: text("accountLabel"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    expiresAt: timestamp("expiresAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isPrimary: boolean("isPrimary").notNull().default(true),
    lastRefreshedAt: timestamp("lastRefreshedAt"),
    // Colonne `varchar` : ajouter un fournisseur ne demande AUCUNE migration.
    // La liste sert au typage Drizzle ; un identifiant hors liste serait de
    // toute façon rejeté par `getIntegrationProvider`.
    provider: varchar("provider", {
      enum: [
        "airtable",
        "asana",
        "brave",
        "brevo",
        "cloudflare",
        "discord",
        "dockerhub",
        "exchange-rate",
        "github",
        "google-maps",
        "jira",
        "linear",
        "make",
        "mapbox",
        "neon",
        "notion",
        "npm",
        "posthog",
        "resend",
        "sentry",
        "slack",
        "sonarcloud",
        "stripe",
        "supabase",
        "twilio",
        "upstash",
        "vercel",
        "youtube",
        "zapier",
      ] as const,
    }).notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refreshToken: text("refreshToken"),
    revokedAt: timestamp("revokedAt"),
    scopes: text("scopes").notNull().default(""),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    accountUnique: uniqueIndex(
      "IntegrationConnection_userId_provider_accountId_key"
    ).on(table.userId, table.provider, table.providerAccountId),
    providerIdx: index("IntegrationConnection_userId_provider_idx").on(
      table.userId,
      table.provider
    ),
    userIdIdx: index("IntegrationConnection_userId_idx").on(table.userId),
  })
);
export type IntegrationConnection = InferSelectModel<
  typeof integrationConnection
>;

export const agent = pgTable(
  "Agent",
  {
    cloudFileUrls: json("cloudFileUrls").notNull().default([]),
    color: varchar("color", { length: 7 }).default("#6366f1").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    defaultModelId: text("defaultModelId")
      .notNull()
      .default(DEFAULT_CHAT_MODEL),
    description: varchar("description", { length: 500 }).default(""),
    icon: varchar("icon", { length: 50 }).default("sparkles").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(false),
    maxTokens: integer("maxTokens"),
    mcpServerIds: json("mcpServerIds").notNull().default([]),
    memoryMode: varchar("memoryMode", { length: 10 })
      .notNull()
      .default("global"),
    name: varchar("name", { length: 100 }).notNull(),
    pinned: boolean("pinned").notNull().default(false),
    shareId: text("shareId"),
    skillIds: json("skillIds").notNull().default([]),
    starterPrompts: json("starterPrompts").notNull().default([]),
    temperature: doublePrecision("temperature"),
    topP: doublePrecision("topP"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    welcomeMessage: text("welcomeMessage"),
  },
  (table) => ({
    shareIdIdx: index("Agent_shareId_idx").on(table.shareId),
    shareIdUnique: uniqueIndex("Agent_shareId_key")
      .on(table.shareId)
      .where(sql`${table.shareId} is not null`),
    userCreatedIdx: index("Agent_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("Agent_userId_idx").on(table.userId),
  })
);
export type Agent = InferSelectModel<typeof agent>;

export const agentTemplate = pgTable(
  "AgentTemplate",
  {
    color: varchar("color", { length: 7 }).default("#6366f1").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    defaultModelId: text("defaultModelId")
      .default(DEFAULT_CHAT_MODEL)
      .notNull(),
    description: varchar("description", { length: 500 }).default(""),
    icon: varchar("icon", { length: 50 }).default("bot").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    instructions: text("instructions").notNull().default(""),
    isPublic: boolean("isPublic").notNull().default(true),
    mcpServerIds: json("mcpServerIds").default([]),
    name: varchar("name", { length: 100 }).notNull(),
    skillIds: json("skillIds").default([]),
    tags: text("tags").array().notNull().default([]),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    isPublicIdx: index("AgentTemplate_isPublic_idx").on(table.isPublic),
    // Un nom de modèle d'agent est unique : garantit qu'un rejeu du seed de
    // 0007_agents.sql ne puisse pas dupliquer les modèles (cf. migration 0029).
    nameKey: uniqueIndex("AgentTemplate_name_key").on(table.name),
  })
);
export type AgentTemplate = InferSelectModel<typeof agentTemplate>;

export const userMemory = pgTable(
  "UserMemory",
  {
    agentId: uuid("agentId"),
    content: text("content").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isEnabled: boolean("isEnabled").notNull().default(true),
    isImportant: boolean("isImportant").notNull().default(false),
    projectId: uuid("projectId"),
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
      enum: ["none", "daily", "weekly", "monthly"],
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
    messageId: text("messageId"),
    model: text("model").notNull(),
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
    retryAfterMs: integer("retryAfterMs"),
    retryable: boolean("retryable").notNull().default(false),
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
export const userForm = pgTable(
  "UserForm",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    description: text("description").default(""),
    endDate: timestamp("endDate"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("isActive").notNull().default(true),
    name: text("name").notNull(),
    options: jsonb("options")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    questions: jsonb("questions")
      .$type<
        Array<{
          id: string;
          title: string;
          description?: string;
          type: "text" | "single_choice" | "multi_choice" | "rating";
          options?: string[];
          required?: boolean;
        }>
      >()
      .notNull()
      .default([]),
    startDate: timestamp("startDate").notNull().defaultNow(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  },
  (table) => ({
    activeIdx: index("UserForm_isActive_idx").on(table.isActive),
    datesIdx: index("UserForm_startDate_endDate_idx").on(
      table.startDate,
      table.endDate
    ),
  })
);

export type UserForm = InferSelectModel<typeof userForm>;

export const userFormResponse = pgTable(
  "UserFormResponse",
  {
    answers: jsonb("answers")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    formId: uuid("formId")
      .notNull()
      .references(() => userForm.id, { onDelete: "cascade" }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    rewardAppliedAt: timestamp("rewardAppliedAt"),
    rewardResetApplied: boolean("rewardResetApplied").notNull().default(false),
    rewardType: varchar("rewardType", { length: 20 }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    formUserKey: uniqueIndex("UserFormResponse_formId_userId_key").on(
      table.formId,
      table.userId
    ),
    userIdx: index("UserFormResponse_userId_idx").on(table.userId),
  })
);

export type UserFormResponse = InferSelectModel<typeof userFormResponse>;

// ─────────────────────────────────────────────
// mAI Search (migration 0060) : requêtes, résultats et retours utilisateurs
// ─────────────────────────────────────────────
export const maiSearchQuery = pgTable(
  "MaiSearchQuery",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pinned: boolean("pinned").notNull().default(false),
    query: text("query").notNull(),
    reasoning: text("reasoning"),
    resultsCount: integer("resultsCount").notNull().default(0),
    summary: text("summary"),
    // Sources réellement citées : sans elles, rouvrir une synthèse historique
    // afficherait des [Source n] non cliquables.
    summarySources: jsonb("summarySources").$type<SummarySource[]>(),
    title: text("title"),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    vote: varchar("vote", { length: 10 }),
  },
  (table) => ({
    userCreatedIdx: index("MaiSearchQuery_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    userIdIdx: index("MaiSearchQuery_userId_idx").on(table.userId),
  })
);

export type MaiSearchQuery = InferSelectModel<typeof maiSearchQuery>;

export const blacklineSettings = pgTable("BlacklineSettings", {
  // Réglages du jeu, sérialisés. Le serveur valide et borne l'objet.
  settings: jsonb("settings")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").notNull().primaryKey(),
});

export type BlacklineSettings = InferSelectModel<typeof blacklineSettings>;

// Catalogue persistant de la boutique BlackWorld / BlackLine (migration 0095).
// Centralise tous les articles (catalogue initial + ajouts via `scripts/admin.ts`).
export const blackworldShopItem = pgTable("BlackworldShopItem", {
  color: varchar("color", { length: 16 }).notNull().default("#9fb4bd"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  description: varchar("description", { length: 320 }).notNull(),
  id: varchar("id", { length: 64 }).primaryKey(),
  isActive: boolean("isActive").notNull().default(true),
  kind: varchar("kind", { length: 20 }).notNull(),
  metadata: jsonb("metadata")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  name: varchar("name", { length: 80 }).notNull(),
  price: integer("price").notNull(),
  rarity: varchar("rarity", { length: 24 }).notNull().default("STANDARD"),
  source: varchar("source", { length: 16 }).notNull().default("admin"),
  subtitle: varchar("subtitle", { length: 120 }).notNull(),
  target: varchar("target", { length: 64 }).notNull(),
});

export type BlackworldShopItem = InferSelectModel<typeof blackworldShopItem>;

// Paliers personnalisés ou mensuels du BlackWorld Pass (migration 0095).
// Clé composite `(monthKey, tier)` pour 50 étapes par mois (150 BW chacune).
export const blackworldPassTier = pgTable(
  "BlackworldPassTier",
  {
    boostDurationMin: integer("boostDurationMin").notNull().default(30),
    boostKind: varchar("boostKind", { length: 24 }).notNull(),
    boostLabel: varchar("boostLabel", { length: 80 }).notNull(),
    boostValue: integer("boostValue").notNull().default(15),
    color: varchar("color", { length: 16 }).notNull().default("#52e6c8"),
    costBw: integer("costBw").notNull().default(150),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    monthKey: varchar("monthKey", { length: 7 }).notNull(),
    rewardDescription: varchar("rewardDescription", { length: 240 }).notNull(),
    rewardKind: varchar("rewardKind", { length: 24 }).notNull(),
    rewardName: varchar("rewardName", { length: 80 }).notNull(),
    rewardTarget: varchar("rewardTarget", { length: 64 }).notNull(),
    tier: integer("tier").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.monthKey, table.tier],
      name: "BlackworldPassTier_pkey",
    }),
  ]
);

export type BlackworldPassTier = InferSelectModel<typeof blackworldPassTier>;

export type BlackworldActiveBoostRecord = {
  expiresAt: string;
  id: string;
  kind: string;
  label: string;
  value: number;
};

// Progression mensuelle d'un compte sur le BlackWorld Pass (migration 0095).
// La clé composite `(userId, monthKey)` assure la réinitialisation chaque mois.
export const blackworldPassProgress = pgTable(
  "BlackworldPassProgress",
  {
    activeBoosts: jsonb("activeBoosts")
      .$type<BlackworldActiveBoostRecord[]>()
      .notNull()
      .default([]),
    claimedTiers: jsonb("claimedTiers").$type<number[]>().notNull().default([]),
    monthKey: varchar("monthKey", { length: 7 }).notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.monthKey],
      name: "BlackworldPassProgress_pkey",
    }),
  ]
);

export type BlackworldPassProgress = InferSelectModel<
  typeof blackworldPassProgress
>;

// Portefeuille BW utilisé par le déblocage du BlackWorld Pass (migration 0110).
//
// POURQUOI une table dédiée : la progression du jeu (XP, collection, carrière)
// reste locale par décision produit, mais un débit de 150 BW ne peut pas être
// laissé au client — sinon un appel direct débloque tous les paliers avec un
// solde à zéro. Le solde vit donc par compte, hors du cycle mensuel du Pass.
export const blackworldWallet = pgTable("BlackworldWallet", {
  balanceBw: integer("balanceBw").notNull().default(0),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").notNull().primaryKey(),
});

export type BlackworldWallet = InferSelectModel<typeof blackworldWallet>;

// ─────────────────────────────────────────────
// QUIZZLY (migration 0073) : parcours, cœurs, série et quêtes
// ─────────────────────────────────────────────
//
// Quizzly est une application hôte, pas le plugin de chat du même nom.
// La progression (XP, gemmes, cœurs, série) est une économie de compte :
// elle vit ici, pas dans le navigateur, pour qu'un rejeu ne fabrique pas
// de récompense. Les questions, elles, restent des JSON versionnés.
//
// Le Coach (migration 0075) relit `modelId` et `lastAttempt`. Le meilleur
// score ne décrit pas l'option choisie : la dernière tentative est un
// instantané, écrasé à chaque envoi, distinct de `correctCount`.
//
// Le nom affiché n'est PAS dans cette table. Il est celui de Vibe
// (`profiles.display_name`), recopié dans l'indicatif Blackline.
export const quizzlyProfile = pgTable("QuizzlyProfile", {
  cosmetics: jsonb("cosmetics")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  gems: integer("gems").notNull().default(0),
  hearts: integer("hearts").notNull().default(5),
  heartsUpdatedAt: timestamp("heartsUpdatedAt").notNull().defaultNow(),
  lastDailyGift: date("lastDailyGift"),
  league: varchar("league", { length: 12 }).notNull().default("bronze"),
  leagueShieldWeek: varchar("leagueShieldWeek", { length: 8 }),
  modelId: text("modelId"),
  schoolYear: varchar("schoolYear", { length: 12 }).notNull().default("6e"),
  streakBest: integer("streakBest").notNull().default(0),
  streakCount: integer("streakCount").notNull().default(0),
  streakFreezes: integer("streakFreezes").notNull().default(0),
  streakLastDay: date("streakLastDay"),
  subjects: jsonb("subjects").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  userId: text("userId").notNull().primaryKey(),
  xp: integer("xp").notNull().default(0),
  xpBoostUntil: timestamp("xpBoostUntil"),
  yearChosen: boolean("yearChosen").notNull().default(false),
});

export type QuizzlyProfile = InferSelectModel<typeof quizzlyProfile>;

// Catalogue persistant de la boutique Quizzly (migrations 0082 & 0095).
// Contient désormais le catalogue complet (articles initiaux migrés + ajouts
// réalisés via `scripts/admin.ts`).
export const quizzlyShopItem = pgTable("QuizzlyShopItem", {
  boostMs: integer("boostMs"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  description: varchar("description", { length: 300 }).notNull(),
  freezeAmount: integer("freezeAmount"),
  heartsAmount: integer("heartsAmount"),
  id: varchar("id", { length: 40 }).primaryKey(),
  isActive: boolean("isActive").notNull().default(true),
  kind: varchar("kind", { length: 12 }).notNull(),
  label: varchar("label", { length: 60 }).notNull(),
  price: integer("price").notNull().default(0),
  source: varchar("source", { length: 16 }).notNull().default("admin"),
});

export type QuizzlyShopItem = InferSelectModel<typeof quizzlyShopItem>;

// Même forme que `DerniereTentative` (`lib/quizzly/coach.ts`). Le schéma
// ne l'importe pas : drizzle-kit charge ce fichier seul.
type QuizzlyLastAttempt = {
  answeredAt: string;
  correctCount: number;
  misses: {
    expectedIndexes: number[];
    explanation: string;
    givenIndexes: number[];
    options: string[];
    question: string;
    questionId: string;
  }[];
  passed: boolean;
  totalCount: number;
};

export const quizzlyQuizProgress = pgTable(
  "QuizzlyQuizProgress",
  {
    completedAt: timestamp("completedAt").notNull().defaultNow(),
    correctCount: integer("correctCount").notNull(),
    lastAttempt: jsonb("lastAttempt").$type<QuizzlyLastAttempt>(),
    passed: boolean("passed").notNull().default(false),
    quizId: text("quizId").notNull(),
    totalCount: integer("totalCount").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.quizId] }),
  })
);

export type QuizzlyUserQuestion = {
  correctAnswers: number[];
  explanation: string;
  id: string;
  options: string[];
  prompt: string;
  type: "multiple_choice" | "single_choice";
};

export const quizzlyUserQuiz = pgTable(
  "QuizzlyUserQuiz",
  {
    bestScore: integer("bestScore").notNull().default(0),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    questions: jsonb("questions")
      .$type<QuizzlyUserQuestion[]>()
      .notNull()
      .default([]),
    sourceFilename: varchar("sourceFilename", { length: 255 }),
    sourceKind: varchar("sourceKind", {
      enum: ["pdf", "docx", "text"],
      length: 16,
    })
      .notNull()
      .default("text"),
    subjectLabel: varchar("subjectLabel", { length: 80 })
      .notNull()
      .default("Cours personnel"),
    title: varchar("title", { length: 160 }).notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    validatedAt: timestamp("validatedAt"),
  },
  (table) => ({
    userIdx: index("QuizzlyUserQuiz_userId_idx").on(table.userId),
  })
);

export type QuizzlyUserQuizRow = InferSelectModel<typeof quizzlyUserQuiz>;

export const quizzlyUserSynthese = pgTable(
  "QuizzlyUserSynthese",
  {
    commonMistakes: jsonb("commonMistakes")
      .$type<string[]>()
      .notNull()
      .default([]),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    formulaOrRule: text("formulaOrRule"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    keyPoints: jsonb("keyPoints").$type<string[]>().notNull().default([]),
    mnemonic: text("mnemonic"),
    quizId: uuid("quizId")
      .notNull()
      .references(() => quizzlyUserQuiz.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    userIdx: index("QuizzlyUserSynthese_userId_idx").on(table.userId),
  })
);

export type QuizzlyUserSyntheseRow = InferSelectModel<
  typeof quizzlyUserSynthese
>;

export const quizzlyCardReview = pgTable(
  "QuizzlyCardReview",
  {
    cardId: varchar("cardId", { length: 160 }).notNull(),
    dueAt: timestamp("dueAt").notNull().defaultNow(),
    ease: doublePrecision("ease").notNull().default(2.5),
    intervalDays: integer("intervalDays").notNull().default(0),
    lastGrade: smallint("lastGrade").notNull().default(0),
    repetitions: integer("repetitions").notNull().default(0),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    dueIdx: index("QuizzlyCardReview_userId_dueAt_idx").on(
      table.userId,
      table.dueAt
    ),
    pk: primaryKey({ columns: [table.userId, table.cardId] }),
  })
);

export type QuizzlyCardReviewRow = InferSelectModel<typeof quizzlyCardReview>;

export type QuizzlyQuizProgress = InferSelectModel<typeof quizzlyQuizProgress>;

// Succès persistés (migration 0101). La clé composite garantit qu'un succès
// n'est jamais écrit deux fois, même si deux requêtes le détectent ensemble.
export const quizzlyAchievement = pgTable(
  "QuizzlyAchievement",
  {
    achievementId: varchar("achievementId", { length: 48 }).notNull(),
    unlockedAt: timestamp("unlockedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.achievementId] }),
    userUnlockedIdx: index("QuizzlyAchievement_user_unlocked_idx").on(
      table.userId,
      table.unlockedAt
    ),
  })
);

export type QuizzlyAchievement = InferSelectModel<typeof quizzlyAchievement>;

export const quizzlyQuest = pgTable(
  "QuizzlyQuest",
  {
    claimedAt: timestamp("claimedAt"),
    progress: integer("progress").notNull().default(0),
    questKey: text("questKey").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.userId, table.questKey] }),
  })
);

export type QuizzlyQuest = InferSelectModel<typeof quizzlyQuest>;

// Tirage global des quêtes (migration 0081). Une ligne par période
// (`daily:AAAA-MM-JJ` ou `weekly:AAAA-Wnn`). Elle est écrite à la
// première lecture et n'est plus recalculée : un catalogue édité
// ensuite ne remplace pas les quêtes déjà publiées.
export const quizzlyQuestDraw = pgTable("QuizzlyQuestDraw", {
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  periodKey: varchar("periodKey", { length: 24 }).primaryKey().notNull(),
  questIds: jsonb("questIds").$type<string[]>().notNull(),
});

export type QuizzlyQuestDraw = InferSelectModel<typeof quizzlyQuestDraw>;

// Signalement d'un exercice (migration 0074). La ligne fige la question
// et le compte : le JSON du curriculum peut changer ensuite.
export const quizzlyReport = pgTable(
  "QuizzlyReport",
  {
    chapterFile: varchar("chapterFile", { length: 2 }).notNull(),
    chapterTitle: varchar("chapterTitle", { length: 160 }).notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    email: varchar("email", { length: 320 }),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    message: text("message").notNull(),
    options: jsonb("options").$type<string[]>().notNull(),
    questionId: varchar("questionId", { length: 8 }).notNull(),
    questionNumber: integer("questionNumber").notNull(),
    questionText: text("questionText").notNull(),
    quizId: text("quizId").notNull(),
    quizTitle: varchar("quizTitle", { length: 120 }).notNull(),
    subjectId: varchar("subjectId", { length: 40 }).notNull(),
    subjectLabel: varchar("subjectLabel", { length: 80 }).notNull(),
    unitId: varchar("unitId", { length: 8 }).notNull(),
    unitTitle: varchar("unitTitle", { length: 160 }).notNull(),
    userId: text("userId").notNull(),
    username: varchar("username", { length: 120 }),
    year: varchar("year", { length: 12 }).notNull(),
  },
  (table) => ({
    parCompte: index("QuizzlyReport_userId_createdAt_idx").on(
      table.userId,
      table.createdAt
    ),
    parQuestion: index("QuizzlyReport_quiz_question_idx").on(
      table.quizId,
      table.questionId
    ),
  })
);

export type QuizzlyReport = InferSelectModel<typeof quizzlyReport>;

// Ligues hebdomadaires (migration 0077). La cohorte groupe 30 comptes ;
// le siège porte l'XP de la semaine ; la clôture empêche un second classement.
export const quizzlyLeagueCohort = pgTable(
  "QuizzlyLeagueCohort",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    league: varchar("league", { length: 12 }).notNull(),
    weekKey: varchar("weekKey", { length: 8 }).notNull(),
  },
  (table) => ({
    parSemaine: index("QuizzlyLeagueCohort_week_league_idx").on(
      table.weekKey,
      table.league
    ),
  })
);

export type QuizzlyLeagueCohort = InferSelectModel<typeof quizzlyLeagueCohort>;

export const quizzlyLeagueSeat = pgTable(
  "QuizzlyLeagueSeat",
  {
    cohortId: uuid("cohortId").notNull(),
    league: varchar("league", { length: 12 }).notNull(),
    userId: text("userId").notNull(),
    weekKey: varchar("weekKey", { length: 8 }).notNull(),
    weeklyXp: integer("weeklyXp").notNull().default(0),
  },
  (table) => ({
    parCohorte: index("QuizzlyLeagueSeat_cohort_idx").on(table.cohortId),
    pk: primaryKey({ columns: [table.userId, table.weekKey] }),
  })
);

export type QuizzlyLeagueSeat = InferSelectModel<typeof quizzlyLeagueSeat>;

export const quizzlyLeagueClosure = pgTable("QuizzlyLeagueClosure", {
  closedAt: timestamp("closedAt").notNull().defaultNow(),
  weekKey: varchar("weekKey", { length: 8 }).primaryKey(),
});

export type QuizzlyLeagueClosure = InferSelectModel<
  typeof quizzlyLeagueClosure
>;

// Amitié mutuelle. `mirroredAt` distingue « le miroir Vibe a été tenté »
// de « des abonnements ont été créés » (ces derniers sont dans le miroir).
export const quizzlyFriendship = pgTable(
  "QuizzlyFriendship",
  {
    addresseeId: text("addresseeId").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    mirroredAt: timestamp("mirroredAt"),
    requesterId: text("requesterId").notNull(),
    respondedAt: timestamp("respondedAt"),
    status: varchar("status", { length: 12 }).notNull().default("pending"),
  },
  (table) => ({
    destinataire: index("QuizzlyFriendship_addressee_idx").on(
      table.addresseeId,
      table.status
    ),
    paireUnique: uniqueIndex("QuizzlyFriendship_paire_idx").on(
      sql`LEAST(${table.requesterId}, ${table.addresseeId})`,
      sql`GREATEST(${table.requesterId}, ${table.addresseeId})`
    ),
  })
);

export type QuizzlyFriendship = InferSelectModel<typeof quizzlyFriendship>;

export const quizzlyFollowMirror = pgTable(
  "QuizzlyFollowMirror",
  {
    followerVibeId: text("followerVibeId").notNull(),
    followingVibeId: text("followingVibeId").notNull(),
    friendshipId: uuid("friendshipId")
      .notNull()
      .references(() => quizzlyFriendship.id, { onDelete: "cascade" }),
  },
  (table) => ({
    pk: primaryKey({
      columns: [
        table.friendshipId,
        table.followerVibeId,
        table.followingVibeId,
      ],
    }),
  })
);

export type QuizzlyFollowMirror = InferSelectModel<typeof quizzlyFollowMirror>;

// Historique du Coach (migration 0079). Le fil est la source du modèle :
// le navigateur n'envoie que le nouveau texte. Renommer, épingler,
// exporter et partager restent sur le compte — aucun lien public.
export const quizzlyCoachConversation = pgTable(
  "QuizzlyCoachConversation",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    intent: varchar("intent", { length: 16 }).notNull().default("chat"),
    pinned: boolean("pinned").notNull().default(false),
    pinnedAt: timestamp("pinnedAt"),
    questionId: varchar("questionId", { length: 8 }),
    quizId: text("quizId"),
    title: varchar("title", { length: 80 }).notNull(),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    parCompte: index("QuizzlyCoachConversation_user_pinned_idx").on(
      table.userId,
      table.pinned,
      table.updatedAt
    ),
  })
);

export type QuizzlyCoachConversation = InferSelectModel<
  typeof quizzlyCoachConversation
>;

export const quizzlyCoachMessage = pgTable(
  "QuizzlyCoachMessage",
  {
    attachments: jsonb("attachments")
      .$type<
        Array<{
          contentType: string;
          name: string;
          pathname?: string;
          size?: number;
          url: string;
        }>
      >()
      .notNull()
      .default([]),
    conversationId: uuid("conversationId").notNull(),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    pinned: boolean("pinned").notNull().default(false),
    pinnedAt: timestamp("pinnedAt"),
    role: varchar("role", { length: 16 }).notNull(),
    text: text("text").notNull(),
    userId: text("userId").notNull(),
  },
  (table) => ({
    conversationFk: foreignKey({
      columns: [table.conversationId],
      foreignColumns: [quizzlyCoachConversation.id],
      name: "QuizzlyCoachMessage_conversation_fkey",
    }).onDelete("cascade"),
    parConversation: index("QuizzlyCoachMessage_conversation_idx").on(
      table.conversationId,
      table.createdAt
    ),
  })
);

export type QuizzlyCoachMessage = InferSelectModel<typeof quizzlyCoachMessage>;

// ─────────────────────────────────────────────
// Périodes de maintenance planifiées et d'urgence (migration 0085).
// Une fenêtre active (isActive=true et startAt <= NOW() < endAt) bloque
// l'accès à l'ensemble du site et des APIs avec une page de maintenance dédiée.
// ─────────────────────────────────────────────
export const maintenanceWindow = pgTable(
  "MaintenanceWindow",
  {
    accessCode: varchar("accessCode", { length: 100 }).notNull().default(""),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    description: text("description").default(""),
    endAt: timestamp("endAt", { withTimezone: true }).notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    isActive: boolean("isActive").notNull().default(true),
    name: varchar("name", { length: 150 }).notNull(),
    startAt: timestamp("startAt", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => ({
    activeRangeIdx: index("MaintenanceWindow_active_range_idx").on(
      table.isActive,
      table.startAt,
      table.endAt
    ),
  })
);

export type MaintenanceWindow = InferSelectModel<typeof maintenanceWindow>;

// ─────────────────────────────────────────────
// Codes de vérification OTP (Migration Val Town SQLite -> Neon PostgreSQL)
// ─────────────────────────────────────────────
export const verificationCodes = pgTable(
  "verification_codes",
  {
    action: text("action").notNull(),
    attempts: integer("attempts").notNull().default(0),
    code: text("code").notNull(),
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => ({
    emailIdx: index("verification_codes_email_idx").on(table.email),
    pk: primaryKey({ columns: [table.email, table.action] }),
  })
);

export type VerificationCode = InferSelectModel<typeof verificationCodes>;

export const cronTicks = pgTable("cron_ticks", {
  lastError: text("last_error"),
  lastFinishedAt: timestamp("last_finished_at", { withTimezone: true }),
  lastStartedAt: timestamp("last_started_at", { withTimezone: true }),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  name: text("name").primaryKey(),
  nextRunAt: timestamp("next_run_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type CronTickRow = InferSelectModel<typeof cronTicks>;
