// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie fidèle de vibe.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
// Ce code Deno n'était pas dans le périmètre de types du projet ; il est
// exécuté tel quel par Next, sans réécriture métier.
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — API ADAPTER (vibe.ts)
 * Root orchestrator mounting all modular Vibe & mAI sub-routes
 * Compatible with https://mai.val.run (/v1/, /vibe/, /api/vibe/)
 * ============================================================================
 */

import type { Hono } from "hono";
import { registerVibeBooksRoutes } from "./vibe-books";
import { registerVibeCircleRoutes } from "./vibe-circle";
import { createRegisterMulti } from "./vibe-common";
import { registerVibeDMsRoutes } from "./vibe-dms";
import { registerVibeFeedRoutes } from "./vibe-feed";
import { registerVibeMAIRoutes } from "./vibe-mai";
import { registerVibePostsRoutes } from "./vibe-posts";
import { registerVibeSettingsRoutes } from "./vibe-settings";
import { registerVibeStoriesRoutes } from "./vibe-stories";
import { registerVibeUsersRoutes } from "./vibe-users";

export { registerVibeBooksRoutes } from "./vibe-books";
export { registerVibeDMsRoutes } from "./vibe-dms";
export { registerVibeFeedRoutes } from "./vibe-feed";
export { registerVibeMAIRoutes } from "./vibe-mai";
export { MAIAgentFleet } from "./vibe-mai-fleet";
export { registerVibePostsRoutes } from "./vibe-posts";
// Re-export core classes & types for external modules and tests
export {
  type FeedTunerWeights,
  HybridRecommender,
  type PostCandidate,
  type RecommendationSignal,
} from "./vibe-recommender";
export { registerVibeSettingsRoutes } from "./vibe-settings";
export { registerVibeStoriesRoutes } from "./vibe-stories";
export { registerVibeUsersRoutes } from "./vibe-users";

/**
 * Registers all Vibe Social Network and mAI Engine routes on the main Hono application
 */
export function registerVibeRoutes(app: Hono) {
  const registerMulti = createRegisterMulti(app);

  // Mount modular route domains
  // Feed avant Posts : l'ordre d'enregistrement fait foi dans le routeur Hono,
  // la route statique /v1/posts/top (feed) doit primer sur /v1/posts/:id (posts).
  registerVibeFeedRoutes(app, registerMulti);
  registerVibePostsRoutes(app, registerMulti);
  registerVibeUsersRoutes(app, registerMulti);
  registerVibeDMsRoutes(app, registerMulti);
  registerVibeSettingsRoutes(app, registerMulti);
  registerVibeMAIRoutes(app, registerMulti);
  registerVibeCircleRoutes(app, registerMulti);
  registerVibeBooksRoutes(app, registerMulti);
  // Stories après les domaines établis : leurs chemins sont sous /v1/stories…,
  // donc sans collision, mais le module interne enregistre ses statiques
  // (tray, active, archive, quota) avant ses routes paramétrées /:id.
  registerVibeStoriesRoutes(app, registerMulti);
}
