// @ts-nocheck
// ---------------------------------------------------------------------------
// PORTAGE HÔTE — copie fidèle de vibe-posts.ts (backend Val Town).
// Transformations : imports .ts sans extension, npm:hono -> hono,
// Deno.env -> process.env, KV SQLite remplacé par un stub (config.ts).
// Ce code Deno n'était pas dans le périmètre de types du projet ; il est
// exécuté tel quel par Next, sans réécriture métier.
// ---------------------------------------------------------------------------
/**
 * ============================================================================
 * VIBE SOCIAL PLATFORM — POSTS ROUTES ORCHESTRATOR (vibe-posts.ts)
 * Point d'entrée historique des routes posts : ré-exporte les helpers
 * (vibe-posts-core.ts) pour compatibilité ascendante et délègue
 * l'enregistrement aux modules CRUD (vibe-posts-crud.ts) et engagement
 * (vibe-posts-engage.ts). Le fil est monté une seule fois, depuis vibe.ts,
 * avant les posts : /v1/posts/top doit primer sur /v1/posts/:id.
 * ============================================================================
 */

import type { Hono } from "hono";
import type { RegisterMultiFn } from "./vibe-common";
import { ensurePostColumns } from "./vibe-posts-core";
import { registerPostCrudRoutes } from "./vibe-posts-crud";
import { registerPostEngagementRoutes } from "./vibe-posts-engage";

export { registerVibeFeedRoutes } from "./vibe-feed";
export {
  attachCollaborators,
  attachPolls,
  attachPollsAndCollabs,
  attachQuotedPosts,
  ensurePostColumns,
  fetchPostMedia,
  isUuid,
  publishDuePosts,
  stripHtmlTags,
  visibilityFilter,
} from "./vibe-posts-core";

export function registerVibePostsRoutes(
  app: Hono,
  registerMulti: RegisterMultiFn
) {
  // Protection contre le double enregistrement (idempotence)
  if ((app as any).__vibe_posts_registered) return;
  (app as any).__vibe_posts_registered = true;

  // Garantir les colonnes en tâche de fond dès le chargement du serveur
  ensurePostColumns().catch(() => {});

  // CRUD + extensions (création, sondages, stats, collab, programmés, brouillons…)
  registerPostCrudRoutes(registerMulti);

  // Engagement (likes, reposts, feedback, bookmarks, commentaires, vues, pin…)
  registerPostEngagementRoutes(registerMulti);
}
