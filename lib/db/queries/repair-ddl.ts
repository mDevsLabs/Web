import "server-only";

export type RunQuery = (query: Promise<unknown>) => Promise<void>;

export { ensureChatAndProjectTables } from "./repair-ddl/chat-and-projects";
export {
  ensureCoreAndAuthTables,
  repairDriftSchema,
} from "./repair-ddl/drift-and-auth";
export { ensureMcpAndNotificationTables } from "./repair-ddl/mcp-and-notifications";
export { ensureSkillAndAgentTables } from "./repair-ddl/skills-and-agents";
