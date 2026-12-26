import type { SlashCommandAction } from "@/lib/chat/slash-command-catalog";

/**
 * Groupement purement déclaratif des commandes `/` pour la nouvelle palette
 * à onglets/sections (`components/chat/slash-commands.tsx`).
 */

export type SlashGroupId =
  "all" | "context" | "session" | "tools" | "navigation" | "custom";

export const SLASH_GROUP_LABELS: Record<SlashGroupId, string> = {
  all: "Tout",
  context: "Contexte",
  custom: "Perso",
  navigation: "Navigation",
  session: "Session",
  tools: "Outils",
};

export const SLASH_GROUP_ORDER: readonly SlashGroupId[] = [
  "context",
  "session",
  "tools",
  "navigation",
  "custom",
];

export function resolveSlashCommandGroup(
  action: SlashCommandAction
): Exclude<SlashGroupId, "all"> {
  if (action === "custom") return "custom";
  if (
    action === "compact" ||
    action === "ghost" ||
    action === "tool-memory" ||
    action === "tool-summary"
  ) {
    return "context";
  }
  if (
    action === "new" ||
    action === "clear" ||
    action === "rename" ||
    action === "export" ||
    action === "delete" ||
    action === "purge" ||
    action === "model" ||
    action === "bots" ||
    action === "theme"
  ) {
    return "session";
  }
  if (
    action === "usage" ||
    action === "library" ||
    action === "projects" ||
    action === "planning" ||
    action === "search" ||
    action === "home"
  ) {
    return "navigation";
  }
  return "tools";
}
