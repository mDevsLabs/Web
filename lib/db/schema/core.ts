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
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";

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

    // Conversation classique (chat), exécutée par Agent, en mode Plan
    // (lecture seule) ou fil singleton May : le mode est fixe à vie.
    mode: varchar("mode", { enum: ["chat", "agent", "plan", "may"] })
      .notNull()
      .default("chat"),
    // Lieu d'exécution figé à la création (CLI-D7) : Cloud ou Appareil local.
    executionTarget: varchar("executionTarget", {
      enum: ["cloud", "device"],
      length: 16,
    })
      .notNull()
      .default("cloud"),
    executionDeviceId: uuid("executionDeviceId"),
    executionDirectory: text("executionDirectory"),
    executionRootId: uuid("executionRootId"),
    cliSessionId: text("cliSessionId"),
    syncSeq: integer("syncSeq").notNull().default(0),
    // Filiation Plan → Agent : lorsqu'un plan est exécuté, la nouvelle
    // conversation Agent pointe vers le fil Plan d'origine.
    parentChatId: uuid("parentChatId"),
    pinned: boolean("pinned").notNull().default(false),
    // Métadonnées du livrable de planification (artefact Cloud ou chemin ~/.mai/plan).
    planMeta: jsonb("planMeta").$type<{
      deliverableId?: string;
      localPlanPath?: string;
      summary?: string;
      title?: string;
    } | null>(),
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
    parentChatIdx: index("Chat_parentChatId_idx").on(table.parentChatId),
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
    userMayUniqueIdx: uniqueIndex("Chat_userId_may_key")
      .on(table.userId)
      .where(sql`${table.mode} = 'may'`),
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

// Compaction persistée du contexte des conversations Chat / Agent / Plan (migration 0147).
// L'historique visuel des messages reste intact dans `Message_v2` ; ce résumé
// remplace uniquement les anciens échanges transmis au modèle.
export const chatContextSummary = pgTable(
  "ChatContextSummary",
  {
    chatId: uuid("chatId")
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    compactedCount: integer("compactedCount").notNull().default(0),
    compactedTokens: integer("compactedTokens").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    lastMessageAt: timestamp("lastMessageAt", { withTimezone: true }),
    lastMessageId: uuid("lastMessageId"),
    recalcStatus: varchar("recalcStatus", {
      enum: ["clean", "dirty"],
      length: 16,
    })
      .notNull()
      .default("clean"),
    summary: text("summary").notNull().default(""),
    updatedAt: timestamp("updatedAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userId: text("userId").notNull(),
    version: integer("version").notNull().default(1),
  },
  (table) => ({
    chatIdUnique: uniqueIndex("ChatContextSummary_chatId_key").on(table.chatId),
    userIdIdx: index("ChatContextSummary_userId_idx").on(table.userId),
  })
);

export type ChatContextSummary = InferSelectModel<typeof chatContextSummary>;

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
    // Rattachement mAI Tools & audit unifié (migration 0124).
    appId: text("appId"),
    appInstallationId: uuid("appInstallationId"),
    channel: varchar("channel", {
      enum: ["chat", "agent", "plan", "may"],
      length: 16,
    }),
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
    chatMode: varchar("chatMode", { enum: ["chat", "agent", "plan", "may"] }),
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
  lastUsedStep: bigint("last_used_step", { mode: "number" }),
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
