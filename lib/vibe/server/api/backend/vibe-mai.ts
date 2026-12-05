// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie fidèle de vibe-mai.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
// Ce code Deno n'était pas dans le périmètre de types du projet ; il est
// exécuté tel quel par Next, sans réécriture métier.
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — mAI CHAT & QUOTAS (vibe-mai.ts)
 * Point d'entrée : orchestration des routes mAI + réexports du socle partagé.
 * Le module est scindé (limite de taille Val Town) en :
 *  - vibe-mai-core.ts           socle partagé (tables, helpers, détection, formatage)
 *  - vibe-mai-chat.ts           chat mAI + réponse /mai en commentaire
 *  - vibe-mai-conversations.ts  historique et CRUD des conversations
 *  - vibe-mai-execute.ts        régénération, exécution/refus d'outils
 *  - vibe-mai-settings.ts       quotas, modulation, catalogue des outils
 * Les outils sensibles nécessitent une approbation explicite de l'utilisateur
 * sauf si le réglage `mai_auto_approve_tools` est activé.
 * ============================================================================
 */

import type { Hono } from "hono";
import type { RegisterMultiFn } from "./vibe-common";
import { registerVibeMAIChatRoutes } from "./vibe-mai-chat";
import { registerVibeMAIConversationRoutes } from "./vibe-mai-conversations";
import { ensureMAIConversations } from "./vibe-mai-core";
import { registerVibeMAIExecuteRoutes } from "./vibe-mai-execute";
import { registerVibeMAISettingsRoutes } from "./vibe-mai-settings";

export { generateMAICommentAnswer } from "./vibe-mai-chat";
export { buildPostContext, getOpenRouterKey } from "./vibe-mai-core";

export function registerVibeMAIRoutes(
  app: Hono,
  registerMulti: RegisterMultiFn
) {
  ensureMAIConversations();
  registerVibeMAIChatRoutes(app, registerMulti);
  registerVibeMAIConversationRoutes(app, registerMulti);
  registerVibeMAIExecuteRoutes(app, registerMulti);
  registerVibeMAISettingsRoutes(app, registerMulti);
}
