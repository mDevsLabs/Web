import type { Hono } from "hono";
import type { RegisterMultiFn } from "./vibe-common";
import { registerVibeUsersReadRoutes } from "./users/read";
import { registerVibeUsersWriteRoutes } from "./users/write-and-social";

export function registerVibeUsersRoutes(app: Hono, registerMulti: RegisterMultiFn) {
  registerVibeUsersReadRoutes(app, registerMulti);
  registerVibeUsersWriteRoutes(app, registerMulti);
}
