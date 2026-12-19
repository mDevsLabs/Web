import { type InferSelectModel, sql } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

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
  displayName: varchar("displayName", { length: 40 }),
  gems: integer("gems").notNull().default(0),
  hearts: integer("hearts").notNull().default(5),
  heartsUpdatedAt: timestamp("heartsUpdatedAt").notNull().defaultNow(),
  lastDailyGift: date("lastDailyGift"),
  league: varchar("league", { length: 12 }).notNull().default("bronze"),
  leagueShieldWeek: varchar("leagueShieldWeek", { length: 8 }),
  modelId: text("modelId"),
  preferences: jsonb("preferences")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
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

export type QuizzlyErrorCardMetadata = {
  answer: string;
  explanation?: string;
  hint?: string;
  question: string;
  quizId?: string;
  subjectId?: string;
  subjectLabel: string;
  title: string;
};

export const quizzlyCardReview = pgTable(
  "QuizzlyCardReview",
  {
    cardId: varchar("cardId", { length: 160 }).notNull(),
    cardMetadata: jsonb("cardMetadata").$type<QuizzlyErrorCardMetadata>(),
    difficulty: doublePrecision("difficulty").notNull().default(5),
    dueAt: timestamp("dueAt").notNull().defaultNow(),
    ease: doublePrecision("ease").notNull().default(2.5),
    intervalDays: integer("intervalDays").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    lastGrade: smallint("lastGrade").notNull().default(0),
    repetitions: integer("repetitions").notNull().default(0),
    stability: doublePrecision("stability").notNull().default(1),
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

export type QuizzlyExamQuestionRef = {
  quizId: string;
  questionId: string;
  subjectId: string;
  subjectLabel: string;
  title: string;
};

export const quizzlyExamSession = pgTable(
  "QuizzlyExamSession",
  {
    answers: jsonb("answers")
      .$type<
        Array<{
          questionId: string;
          selectedIndexes: number[];
          value?: unknown;
        }>
      >()
      .notNull()
      .default([]),
    completedAt: timestamp("completedAt"),
    durationSeconds: integer("durationSeconds").notNull().default(1800),
    examType: varchar("examType", { length: 24 }).notNull(),
    expiresAt: timestamp("expiresAt").notNull(),
    gemsAwarded: integer("gemsAwarded").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    questionRefs: jsonb("questionRefs")
      .$type<QuizzlyExamQuestionRef[]>()
      .notNull()
      .default([]),
    score: integer("score"),
    startedAt: timestamp("startedAt").notNull().defaultNow(),
    status: varchar("status", { length: 16 }).notNull().default("in_progress"),
    subjectIds: jsonb("subjectIds").$type<string[]>().notNull().default([]),
    title: varchar("title", { length: 160 }).notNull(),
    totalCount: integer("totalCount").notNull().default(20),
    userId: text("userId").notNull(),
    xpAwarded: integer("xpAwarded").notNull().default(0),
  },
  (table) => ({
    userStatusIdx: index("QuizzlyExamSession_userId_status_idx").on(
      table.userId,
      table.status,
      table.startedAt
    ),
  })
);

export type QuizzlyExamSession = InferSelectModel<typeof quizzlyExamSession>;

export type QuizzlyCardReviewRow = InferSelectModel<typeof quizzlyCardReview>;

export type QuizzlyQuizProgress = InferSelectModel<typeof quizzlyQuizProgress>;

export type QuizzlyRevealedAnswer = {
  correct: boolean;
  expectedIndexes: number[];
  expectedText?: string;
  explanation: string;
  givenIndexes: number[];
  givenValue?: unknown;
  heartDebited: boolean;
  revealedAt: string;
};

// Tentatives granulaires Quizzly (migration 0128).
// Assure l'idempotence de `phase: reveal` (aucun double débit de cœur) et
// conserve l'historique réel des tentatives (programme, cours importés, examens).
export const quizzlyQuizAttempt = pgTable(
  "QuizzlyQuizAttempt",
  {
    answers: jsonb("answers")
      .$type<
        Array<{
          questionId: string;
          selectedIndexes: number[];
          value?: unknown;
        }>
      >()
      .notNull()
      .default([]),
    completedAt: timestamp("completedAt"),
    correctCount: integer("correctCount").notNull().default(0),
    durationMs: integer("durationMs"),
    gemsAwarded: integer("gemsAwarded").notNull().default(0),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    mode: varchar("mode", { length: 20 }).notNull().default("standard"),
    quizId: text("quizId").notNull(),
    quizKind: varchar("quizKind", { length: 20 })
      .notNull()
      .default("curriculum"),
    revealedAnswers: jsonb("revealedAnswers")
      .$type<Record<string, QuizzlyRevealedAnswer>>()
      .notNull()
      .default({}),
    startedAt: timestamp("startedAt").notNull().defaultNow(),
    status: varchar("status", { length: 16 }).notNull().default("in_progress"),
    subjectId: varchar("subjectId", { length: 40 }),
    subjectLabel: varchar("subjectLabel", { length: 80 }),
    title: varchar("title", { length: 160 }),
    totalCount: integer("totalCount").notNull().default(10),
    updatedAt: timestamp("updatedAt").notNull().defaultNow(),
    userId: text("userId").notNull(),
    xpAwarded: integer("xpAwarded").notNull().default(0),
  },
  (table) => ({
    completedIdx: index("QuizzlyQuizAttempt_userId_completedAt_idx").on(
      table.userId,
      table.completedAt
    ),
    lookupIdx: index("QuizzlyQuizAttempt_userId_quizId_status_idx").on(
      table.userId,
      table.quizId,
      table.status
    ),
  })
);

export type QuizzlyQuizAttempt = InferSelectModel<typeof quizzlyQuizAttempt>;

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

export const quizzlyGiftTransaction = pgTable(
  "QuizzlyGiftTransaction",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    fromUserId: text("fromUserId").notNull(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    itemId: varchar("itemId", { length: 64 }).notNull(),
    itemLabel: varchar("itemLabel", { length: 80 }).notNull(),
    message: varchar("message", { length: 240 }),
    priceGems: integer("priceGems").notNull().default(0),
    toUserId: text("toUserId").notNull(),
  },
  (table) => ({
    toIdx: index("QuizzlyGiftTransaction_to_idx").on(
      table.toUserId,
      table.createdAt
    ),
  })
);

export const quizzlyChallenge = pgTable(
  "QuizzlyChallenge",
  {
    challengerId: text("challengerId").notNull(),
    challengerScore: integer("challengerScore"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    opponentId: text("opponentId").notNull(),
    opponentScore: integer("opponentScore"),
    quizId: text("quizId").notNull(),
    quizTitle: varchar("quizTitle", { length: 160 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("pending"),
    winnerId: text("winnerId"),
  },
  (table) => ({
    usersIdx: index("QuizzlyChallenge_users_idx").on(
      table.challengerId,
      table.opponentId,
      table.createdAt
    ),
  })
);

export const quizzlyPrivateLeague = pgTable(
  "QuizzlyPrivateLeague",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    inviteCode: varchar("inviteCode", { length: 32 }).notNull(),
    inviteExpiresAt: timestamp("inviteExpiresAt"),
    name: varchar("name", { length: 80 }).notNull(),
    ownerId: text("ownerId").notNull(),
  },
  (table) => ({
    codeUq: uniqueIndex("QuizzlyPrivateLeague_code_uq").on(table.inviteCode),
  })
);

export const quizzlyPrivateLeagueMember = pgTable(
  "QuizzlyPrivateLeagueMember",
  {
    joinedAt: timestamp("joinedAt").notNull().defaultNow(),
    leagueId: uuid("leagueId")
      .notNull()
      .references(() => quizzlyPrivateLeague.id, { onDelete: "cascade" }),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.leagueId, table.userId] }),
  })
);

