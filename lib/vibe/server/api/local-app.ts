/**
 * ============================================================================
 * VIBE — APPLICATION LOCALE (lib/vibe/server/api/local-app.ts)
 * ============================================================================
 *
 * Une seule app Hono, en mémoire, pour les routes Vibe. Aucun
 * appel réseau sortant : les handlers (`backend/`) parlent directement
 * au Neon partagé via `getDb()`.
 *
 * Ordre d'enregistrement, identique à `main.ts` :
 *   adaptateurs hôte → Vibe (feed, posts, users, dms, settings, mai, circle,
 *   books, stories) → temps réel → outils IA du composer.
 *
 * `registerHostAdapters` passe en premier : ses chemins (`/v1/models`,
 * `/v1/logout`) n'existent pas dans le backend porté, mais l'ordre garantit
 * qu'une future copie ne les écrase pas silencieusement.
 */
import "server-only";
import { Hono } from "hono";
import { registerRealtimeRoutes } from "./backend/realtime";
import { registerStorageRoutes } from "./backend/storage";
import { registerVibeRoutes } from "./backend/vibe";
import { registerVibeAIRoutes } from "./backend/vibe-ai";
import { registerHostAdapters } from "./host-adapters";

function buildApp(): Hono {
  const app = new Hono();
  registerHostAdapters(app);
  registerStorageRoutes(app);
  registerVibeRoutes(app);
  registerRealtimeRoutes(app);
  registerVibeAIRoutes(app);
  return app;
}

let cachedApp: Hono | null = null;

/**
 * Instanciation paresseuse : construire l'app Hono au chargement du module
 * déclenchait les routes et leurs `ensure*` SQL dès `next build`, alors que
 * la base de données n'est pas nécessairement joignable à cette étape.
 */
export function getVibeBackend(): Hono {
  if (!cachedApp) {
    cachedApp = buildApp();
  }
  return cachedApp;
}

/** Une instance par processus : les handlers n'ont pas d'état de requête. */
export const vibeBackend = {
  fetch(request: Request, ...rest: unknown[]) {
    return getVibeBackend().fetch(request, ...(rest as []));
  },
};
