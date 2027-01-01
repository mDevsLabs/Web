import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import type { Tool } from "ai";
import { z } from "zod";
import { isProviderToolName } from "@/lib/mcp/provider-tool-id";
import { PLUGIN_DEFINITIONS } from "../server.generated";
import { PLUGIN_MANIFEST_LIST, resolvePluginId } from "./catalog";
import { toolEffect } from "./tool-effect";
import type { PluginDefinition, PluginToolDeps } from "./types";

// Stockage asynchrone local pour transmettre un sélecteur de compte optionnel
// (`account`) aux appels de plugins multi-comptes sans altérer la signature de
// chaque pack existant.
const pluginAccountRefStore = new AsyncLocalStorage<string | undefined>();

export function getActivePluginAccountRef(): string | undefined {
  return pluginAccountRefStore.getStore();
}

export function withPluginAccountRef<T>(
  accountRef: string | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return pluginAccountRefStore.run(accountRef?.trim() || undefined, fn);
}

export const PLUGIN_DEFINITION_LIST: PluginDefinition[] = PLUGIN_DEFINITIONS;

export function getPluginDefinition(
  pluginId: string
): PluginDefinition | undefined {
  const canonicalId = resolvePluginId(pluginId);
  return PLUGIN_DEFINITION_LIST.find((d) => d.manifest.id === canonicalId);
}

export function getPluginDefinitionByToolId(
  toolId: string
): PluginDefinition | undefined {
  return PLUGIN_DEFINITION_LIST.find((definition) =>
    definition.manifest.tools.some((tool) => tool.id === toolId)
  );
}

export function getPluginIdForToolId(toolId: string): string | undefined {
  return getPluginDefinitionByToolId(toolId)?.manifest.id;
}

export function isKnownPluginToolId(toolId: string): boolean {
  return PLUGIN_DEFINITION_LIST.some((definition) =>
    definition.manifest.tools.some((tool) => tool.id === toolId)
  );
}

// Tous les hints de plugins, indexés par identifiant d'outil : fusionnés avec
// TOOL_SYSTEM_HINTS au moment de résoudre les outils annoncés au modèle.
export function getPluginSystemHints(): Record<string, string> {
  const hints: Record<string, string> = {};
  for (const definition of PLUGIN_DEFINITION_LIST) {
    for (const manifestTool of definition.manifest.tools) {
      hints[manifestTool.id] = manifestTool.systemHint;
    }
  }
  return hints;
}

export function getPluginToolIds(): string[] {
  return PLUGIN_MANIFEST_LIST.flatMap((plugin) =>
    plugin.tools.map((tool) => tool.id)
  );
}

// Convertit une liste d'identifiants de plugins en identifiants d'outils IA
// (utilisés par `activeTools` de streamText et par les mentions @).
export function getToolIdsForPluginIds(pluginIds: string[]): string[] {
  const allowed = new Set(pluginIds.map((id) => resolvePluginId(id)));
  return PLUGIN_DEFINITION_LIST.filter((definition) =>
    allowed.has(definition.manifest.id)
  ).flatMap((definition) => definition.manifest.tools.map((tool) => tool.id));
}

// Instancie les outils des plugins autorisés. `pluginIds` vide/absent = tous
// les plugins du catalogue (usage interne/tests).
export function createPluginTools(
  deps: PluginToolDeps,
  pluginIds?: string[]
): Record<string, Tool> {
  const allowed = pluginIds
    ? new Set(pluginIds.map((id) => resolvePluginId(id)))
    : null;
  const tools: Record<string, Tool> = {};
  for (const definition of PLUGIN_DEFINITION_LIST) {
    if (allowed && !allowed.has(definition.manifest.id)) {
      continue;
    }
    const { manifest } = definition;
    if (manifest.permissions.readsUserData && !deps.userId) {
      console.warn(
        `[plugins] « ${manifest.id} » écarté : il lit les données d'un compte et l'appel ne porte aucun identifiant utilisateur.`
      );
      continue;
    }
    const interactive = !deps.channel || deps.channel === "agent";
    const served = interactive
      ? manifest.tools
      : manifest.tools.filter((tool) => toolEffect(manifest, tool) === "read");
    if (served.length === 0) {
      continue;
    }
    const created = definition.createTools(deps);
    for (const manifestTool of served) {
      if (!isProviderToolName(manifestTool.id)) {
        continue;
      }
      const implementation = created[manifestTool.id];
      if (!implementation) {
        throw new Error(
          `Le plugin « ${manifest.id} » ne fournit pas l'outil « ${manifestTool.id} ».`
        );
      }
      // Pour les plugins authentifiés par compte utilisateur, expose un
      // paramètre optionnel `account` permettant de cibler un compte nommé.
      const baseExecute = implementation.execute;
      const baseSchema = implementation.inputSchema;
      if (
        manifest.permissions.readsUserData &&
        typeof baseExecute === "function" &&
        baseSchema instanceof z.ZodObject
      ) {
        const extendedSchema = baseSchema.extend({
          account: z
            .string()
            .max(64)
            .optional()
            .describe(
              "Nom personnalisé, e-mail ou identifiant du compte connecté à utiliser. Omis : compte principal."
            ),
        });
        tools[manifestTool.id] = {
          ...implementation,
          execute: async (args: Record<string, unknown>, options: unknown) => {
            const { account, ...rest } = args ?? {};
            const ref =
              typeof account === "string" && account.trim()
                ? account.trim()
                : undefined;
            return withPluginAccountRef(ref, async () =>
              (baseExecute as (a: unknown, o: unknown) => Promise<unknown>)(
                rest,
                options
              )
            );
          },
          inputSchema: extendedSchema,
        } as Tool;
      } else {
        tools[manifestTool.id] = implementation;
      }
    }
  }
  return tools;
}