export const quizzlyClassroom = pgTable(
  "QuizzlyClassroom",
  {
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    inviteCode: varchar("inviteCode", { length: 32 }).notNull(),
    inviteExpiresAt: timestamp("inviteExpiresAt"),
    name: varchar("name", { length: 120 }).notNull(),
    schoolYear: varchar("schoolYear", { length: 12 }).notNull().default("3e"),
    teacherId: text("teacherId").notNull(),
  },
  (table) => ({
    codeUq: uniqueIndex("QuizzlyClassroom_code_uq").on(table.inviteCode),
  })
);

export const quizzlyClassroomMember = pgTable(
  "QuizzlyClassroomMember",
  {
    classroomId: uuid("classroomId")
      .notNull()
      .references(() => quizzlyClassroom.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joinedAt").notNull().defaultNow(),
    role: varchar("role", { length: 16 }).notNull().default("student"),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.classroomId, table.userId] }),
  })
);

export const quizzlyAssignment = pgTable(
  "QuizzlyAssignment",
  {
    classroomId: uuid("classroomId")
      .notNull()
      .references(() => quizzlyClassroom.id, { onDelete: "cascade" }),
    createdAt: timestamp("createdAt").notNull().defaultNow(),
    dueAt: timestamp("dueAt"),
    id: uuid("id").primaryKey().notNull().defaultRandom(),
    quizId: text("quizId").notNull(),
    teacherId: text("teacherId").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
  },
  (table) => ({
    classroomIdx: index("QuizzlyAssignment_classroom_idx").on(
      table.classroomId,
      table.createdAt
    ),
  })
);

export const quizzlyAssignmentSubmission = pgTable(
  "QuizzlyAssignmentSubmission",
  {
    assignmentId: uuid("assignmentId")
      .notNull()
      .references(() => quizzlyAssignment.id, { onDelete: "cascade" }),
    completedAt: timestamp("completedAt").notNull().defaultNow(),
    score: integer("score").notNull(),
    totalCount: integer("totalCount").notNull().default(10),
    userId: text("userId").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.assignmentId, table.userId] }),
  })
);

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
