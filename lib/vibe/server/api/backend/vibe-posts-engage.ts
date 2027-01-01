import type { RegisterMultiFn } from "./vibe-common";
import { registerPostInteractionsRoutes } from "./posts-engage/interactions";
import { registerPostCommentsAndPinsRoutes } from "./posts-engage/comments-and-pins";

export function registerPostEngagementRoutes(registerMulti: RegisterMultiFn) {
  registerPostInteractionsRoutes(registerMulti);
  registerPostCommentsAndPinsRoutes(registerMulti);
}
