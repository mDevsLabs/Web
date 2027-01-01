import "server-only";

import { getMcpServersByUserId, getUserMcpPrefs } from "@/lib/db/queries/mcp";
import { getPluginInstallationsByUserId } from "@/lib/db/queries/planning";
import { getSkillsByUserId } from "@/lib/db/queries/skills";
import { mcpServerToConfig } from "@/lib/mcp/chat-tools";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import { getPluginManifest } from "@/lib/plugins/core/catalog";
import { listUserPlugins } from "@/lib/plugins/core/user-plugin-store";

export type SyncedCodePlugin = {
  category: string;
  description: string;
  endpointPath: string;
  hasToken?: boolean;
  id: string;
  kind: "builtin" | "oauth";
  mcpTarget: string;
  name: string;
  slug: string;
  toolIds: string[];
  version?: string;
};

export type SyncedCodeMcpServer = {
  authType: string;
  cachedToolCount: number;
  endpointPath: string;
  gatewayTarget: string;
  id: string;
  name: string;
  slug: string;
  transport: string;
  uptimeStatus: string | null;
};

export type SyncedCodeSkill = {
  description: string;
  id: string;
  markdown: string;
  name: string;
  slug: string;
  tools: string[];
  updatedAt: string | null;
};

export type CodeSyncBundle = {
  endpoints: {
    pluginsMcpPath: string | null;
  };
  mcpServers: SyncedCodeMcpServer[];
  plugins: SyncedCodePlugin[];
  skills: SyncedCodeSkill[];
  syncedAt: string;
};

/**
 * Normalise un libellé en identifiant compatible MCP / Skill mAI Code
 * (`[a-z0-9_-]`), sans accent ni caractère de contrôle.
 */
export function toSafeCodeSlug(raw: string, fallback: string): string {
  const normalized = raw
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9_-]+/g, "-")
    .replaceAll(/-+/g, "-")
    .replaceAll(/^-+|-+$/g, "");
  return normalized.length > 0 ? normalized.slice(0, 48) : fallback;
}

function makeUniqueSlug(base: string, used: Set<string>, id: string): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  const suffix = toSafeCodeSlug(id.slice(0, 8), "item");
  let candidate = `${base.slice(0, 39)}-${suffix}`;
  let index = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 36)}-${suffix}-${index}`;
    index += 1;
  }
  used.add(candidate);
  return candidate;
}

function yamlScalar(value: string): string {
  return JSON.stringify(value.replaceAll(/\r?\n/g, " ").trim());
}

function formatSkillMarkdown(params: {
  description: string;
  instructions: string;
  name: string;
  parameters: unknown;
  slug: string;
  tags: unknown;
  tools: string[];
}): string {
  const lines: string[] = [
    "---",
    `name: ${yamlScalar(params.slug)}`,
    `description: ${yamlScalar(params.description || params.name)}`,
    "---",
    "",
    `# ${params.name}`,
    "",
  ];

  if (params.description) {
    lines.push(params.description.trim(), "");
  }

  lines.push("## Instructions", "", params.instructions.trim(), "");

  if (params.tools.length > 0) {
    lines.push(
      "## Outils associés",
      "",
      params.tools.map((toolId) => `- \`${toolId}\``).join("\n"),
      ""
    );
  }

  if (Array.isArray(params.parameters) && params.parameters.length > 0) {
    const paramLines: string[] = [];
    for (const raw of params.parameters) {
      if (!raw || typeof raw !== "object") {
        continue;
      }
      const p = raw as {
        defaultValue?: unknown;
        description?: unknown;
        name?: unknown;
        required?: unknown;
      };
      if (typeof p.name !== "string" || !p.name.trim()) {
        continue;
      }
      const req = p.required === true ? " (requis)" : "";
      const desc =
        typeof p.description === "string" && p.description.trim()
          ? ` — ${p.description.trim()}`
          : "";
      const def =
        typeof p.defaultValue === "string" && p.defaultValue.trim()
          ? ` [défaut : ${p.defaultValue.trim()}]`
          : "";
      paramLines.push(`- \`${p.name.trim()}\`${req}${desc}${def}`);
    }
    if (paramLines.length > 0) {
      lines.push("## Paramètres", "", ...paramLines, "");
    }
  }

  if (Array.isArray(params.tags) && params.tags.length > 0) {
    const tags = params.tags
      .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      .map((t) => t.trim());
    if (tags.length > 0) {
      lines.push(`**Mots-clés** : ${tags.join(", ")}`, "");
    }
  }

  return `${lines.join("\n").trim()}\n`;
}

/**
 * Construit le bundle de synchronisation Web -> mAI Code pour un compte :
 * - plugins natifs installés + plugins OAuth actifs (exposés via `/api/code/mcp/plugins`) ;
 * - serveurs MCP personnels activés et autorisés par la politique d'exécution ;
 * - skills enregistrés dans mAI Web, sérialisés en documents SKILL.md autonomes.
 *
 * Aucun secret déchiffré ni URL interne d'infrastructure n'est inclus :
 * l'exécution passe exclusivement par les passerelles MCP authentifiées.
 */
export type CodeSyncMode = "agent" | "plan";

export function parseCodeSyncMode(
  raw: string | null | undefined
): CodeSyncMode {
  return raw?.trim().toLowerCase() === "plan" ? "plan" : "agent";
}

