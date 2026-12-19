import type { RegisterMultiFn } from "./vibe-common";
import { registerPostCrudCoreRoutes } from "./posts-crud/create-and-stats";
import { registerPostCrudManageRoutes } from "./posts-crud/manage-and-drafts";

export function registerPostCrudRoutes(registerMulti: RegisterMultiFn) {
  registerPostCrudCoreRoutes(registerMulti);
  registerPostCrudManageRoutes(registerMulti);
}
