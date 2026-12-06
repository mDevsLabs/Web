/**
 * ============================================================================
 * VIBE — APPLICATION LOCALE (lib/vibe/server/api/local-app.ts)
 * ============================================================================
 *
 * Une seule app Hono, en mémoire, qui remplace `https://mai.val.run`. Aucun
 * appel réseau sortant : les handlers portés (`backend/`) parlent directement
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

/** Une instance par processus : les handlers n'ont pas d'état de requête. */
export const vibeBackend = buildApp();