export async function buildCodeSyncBundle(params: {
  mode?: CodeSyncMode;
  userId: string;
}): Promise<CodeSyncBundle> {
  const { userId } = params;
  const mode: CodeSyncMode = params.mode === "plan" ? "plan" : "agent";
  const modeQuery = mode === "plan" ? "?mode=plan" : "";
  const [installations, customPlugins, mcpServers, rawMcpPrefs, userSkills] =
    await Promise.all([
      getPluginInstallationsByUserId({ userId }),
      listUserPlugins(userId),
      getMcpServersByUserId({ userId }),
      getUserMcpPrefs(userId),
      getSkillsByUserId({ userId }),
    ]);

  const usedPluginSlugs = new Set<string>(["mai_plugins", "plugins"]);
  const seenBuiltinPluginIds = new Set<string>();
  const plugins: SyncedCodePlugin[] = [];
  for (const installation of installations) {
    if (!installation.isEnabled) {
      continue;
    }
    const manifest = getPluginManifest(installation.pluginId);
    if (!manifest || seenBuiltinPluginIds.has(manifest.id)) {
      continue;
    }
    seenBuiltinPluginIds.add(manifest.id);
    const visibleTools =
      mode === "plan"
        ? manifest.tools.filter((t) => t.effect !== "write")
        : manifest.tools;
    if (mode === "plan" && visibleTools.length === 0) {
      continue;
    }

    const gatewayTarget = `plugin-${manifest.id}`;
    plugins.push({
      category: manifest.category,
      description: manifest.description,
      endpointPath: `/api/code/mcp/${gatewayTarget}${modeQuery}`,
      id: manifest.id,
      kind: "builtin",
      mcpTarget: gatewayTarget,
      name: manifest.name,
      slug: makeUniqueSlug(
        toSafeCodeSlug(manifest.id, "plugin"),
        usedPluginSlugs,
        manifest.id
      ),
      toolIds: visibleTools.map((t) => t.id),
      version: installation.version,
    });
  }

  for (const custom of customPlugins) {
    if (!custom.isEnabled || custom.kind !== "oauth") {
      continue;
    }
    const gatewayTarget = `plugin-${custom.id}`;
    plugins.push({
      category: "custom-oauth",
      description: custom.description || `Plugin OAuth ${custom.name}`,
      endpointPath: `/api/code/mcp/${gatewayTarget}${modeQuery}`,
      hasToken: Boolean(custom.connected),
      id: custom.id,
      kind: "oauth",
      mcpTarget: gatewayTarget,
      name: custom.name,
      slug: makeUniqueSlug(
        toSafeCodeSlug(custom.name, "oauth"),
        usedPluginSlugs,
        custom.id
      ),
      toolIds: ["readCustomPlugin"],
    });
  }

  const runtimePrefs = toMcpRuntimePreferences(rawMcpPrefs);
  const syncedMcpServers: SyncedCodeMcpServer[] = [];
  const usedMcpSlugs = new Set<string>(["mai_plugins", "plugins"]);

  if (!runtimePrefs.globalKillSwitch) {
    for (const server of mcpServers) {
      if (server.isEnabled === false) {
        continue;
      }
      try {
        assertMcpRuntimeEnabled(mcpServerToConfig(server), runtimePrefs);
      } catch {
        // Exclu si la politique Web actuelle (ex. allowStdio=false) interdit l'exécution.
        continue;
      }

      const baseSlug = `mai-${toSafeCodeSlug(server.name, "mcp")}`;
      const slug = makeUniqueSlug(baseSlug, usedMcpSlugs, server.id);
      const cachedTools = Array.isArray(server.toolsCache)
        ? server.toolsCache
        : [];
      const gatewayTarget = `server-${server.id}`;

      syncedMcpServers.push({
        authType: server.authType ?? "none",
        cachedToolCount: cachedTools.length,
        endpointPath: `/api/code/mcp/${gatewayTarget}${modeQuery}`,
        gatewayTarget,
        id: server.id,
        name: server.name,
        slug,
        transport: server.transport,
        uptimeStatus: server.uptimeStatus ?? null,
      });
    }
  }

  const usedSkillSlugs = new Set<string>();
  const syncedSkills: SyncedCodeSkill[] = [];
  for (const skill of userSkills) {
    if (skill.isEnabled === false) {
      continue;
    }
    const slug = makeUniqueSlug(
      `mai-${toSafeCodeSlug(skill.name, "skill")}`,
      usedSkillSlugs,
      skill.id
    );
    const tools = Array.isArray(skill.tools)
      ? skill.tools.filter((t): t is string => typeof t === "string")
      : [];
    const description =
      skill.description?.trim() || `Compétence mAI Web : ${skill.name}`;

    syncedSkills.push({
      description,
      id: skill.id,
      markdown: formatSkillMarkdown({
        description,
        instructions: skill.instructions ?? "",
        name: skill.name,
        parameters: skill.parameters,
        slug,
        tags: skill.tags,
        tools,
      }),
      name: skill.name,
      slug,
      tools,
      updatedAt:
        skill.updatedAt instanceof Date ? skill.updatedAt.toISOString() : null,
    });
  }

  return {
    endpoints: {
      pluginsMcpPath:
        plugins.length > 0 ? `/api/code/mcp/plugins${modeQuery}` : null,
    },
    mcpServers: syncedMcpServers,
    plugins,
    skills: syncedSkills,
    syncedAt: new Date().toISOString(),
  };
}
