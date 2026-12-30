#!/usr/bin/env node
/**
 * Garde de schéma : vérifie que la base cible contient les tables et colonnes
 * critiques attendues par le code déployé. À exécuter AVANT chaque déploiement
 * (preview et production) : un schéma obsolète fait échouer le job avec un
 * message explicite au lieu de déployer un code qui répondra 500 sur toutes
 * les routes base (bug « l'IA ne répond pas, aucun appel API »).
 *
 * Usage : node scripts/check-db-schema.mjs [fichier-env...]
 *   - Lit DATABASE_URL ou POSTGRES_URL depuis l'environnement, sinon depuis
 *     les fichiers env passés en argument (défaut : .env.local, .env).
 *   - Sortie silencieuse en cas de succès ; diagnostic détaillé en échec.
 *   - Code de sortie 1 si une table/colonne critique manque.
 */

import { existsSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { resolveWorkingSchema } from "../lib/db/working-schema.ts";
import { warnOnInsecureEnvFiles } from "../lib/security/env-permissions.ts";

// Tables absolument requises par les routes /api/chat et /api/agent. Toute
// absence produit un 500 avant l'appel au modèle IA.
const REQUIRED_TABLES = [
  "AgentRun",
  "AgentSchedule",
  "AgentScheduleVersion",
  "AgentStep",
  "AgentUserInputRequest",
  "Project",
  "ProjectMember",
  "Skill",
  "ToolExecution",
  // Migration 0068 : sans cette table, le backend ne peut pas vérifier qu'une
  // tâche d'image appartient au compte qui la consulte — il refuse alors toutes
  // les tâches (fail-closed), mais les nouvelles générations échouent à
  // l'enregistrement de propriété.
  "mprojects_image_tasks",
  // Migration 0063 : la table unifiée des notifications. Sans elle, la
  // cloche mAI ne peut ni lire ni écrire — et le tick de réplication n'a
  "Notification",
  "push_subscriptions",
  "user_notification_prefs",
  "user_preferences",
  "UsageEvent",
  "Message_v2",
  "Stream",
  "ScheduledMessage",
  "UserMemory",
  // Migration 0051 : sans cette table, `POST /api/integration/<provider>/callback`
  // échoue en 42703 APRÈS avoir validé le code chez le fournisseur : l'utilisateur
  // a consenti sur l'écran Google mais son compte n'est jamais connecté.
  "IntegrationConnection",
  // premier chargement de l'espace de travail, et l'application n'affiche
  // qu'un écran de chargement infini.
  // Migration 0054 : formulaires utilisateur et récompenses de réinitialisation
  "UserForm",
  "UserFormResponse",
  // Migration 0060 : mAI Search
  "MaiSearchQuery",
  "mai_search_alerts",
  // Migration 0069 : sans cette table, l'ouverture d'une conversation
  // sécurisée échoue en 42P01 et le PIN ne peut être ni lu ni écrit.
  "ChatSecurity",
  // Migration 0070 : plugins créés par le compte (serveur MCP ou OAuth).
  "UserPlugin",
  "UserPluginSecret",
  // Migration 0125 : système central d'applications mAI Tools 1.0.0.
  "App",
  "AppVersion",
  "AppInstallation",
  "AppInstallationSecret",
  "AppAuthorSecret",
  "AppSessionApproval",
  // Migration 0072 : pages Markdown. Sans ces tables, /pages répond 42P01
  // dès l'ouverture de l'éditeur.
  "Page",
  "PageRevision",
  "PageMessage",
  "PageProposal",
  // Migration 0103 : le lien public est relu à chaque visite de /p/[token].
  "PageShare",
  // Migration 0073 : progression Quizzly. Sans ces tables, /quizzly
  // ne peut ni lire les cœurs ni enregistrer un quiz.
  "QuizzlyProfile",
  "QuizzlyQuizProgress",
  "QuizzlyQuizAttempt",
  "QuizzlyQuest",
  // Migration 0101 : succès datés et idempotents.
  "QuizzlyAchievement",
  // Migration 0081 : sans ce tirage, le jour et la semaine recalculeraient
  // leurs quêtes à chaque déploiement du catalogue.
  "QuizzlyQuestDraw",
  // Migration 0074 : un signalement d'exercice ne peut pas s'enregistrer
  // si la table manque.
  "QuizzlyReport",
  "QuizzlyUserQuiz",
  "QuizzlyUserSynthese",
  "QuizzlyCardReview",
  "QuizzlyExamSession",
  "QuizzlyGiftTransaction",
  "QuizzlyChallenge",
  "QuizzlyPrivateLeague",
  "QuizzlyPrivateLeagueMember",
  "QuizzlyClassroom",
  "QuizzlyClassroomMember",
  // Migration 0136 : outbox durable des suppressions d'objets Support (C-16).
  "support_storage_tombstones",
  "QuizzlyAssignment",
  "QuizzlyAssignmentSubmission",
  // Migration 0077 : ligues et amis. Sans ces tables, le classement et
  // les demandes n'ont nulle part où s'écrire.
  "QuizzlyLeagueCohort",
  "QuizzlyLeagueSeat",
  "QuizzlyLeagueClosure",
  "QuizzlyFriendship",
  "QuizzlyFollowMirror",
  // Migration 0079 : sans ces tables, le Coach n'a pas d'historique.
  "QuizzlyCoachConversation",
  "QuizzlyCoachMessage",
  // Migration 0155 & 0157 : sous-application mAI Music.
  "MusicTrack",
  "MusicPlaylist",
  "MusicPlaylistTrack",
  "MusicFavorite",
  "MusicPlayHistory",
  "MusicUserPreference",
  // Migration 0082 & 0095 : catalogue boutique Quizzly.
  "QuizzlyShopItem",
  // Migration 0085 : fenêtres de maintenance et verrouillage du site.
  "MaintenanceWindow",
  // Migration 0087 : codes de vérification OTP (migration Val Town SQLite vers Neon).
  "verification_codes",
  // Tables d'authentification et de sessions Neon.
  "users",
  "token_blacklist",
  // Migration 0097 : événements temps réel Vibe (hors chemin de requête).
  "realtime_events",
  // Migration 0127 : profils de facturation et paiement par code.
  "subscription_billing_profiles",
  // Migration 0133 : mode May (mAI 1.0.0).
  "MayFeatureFlag",
  "MaySettings",
  "MayInterest",
  "MayBriefing",
  "MayPluginReview",
  "MayPluginFinding",
  "MayMessagePin",
  "MayMessageVersion",
  "MayContextSummary",
  "MayMessageReaction",
  "MayDeviceToken",
  "MayMessageSearch",
  "MayAuditEvent",
  "MayMessageShare",
  // Migration 0140 : avis utilisateur (good/bad) sur les réponses de May.
  "MayMessageFeedback",
  // Migration 0134 : ordinateur cloud de May (mAI 1.0.0).
  "MayComputerWorkspace",
  "MayComputerFile",
  "MayComputerSession",
  "MayComputerQueueEntry",
  "MayComputerJournalEntry",
  "MayComputerIncident",
  // Migration 0135 : configuration en base des modèles cachés.
  "InternalModelConfig",
  // Migration 0144 : socle connecteurs & index plein texte.
  "ConnectorIndexItem",
  "ConnectorSyncState",
  "MayAlertDedupe",
  // Migration 0145 : jobs Deep Research.
  "DeepResearchJob",
  "DeepResearchAngle",
  "DeepResearchPlanEvent",
  "DeepResearchSource",
  // Migration 0147 : multi-comptes plugins OAuth perso & compaction contexte Chat/Agent/Plan.
  "UserPluginAccount",
  "ChatContextSummary",
  // Migration 0148 : identités OAuth de connexion (séparées des connecteurs).
  "user_oauth_accounts",
  // Migration 0149 : anti-rejeu TOTP (RFC 6238 §5.2).
  "user_totp",
  // Migration 0158 : clés d'accès WebAuthn (Passkeys) et état d'activation.
  "user_passkey_settings",
  "user_passkeys",
  // Migration 0150 : registre d'appareils CLI, racines, sessions 30 j et audit distant.
  "CliDevice",
  "CliDeviceRoot",
  "CliDeviceSession",
  "CliBrowserLoginChallenge",
  "CliRemoteAudit",
  // Migration 0151 : artefacts synchronisés 90 j et tombstones CLI.
  "SyncedRunArtifact",
  "CliSyncTombstone",
  // Migration 0159 : curriculum Quizzly stocké en base (zéro manifeste JSON au runtime).
  "QuizzlyCurriculumChapter",
  "QuizzlyCurriculumQuiz",
  // Migration 0162 : compteurs dédiés (images, transcription) et files de réconciliation.
  "mai_daily_image_usage",
  "daily_transcription_usage",
  "quota_reconciliation_queue",
  "tier_change_outbox",
  "weekly_usage",
  "cloud_storage_usage",
  "cloud_files",
  "subscription_codes",
  "subscription_code_redemptions",
  "user_quota_boosts",
  // Migration 0164 : commentaires persistants d'articles du site.
  "SiteArticleComment",
  "SiteArticleCommentVote",
  // Migration 0165 : fournisseurs API tiers et modèles temporaires / promotionnels.
  "PromoApiProvider",
  "PromoModel",
];

// Colonnes introduites par des migrations récentes : détecte une base partiellement migrée.
const REQUIRED_COLUMNS = [
  // Table `users` : garde contre le drift `password` vs `password_hash`.
  { column: "id", table: "users" },
  { column: "email", table: "users" },
  { column: "username", table: "users" },
  { column: "password_hash", table: "users" },
  { column: "tier", table: "users" },
  { column: "is_blocked", table: "users" },
  // Migration 0148 : colonnes critiques des identités OAuth de connexion.
  { column: "id", table: "user_oauth_accounts" },
  { column: "user_id", table: "user_oauth_accounts" },
  { column: "provider", table: "user_oauth_accounts" },
  { column: "provider_account_id", table: "user_oauth_accounts" },
  { column: "email_verified", table: "user_oauth_accounts" },
  // Migration 0156 & 0157 : pochette GIF animée et préférences d'accueil mAI Music.
  { column: "coverGifUrl", table: "MusicTrack" },
  { column: "homeLayout", table: "MusicUserPreference" },
  { column: "pinnedPlaylistIds", table: "MusicUserPreference" },
  // Migration 0161 : version de session du compte liée aux sessions CLI.
  { column: "tokenVersion", table: "CliDeviceSession" },
  // Migration 0162 : rattachement du jour de quota et heartbeat sur les images.
  { column: "quota_date", table: "mprojects_image_generations" },
  { column: "heartbeat_at", table: "mprojects_image_generations" },
  // Migration 0151 : lieu d'exécution figé et réconciliation CLI sur Chat.
  { column: "executionTarget", table: "Chat" },
  { column: "executionDeviceId", table: "Chat" },
  { column: "executionDirectory", table: "Chat" },
  { column: "executionRootId", table: "Chat" },
  { column: "cliSessionId", table: "Chat" },
  { column: "syncSeq", table: "Chat" },
  // Migration 0144 : colonnes additives connecteurs, May et audit.
  { column: "authKind", table: "IntegrationConnection" },
  { column: "displayAlias", table: "IntegrationConnection" },
  { column: "autoCompactEnabled", table: "user_preferences" },
  { column: "autoCompactThresholdPct", table: "user_preferences" },
  { column: "installationId", table: "IntegrationConnection" },
  { column: "grantedScopeMeta", table: "IntegrationConnection" },
  { column: "enabledServices", table: "IntegrationConnection" },
  { column: "syncCursor", table: "IntegrationConnection" },
  { column: "lastSyncAt", table: "IntegrationConnection" },
  { column: "lastSyncError", table: "IntegrationConnection" },
  { column: "needsReconnect", table: "IntegrationConnection" },
  { column: "connectorWriteCategories", table: "MaySettings" },
  { column: "connectorAlertPrefs", table: "MaySettings" },
  { column: "effects", table: "ToolExecution" },
  // Migration 0140 : nom personnalisable de May (avatar fixe).
  { column: "displayName", table: "MaySettings" },
  // Migration 0142 : état live et prise de contrôle utilisateur sur la VM partagée.
  { column: "controlOwner", table: "MayComputerSession" },
  { column: "controlChangedAt", table: "MayComputerSession" },
  { column: "controlPauseReason", table: "MayComputerSession" },
  { column: "activeSurface", table: "MayComputerSession" },
  { column: "currentUrl", table: "MayComputerSession" },
  { column: "currentSite", table: "MayComputerSession" },
  { column: "currentTitle", table: "MayComputerSession" },
  { column: "currentActionFr", table: "MayComputerSession" },
  { column: "lastScreenAt", table: "MayComputerSession" },
  { column: "viewportWidth", table: "MayComputerSession" },
  { column: "viewportHeight", table: "MayComputerSession" },
  // Migration 0143 : séparation des canaux VM live entre May et Agent.
  { column: "ownerScope", table: "MayComputerSession" },
  { column: "chatId", table: "MayComputerSession" },
  // Migration 0104 : version de session, incrémentée à chaque révocation globale.
  { column: "token_version", table: "users" },
  // Migration 0086 : code d'accès / bypass de maintenance.
  { column: "accessCode", table: "MaintenanceWindow" },
  // Migration 0072 : le verrou de révision et le rattachement projet sont
  // relus à chaque enregistrement.
  { column: "projectId", table: "Page" },
  { column: "revision", table: "Page" },
  { column: "customPrompt", table: "Page" },
  { column: "modelId", table: "Page" },
  { column: "content", table: "Page" },
  { column: "source", table: "PageRevision" },
  { column: "wordCount", table: "Page" },
  { column: "token", table: "PageShare" },
  { column: "enabled", table: "PageShare" },
  { column: "revokedAt", table: "PageShare" },
  { column: "parts", table: "PageMessage" },
  { column: "status", table: "PageProposal" },
  { column: "baseHash", table: "PageProposal" },
  { column: "ops", table: "PageProposal" },
  // Migration 0073 : cœurs, année et quêtes sont relus à chaque écran Quizzly.
  { column: "schoolYear", table: "QuizzlyProfile" },
  { column: "yearChosen", table: "QuizzlyProfile" },
  { column: "xp", table: "QuizzlyProfile" },
  { column: "gems", table: "QuizzlyProfile" },
  { column: "hearts", table: "QuizzlyProfile" },
  { column: "quizId", table: "QuizzlyQuizProgress" },
  { column: "revealedAnswers", table: "QuizzlyQuizAttempt" },
  { column: "status", table: "QuizzlyQuizAttempt" },
  { column: "mode", table: "QuizzlyQuizAttempt" },
  { column: "achievementId", table: "QuizzlyAchievement" },
  { column: "unlockedAt", table: "QuizzlyAchievement" },
  { column: "passed", table: "QuizzlyQuizProgress" },
  { column: "questKey", table: "QuizzlyQuest" },
  { column: "questIds", table: "QuizzlyQuestDraw" },
  { column: "label", table: "QuizzlyShopItem" },
  { column: "description", table: "QuizzlyShopItem" },
  { column: "kind", table: "QuizzlyShopItem" },
  { column: "price", table: "QuizzlyShopItem" },
  { column: "source", table: "QuizzlyShopItem" },
  { column: "isActive", table: "QuizzlyShopItem" },
  { column: "periodKey", table: "QuizzlyQuestDraw" },
  // Migration 0079 : l'historique du Coach relit le titre, le texte et le compte.
  { column: "title", table: "QuizzlyCoachConversation" },
  { column: "userId", table: "QuizzlyCoachConversation" },
  { column: "pinned", table: "QuizzlyCoachConversation" },
  { column: "text", table: "QuizzlyCoachMessage" },
  { column: "attachments", table: "QuizzlyCoachMessage" },
  { column: "conversationId", table: "QuizzlyCoachMessage" },
  { column: "userId", table: "QuizzlyCoachMessage" },
  { column: "role", table: "QuizzlyCoachMessage" },
  // Migration 0075 : le Coach relit le modèle du compte et la dernière tentative.
  { column: "modelId", table: "QuizzlyProfile" },
  { column: "preferences", table: "QuizzlyProfile" },
  { column: "displayName", table: "QuizzlyProfile" },
  { column: "lastAttempt", table: "QuizzlyQuizProgress" },
  // Migration 0077 : série record, ligue, cadeau du jour et amitiés.
  { column: "streakBest", table: "QuizzlyProfile" },
  { column: "league", table: "QuizzlyProfile" },
  { column: "subjects", table: "QuizzlyProfile" },
  { column: "xpBoostUntil", table: "QuizzlyProfile" },
  { column: "leagueShieldWeek", table: "QuizzlyProfile" },
  { column: "lastDailyGift", table: "QuizzlyProfile" },
  { column: "weeklyXp", table: "QuizzlyLeagueSeat" },
  { column: "cohortId", table: "QuizzlyLeagueSeat" },
  { column: "weekKey", table: "QuizzlyLeagueClosure" },
  { column: "status", table: "QuizzlyFriendship" },
  { column: "followerVibeId", table: "QuizzlyFollowMirror" },
  // Migration 0074 : le signalement relit la question, la matière et le compte.
  { column: "message", table: "QuizzlyReport" },
  { column: "questionNumber", table: "QuizzlyReport" },
  { column: "quizId", table: "QuizzlyReport" },
  { column: "subjectId", table: "QuizzlyReport" },
  { column: "userId", table: "QuizzlyReport" },
  { column: "questions", table: "QuizzlyUserQuiz" },
  { column: "quizId", table: "QuizzlyUserSynthese" },
  { column: "cardMetadata", table: "QuizzlyCardReview" },
  { column: "dueAt", table: "QuizzlyCardReview" },
  { column: "stability", table: "QuizzlyCardReview" },
  { column: "difficulty", table: "QuizzlyCardReview" },
  { column: "lapses", table: "QuizzlyCardReview" },
  { column: "examType", table: "QuizzlyExamSession" },
  { column: "questionRefs", table: "QuizzlyExamSession" },
  { column: "itemId", table: "QuizzlyGiftTransaction" },
  { column: "quizId", table: "QuizzlyChallenge" },
  { column: "inviteCode", table: "QuizzlyPrivateLeague" },
  { column: "inviteExpiresAt", table: "QuizzlyPrivateLeague" },
  { column: "inviteCode", table: "QuizzlyClassroom" },
  { column: "inviteExpiresAt", table: "QuizzlyClassroom" },
  { column: "quizId", table: "QuizzlyAssignment" },
  { column: "score", table: "QuizzlyAssignmentSubmission" },
  // Migration 0071 : sans ces colonnes, la barre latérale ne peut ni épingler,
  // ni renommer, ni rouvrir la réflexion d'une recherche.
  { column: "pinned", table: "MaiSearchQuery" },
  { column: "reasoning", table: "MaiSearchQuery" },
  { column: "summarySources", table: "MaiSearchQuery" },
  { column: "title", table: "MaiSearchQuery" },
  { column: "next_run_at", table: "mai_search_alerts" },
  { column: "last_digest_hashes", table: "mai_search_alerts" },
  { column: "enabled", table: "mai_search_alerts" },
  // Migration 0069 : le PIN et sa version sont relus à chaque ouverture ; les
  // colonnes reset* portent la réinitialisation par e-mail. Une base
  // partiellement migrée doit être signalée AVANT le déploiement.
  { column: "userId", table: "UserPlugin" },
  { column: "kind", table: "UserPlugin" },
  { column: "mcpServerId", table: "UserPlugin" },
  { column: "encryptedValue", table: "UserPluginSecret" },
  { column: "chatId", table: "ChatSecurity" },
  { column: "publicTokenHash", table: "Chat" },
  { column: "publicCreatedAt", table: "Chat" },
  { column: "publicRevokedAt", table: "Chat" },
  { column: "createdAt", table: "ChatSecurity" },
  { column: "pinHash", table: "ChatSecurity" },
  { column: "pinUpdatedAt", table: "ChatSecurity" },
  // Migration 0108 : la version monotone du PIN remplace la comparaison
  // d'horodatage dans les jetons de déverrouillage.
  { column: "pinVersion", table: "ChatSecurity" },
  { column: "resetCodeHash", table: "ChatSecurity" },
  { column: "resetCodeExpiresAt", table: "ChatSecurity" },
  { column: "resetAttempts", table: "ChatSecurity" },
  { column: "resetLastSentAt", table: "ChatSecurity" },
  { column: "rewardResetApplied", table: "UserFormResponse" },
  { column: "rewardType", table: "UserFormResponse" },
  { column: "questions", table: "UserForm" },
  { column: "isActive", table: "UserForm" },
  { column: "agentApprovalRequired", table: "user_notification_prefs" },
  // Migration 0138 : version en attente de revue admin sur App (séparée de publishedVersion).
  { column: "pendingVersion", table: "App" },
  // Migration 0063 : notifications unifiées. Sans `origin`, la réplication
  // ne sait pas de quelle application vient un événement.
  { column: "origin", table: "Notification" },
  { column: "sourceId", table: "Notification" },
  { column: "sourceMeta", table: "Notification" },
  { column: "executionOwner", table: "AgentRun" },
  { column: "executionLeaseUntil", table: "AgentRun" },
  { column: "isEnabled", table: "UserMemory" },
  { column: "isImportant", table: "UserMemory" },
  { column: "kind", table: "UserMemory" },
  { column: "origin", table: "UserMemory" },
  { column: "sourceMessageId", table: "UserMemory" },
  { column: "status", table: "UserMemory" },
  { column: "originChannel", table: "AgentRun" },
  { column: "mayTaskKind", table: "AgentRun" },
  { column: "idempotencyKey", table: "AgentRun" },
  { column: "planningTaskCompleted", table: "user_notification_prefs" },
  { column: "pushEnabled", table: "user_notification_prefs" },
  { column: "emailDigestFrequency", table: "user_notification_prefs" },
  { column: "lastDigestSentAt", table: "user_notification_prefs" },
  { column: "endpoint", table: "push_subscriptions" },
  { column: "keys_encrypted", table: "push_subscriptions" },
  { column: "disabled_at", table: "push_subscriptions" },
  { column: "quotaWarning", table: "user_notification_prefs" },
  { column: "stopReason", table: "AgentRun" },
  { column: "parentRunId", table: "AgentRun" },
  { column: "scheduleVersionId", table: "AgentScheduleOccurrence" },
  { column: "sourceExcerpt", table: "UserMemory" },
  { column: "confidence", table: "UserMemory" },
  { column: "lastConfirmedAt", table: "UserMemory" },
  { column: "mayTaskLabel", table: "AgentRun" },
  { column: "tags", table: "UserMemory" },
  // Migration 0030 : écran chargé à chaque arrivée sur l'accueil, et
  // décomposition du quota (les tokens de réflexion sont un sous-ensemble des
  // tokens de sortie : ils sont comptés, mais gardés à part).
  { column: "defaultMode", table: "AgentSettings" },
  // Migration 0084 : les préférences de confort (densité, période, alertes)
  // sont lues à chaque ouverture de l'onglet Agent des paramètres.
  { column: "preferences", table: "AgentSettings" },
  { column: "reasoningTokens", table: "UsageEvent" },
  // Migration 0033 : la page Statistiques est la première lecture de
  // `UsageEvent`. Sans ce lien, ses filtres « projet » et « mode » ne sont pas
  // exprimables en SQL et la page ne peut pas fonctionner du tout.
  { column: "chatId", table: "UsageEvent" },
  // Migration 0034 : la dictée vocale et le bouton « Traduire » lisent leurs
  // valeurs dans cette table. Sans ces colonnes, `getUserPreferences`
  // sélectionne des colonnes inexistantes et TOUTE la page des paramètres
  // tombe en 42703 — pas seulement les deux réglages nouveaux.
  { column: "defaultDictationLanguage", table: "user_preferences" },
  { column: "defaultTranslationLanguage", table: "user_preferences" },
  // Migration 0038 : le menu favori (mAI / Site / Vibe / Code) est lu à chaque
  // requête de préférences ; une colonne absente ferait tomber la page
  // Paramètres comme en 0034.
  { column: "defaultApp", table: "user_preferences" },
  { column: "defaultCreationMode", table: "user_preferences" },
  // Migration 0056 : le thème partagé est lu à chaque chargement par mAI,
  // préférences en 42703 comme en 0034/0038.
  { column: "theme", table: "user_preferences" },
  // Migration 0057 : effort de réflexion global dans user_preferences.
  { column: "reasoningLevel", table: "user_preferences" },
  // Migration 0062 : préférences de recherche mAI Search. Elles sont lues à
  // chaque chargement de la page des paramètres ET par la route de
  // recherche : une colonne absente ferait tomber la lecture des préférences
  // en 42703, donc toute la page Paramètres — comme en 0034/0038.
  { column: "searchLanguage", table: "user_preferences" },
  { column: "searchResultCount", table: "user_preferences" },
  { column: "searchSafetyLevel", table: "user_preferences" },
  { column: "searchSources", table: "user_preferences" },
  // Migration 0098 : modèle de résumé par défaut de mAI Search.
  { column: "searchSummaryModel", table: "user_preferences" },
  // Migration 0076 : défauts des nouvelles Pages. Une colonne absente fait
  // échouer la lecture des préférences en 42703, donc toute la page
  // Paramètres.
  { column: "pagesDefaultModel", table: "user_preferences" },
  { column: "pagesDefaultPrompt", table: "user_preferences" },
  // Migration 0080 : police de lecture des Pages. Absente, la lecture des
  // préférences échoue en 42703 et la page Paramètres avec elle.
  { column: "pagesDefaultFont", table: "user_preferences" },
  // Migration 0059 : typage des modèles (chat, audio, image) et fournisseur.
  { column: "type", table: "openrouter_models" },
  { column: "fournisseur", table: "openrouter_models" },
  // Migration 0035 : sans `chatMode`/`chatProjectId`, la page Statistiques
  // retombe sur une jointure `Chat` et les tokens d'une conversation
  // SUPPRIMÉE disparaissent de l'historique — le filtre « mode » ferait
  // chuter le total de tokens sans raison visible.
  { column: "chatMode", table: "UsageEvent" },
  { column: "chatProjectId", table: "UsageEvent" },
  // Migration 0036 : sans `ToolExecution.chatId`/`userId`, les appels de
  // plugins du mode Chat ne sont pas journalisés et le classement « Outils les
  // plus utilisés » affiche 0 exécution pour un plugin très utilisé en Chat.
  { column: "chatId", table: "ToolExecution" },
  { column: "userId", table: "ToolExecution" },
  // Wakie et de ses conversations. Une colonne absente fait répondre 500 au
  // peut plus ni choisir son modèle ni journaliser le bon.
  // Migration 0044 : groupes, épingles et réactions.
  // Migration 0047 : l'annuaire, les fiches publiques et le clonage lisent la
  // persona PUBLIÉE. Une colonne absente fait répondre 500 à la recherche
  // globale, et `clonedFromWakieId` à la création d'un clone.
  // Migration 0048 : la liste des conversations sélectionne toute la ligne.
  // compteur de non-lus n'a plus de sens à porter.
  // colonnes de sélection d'outils, et la configuration de départ lit
  // `onboardingCompleted`. Une colonne absente fait répondre 500 au premier
  // d'assistant — l'application entière est inutilisable.
  // Migration 0046 : la récurrence planifiée est devenue calendaire. Sans ces
  // colonnes, `buildScheduleFromRecord` ne peut pas reconstruire l'heure
  // murale des tâches récurrentes et chaque reprogrammation dérive.
  { column: "timezone", table: "ScheduledMessage" },
  { column: "hour", table: "ScheduledMessage" },
  { column: "minute", table: "ScheduledMessage" },
  { column: "dayOfMonth", table: "ScheduledMessage" },
  { column: "monthlyPolicy", table: "ScheduledMessage" },
  // Migration 0051 : la carte « Connecté » de l'onglet Plugins lit `provider`,
  // `accountLabel`, `scopes` et `expiresAt` sans déchiffrer quoi que ce soit, et
  // `accessToken` porte leBearer de chaque appel d'outil. Une de ces colonnes
  // absente fait répondre 500 à /api/integration et échouer le callback après
  // le consentement — le compte est connecté chez Google et introuvable ici.
  { column: "userId", table: "IntegrationConnection" },
  { column: "provider", table: "IntegrationConnection" },
  { column: "providerAccountId", table: "IntegrationConnection" },
  { column: "accountLabel", table: "IntegrationConnection" },
  { column: "accessToken", table: "IntegrationConnection" },
  { column: "refreshToken", table: "IntegrationConnection" },
  { column: "scopes", table: "IntegrationConnection" },
  { column: "expiresAt", table: "IntegrationConnection" },
  { column: "isPrimary", table: "IntegrationConnection" },
  { column: "revokedAt", table: "IntegrationConnection" },
  // Migration 0052 : le tick cron lit `attempt` et `claimedBy` dans la requête
  // même qui revendique. Une colonne absente fait échouer claimDueTask en 42703
  // AVANT tout appel de modèle — les tâches récurrentes ne partent plus, sans
  // aucun message côté utilisateur.
  // Migration 0053 : le rail sélectionne les Espaces avec `pinned` et les trie
  // dessus, et la mention `@@` écrit le contexte persistant du fil. Une colonne
  // échouer `updateConversation` en 42703 au premier `@@` envoyé.
  // Migration 0055 : la bibliothèque de pages trie ses cartes sur `pinned` et
  // lit les réglages de rendu dans `settings`. `listPages` échoue en 42703 sans
  // ces colonnes — donc à toute ouverture d'un Espace.
  // Migration 0092 : suivi du dernier message pour le tri de la sidebar.
  { column: "lastMessageAt", table: "Chat" },
  // Migration 0123 : activation/désactivation des Skills (mAI Web & mAI Code).
  { column: "isEnabled", table: "Skill" },
  // Migration 0124 : mode Plan, filiation Plan -> Agent et audit mAI Tools.
  { column: "parentChatId", table: "Chat" },
  { column: "planMeta", table: "Chat" },
  { column: "appId", table: "ToolExecution" },
  { column: "channel", table: "ToolExecution" },
  { column: "sourceKind", table: "ToolExecution" },
  // Migration 0127 : coordonnées et adresse de facturation pour la page Paiement/Pricing.
  { column: "user_id", table: "subscription_billing_profiles" },
  { column: "full_name", table: "subscription_billing_profiles" },
  { column: "contact_email", table: "subscription_billing_profiles" },
  { column: "address_line_1", table: "subscription_billing_profiles" },
  { column: "postal_code", table: "subscription_billing_profiles" },
  { column: "city", table: "subscription_billing_profiles" },
  { column: "country", table: "subscription_billing_profiles" },
  { column: "payment_method", table: "subscription_billing_profiles" },
  // Migration 0135 : modèles internes masqués (Search, May, Pages, mAI Assistant).
  { column: "openrouterModelId", table: "InternalModelConfig" },
  // Migration 0149 : anti-rejeu TOTP (RFC 6238 §5.2).
  { column: "last_used_step", table: "user_totp" },
  // Migration 0158 : colonnes critiques des clés d'accès (Passkeys).
  { column: "user_id", table: "user_passkey_settings" },
  { column: "enabled", table: "user_passkey_settings" },
  { column: "id", table: "user_passkeys" },
  { column: "user_id", table: "user_passkeys" },
  { column: "credential_id", table: "user_passkeys" },
  { column: "public_key", table: "user_passkeys" },
  { column: "algorithm", table: "user_passkeys" },
  { column: "counter", table: "user_passkeys" },
  { column: "name", table: "user_passkeys" },
  // Migration 0159 : estimation de jetons sur Message_v2 et curriculum Quizzly en base.
  { column: "estimatedTokens", table: "Message_v2" },
  { column: "questions", table: "QuizzlyCurriculumQuiz" },
  { column: "units", table: "QuizzlyCurriculumChapter" },
  // Migration 0160 : rôle d'invitation de projet et préférence d'échec planifié.
  { column: "role", table: "ProjectInvite" },
  { column: "planningTaskFailed", table: "user_notification_prefs" },
  // Migration 0164 : commentaires et votes d'articles du site.
  { column: "articleSlug", table: "SiteArticleComment" },
  { column: "parentId", table: "SiteArticleComment" },
  { column: "userId", table: "SiteArticleComment" },
  { column: "rating", table: "SiteArticleComment" },
  { column: "helpfulCount", table: "SiteArticleComment" },
  { column: "unhelpfulCount", table: "SiteArticleComment" },
  { column: "editedAt", table: "SiteArticleComment" },
  { column: "commentId", table: "SiteArticleCommentVote" },
  { column: "vote", table: "SiteArticleCommentVote" },
  // Migration 0165 : fournisseurs API tiers et modèles promotionnels temporaires.
  { column: "slug", table: "PromoApiProvider" },
  { column: "baseUrl", table: "PromoApiProvider" },
  { column: "authMode", table: "PromoApiProvider" },
  { column: "apiKeyEncrypted", table: "PromoApiProvider" },
  { column: "apiKeyEnvVar", table: "PromoApiProvider" },
  { column: "extraHeaders", table: "PromoApiProvider" },
  { column: "isActive", table: "PromoApiProvider" },
  { column: "providerId", table: "PromoModel" },
  { column: "upstreamModelId", table: "PromoModel" },
  { column: "minTier", table: "PromoModel" },
  { column: "badgeLabel", table: "PromoModel" },
  { column: "startsAt", table: "PromoModel" },
  { column: "expiresAt", table: "PromoModel" },
  { column: "isActive", table: "PromoModel" },
];

// `mprojects_api_keys` (migrations 0040 et 0106) est créée hors Drizzle par
// le backend. On vérifie ses colonnes uniquement si la table est présente afin
// de ne pas faire échouer une base vierge où elle n'existe pas encore.
const OPTIONAL_TABLE_COLUMNS = [
  { column: "key_prefix", table: "mprojects_api_keys" },
  { column: "key_last4", table: "mprojects_api_keys" },
];

const REQUIRED_INDEXES = [
  "UsageEvent_userId_createdAt_idx",
  "UsageEvent_chatId_idx",
  "Message_v2_chatId_createdAt_id_idx",
  "Stream_chatId_createdAt_idx",
  "ScheduledMessage_userId_status_scheduledAt_idx",
  // Migrations 0035 et 0036 : les deux lectures les plus fréquentes de la page
  // Statistiques (tokens filtrés par mode, appels d'outils du chemin Chat).
  "UsageEvent_userId_chatMode_createdAt_idx",
  "ToolExecution_userId_createdAt_idx",
  // Migration 0051 : l'unicité (compte, fournisseur, compte fournisseur) est ce
  // qui rend un re-consentement idempotent ; sans elle, deux lignes coexistent
  // et getPrimaryConnection choisit un jeton que l'utilisateur a révoqué.
  "IntegrationConnection_userId_provider_accountId_key",
  "IntegrationConnection_userId_provider_idx",
  // Migration 0052 : le tick scanne (status, leaseUntil) pour reprendre les baux
  // expirés, sur tous les comptes à chaque passage. Sans cet index, c'est une
  // Migration 0053 : la liste du rail trie les Espaces du compte par épingle
  // Migration 0055 : la bibliothèque liste les pages D'UN espace et les trie par
  // Migration 0092 : index de pagination historique par épingles et dernier message.
  "Chat_userId_pinned_lastMessageAt_idx",
  // Migration 0109 : un `shareId` de Skill désigne UN Skill. Index unique
  // partiel : sans lui, deux liens publics pouvaient se confondre.
  "Skill_shareId_key",
  // Migration 0114 : unicité du lien de partage d'Agent.
  "Agent_shareId_key",
  // Migration 0115 : alignement des index uniques Drizzle/SQL.
  "SkillUsage_skillId_userId_key",
  "mcp_server_secret_unique_idx",
  "QuizzlyFriendship_paire_idx",
  // Migration 0113 : l'unicité insensible à la casse des identités. Sans ces
  // index, une adresse ou un pseudonyme libéré puis réattribué rouvre les
  // données de l'ancien titulaire, et deux inscriptions concurrentes peuvent
  // créer deux comptes avec la même identité.
  "uq_users_email_lower",
  "uq_users_username_lower",
  // Migrations 0124 & 0125 : filiation Plan -> Agent et mAI Tools.
  "Chat_parentChatId_idx",
  "ToolExecution_userId_appId_createdAt_idx",
  "App_slug_key",
  "AppVersion_appId_version_key",
  "AppInstallation_userId_appKey_key",
  "AppInstallationSecret_installationId_secretKey_key",
  "AppAuthorSecret_appId_secretKey_key",
  // Migration 0158 : unicité des identifiants WebAuthn et lookup par compte.
  "user_passkeys_credential_id_key",
  "user_passkeys_user_id_idx",
  // Migration 0164 : index des commentaires d'articles du site.
  "SiteArticleComment_slug_createdAt_idx",
  "SiteArticleComment_parentId_idx",
  "SiteArticleComment_userId_idx",
  "SiteArticleCommentVote_userId_idx",
  // Migration 0165 : index fournisseurs API tiers et modèles promotionnels.
  "PromoApiProvider_slug_key",
  "PromoModel_providerId_idx",
  "PromoModel_window_idx",
];

const envFiles =
  process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : [".env.local", ".env"];

warnOnInsecureEnvFiles(process.cwd());

let databaseUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
databaseUrl = databaseUrl
  .trim()
  .replace(/^("')+/, "")
  .replace(/(["'])+$/, "")
  .trim();
if (!databaseUrl) {
  for (const file of envFiles) {
    if (!existsSync(file)) continue;
    const content = readFileSync(file, "utf8");
    const match = content.match(
      /(?:DATABASE_URL|POSTGRES_URL)\s*=\s*"?([^"\n]+)"?/
    );
    if (match) {
      databaseUrl = match[1].trim();
      break;
    }
  }
}

if (!databaseUrl) {
  console.error(
    "::error::DATABASE_URL/POSTGRES_URL introuvable (environnement ni fichiers env)."
  );
  process.exit(1);
}

const sql = postgres(databaseUrl, { max: 1, prepare: false });

let target = "(cible inconnue)";
try {
  target = new URL(databaseUrl).host;
} catch {
  // URL non standard : on affiche simplement qu'elle a été fournie.
}

const missingTables = [];
const missingColumns = [];
const missingIndexes = [];

try {
  // Le schéma porteur est résolu dynamiquement (comme dans lib/db/migrate.ts)
  // afin de fonctionner à l'identique sur public et sur tout schéma non-public.
  const workingSchema = await resolveWorkingSchema(sql);
  console.log(`[check-db-schema] Schéma porteur résolu : ${workingSchema}`);

  // Liste complète des tables du schéma porteur (~140 lignes) : on filtre en JS
  // pour éviter les subtilités d'interpolation de listes de postgres.js.
  const allTables = await sql`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = ${workingSchema}
  `;
  const foundTableSet = new Set(allTables.map((row) => row.table_name));
  for (const table of REQUIRED_TABLES) {
    if (!foundTableSet.has(table)) missingTables.push(table);
  }

  const indexes = await sql`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = ${workingSchema}
  `;
  const foundIndexSet = new Set(indexes.map((row) => row.indexname));
  for (const index of REQUIRED_INDEXES) {
    if (!foundIndexSet.has(index)) missingIndexes.push(index);
  }

  const columnsToCheck = [
    ...REQUIRED_COLUMNS,
    ...OPTIONAL_TABLE_COLUMNS.filter(({ table }) => foundTableSet.has(table)),
  ];

  for (const { column, table } of columnsToCheck) {
    const found = await sql`
      SELECT c.column_name
      FROM information_schema.columns c
      WHERE c.table_schema = ${workingSchema}
        AND c.table_name = ${table}
        AND c.column_name = ${column}
      LIMIT 1
    `;
    if (found.length === 0) missingColumns.push(`${table}.${column}`);
  }

  if (
    missingTables.length > 0 ||
    missingColumns.length > 0 ||
    missingIndexes.length > 0
  ) {
    console.error(
      `::error::Schéma de base obsolète sur ${target} (schéma : ${workingSchema}) : migrations non appliquées.`
    );
    if (missingTables.length > 0) {
      console.error(
        `::error::Tables manquantes : ${missingTables.join(", ")}. Exécutez \`pnpm exec tsx lib/db/migrate.ts\` avec le DATABASE_URL de CET environnement avant de déployer.`
      );
    }
    if (missingColumns.length > 0) {
      console.error(
        `::error::Colonnes manquantes : ${missingColumns.join(", ")}.`
      );
    }
    if (missingIndexes.length > 0) {
      console.error(`::error::Index manquants : ${missingIndexes.join(", ")}.`);
    }
    process.exit(1);
  }

  console.log(
    `✓ Schéma de base OK sur ${target} (schéma : ${workingSchema}, ${REQUIRED_TABLES.length} tables, ${REQUIRED_COLUMNS.length} colonnes critiques vérifiées).`
  );
} catch (error) {
  console.error(
    `::error::Vérification du schéma impossible sur ${target} : ${error instanceof Error ? error.message : String(error)}`
  );
  process.exit(1);
} finally {
  await sql.end();
}
