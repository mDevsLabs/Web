// @ts-nocheck
// ---------------------------------------------------------------------------
// BACKEND VIBE HÔTE — exécuté côté serveur Next.js (`local-app.ts`).
// ---------------------------------------------------------------------------
import type { Hono } from "hono";
import type { RegisterMultiFn } from "./vibe-common";
import { handleMAIChat } from "./vibe-mai-chat-handler";

export { generateMAICommentAnswer } from "./vibe-mai-chat-comment";

/**
 * Enregistre les routes du chat mAI Vibe. Le handler lui-même vit dans
 * `vibe-mai-chat-handler.ts` et ses helpers dans des modules dédiés.
 */
export function registerVibeMAIChatRoutes(
  _app: Hono,
  registerMulti: RegisterMultiFn
) {
  registerMulti(
    "post",
    ["/api/vibe/mai/chat", "/vibe/mai/chat", "/v1/mai/chat"],
    handleMAIChat
  );
}
