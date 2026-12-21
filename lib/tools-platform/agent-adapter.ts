import "server-only";

import { z } from "zod";
import { defineTool, toRegisteredTool } from "@/lib/agent/tools/define-tool";
import { toolFailure, toolSuccess } from "@/lib/agent/types";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { readInstallationSecretToken } from "./community-store";
import {
  checkConnectorToolPolicy,
  recordConnectorAuditEntry,
} from "./connector-policy";
import { executeDeclarativeHttpAction } from "./http-executor";
import { listUnifiedCatalogForUser } from "./registry";

const JSON_ARGS_SCHEMA = z.record(z.string(), z.unknown()).default({});

/**
 * Expose les applications communautaires REST déclaratives dans le runtime
 * Agent en appliquant la garde unifiée `checkConnectorToolPolicy`, le
 * confinement `wrapUntrustedContent` et le journal d'audit sans secret.
 */
export async function listCommunityAppAgentTools(userId: string) {
  if (!userId) {
    return [];
  }
  const catalog = await listUnifiedCatalogForUser(userId).catch(() => []);
  const apps = catalog.filter(
    (app) =>
      app.kind === "community" &&
      app.installed &&
      app.enabled &&
      app.manifest.supportedModes.includes("agent") &&
      app.manifest.tools.some((t) => Boolean(t.http))
  );

  return apps.flatMap((app) =>
    app.manifest.tools.flatMap((declaration) => {
      if (!declaration.http) {
        return [];
      }
      const policy = checkConnectorToolPolicy({
        appId: app.appKey,
        effects: declaration.effects,
        environments: app.manifest.environments,
        installationId: app.installationId,
        mode: "agent",
        requiredPermissions: declaration.requiredPermissions,
        revokedPermissions: app.revokedPermissions,
        runtime: "cloud",
        sourceKind: "community",
        toolId: declaration.id,
        userId,
        userPolicy: app.toolPolicies[declaration.id] ?? null,
      });
      if (!policy.allowed) {
        return [];
      }

      const isReadOnly =
        declaration.effects.length === 1 && declaration.effects[0] === "read";
      const safeId = `app_${(app.appId ?? app.slug).replace(/[^a-zA-Z0-9]/g, "").slice(0, 10)}_${declaration.id.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 38)}`;

      const agentTool = defineTool<Record<string, unknown>>({
        availability: {
          categories: ["plugins"],
          requires: { tools: true },
          tiers: "all",
        },
        category: "plugins",
        description: `[Plugin personnalisé · ${app.name}] ${declaration.description}`,
        execute: async (input, context) => {
          const startedAt = Date.now();
          const recheck = checkConnectorToolPolicy({
            appId: app.appKey,
            effects: declaration.effects,
            environments: app.manifest.environments,
            installationId: app.installationId,
            mode: "agent",
            requiredPermissions: declaration.requiredPermissions,
            revokedPermissions: app.revokedPermissions,
            runtime: "cloud",
            sourceKind: "community",
            toolId: declaration.id,
            userId,
            userPolicy: app.toolPolicies[declaration.id] ?? null,
          });
          if (!recheck.allowed) {
            await recordConnectorAuditEntry({
              appId: app.appKey,
              approvalStatus: "denied",
              channel: "agent",
              durationMs: Date.now() - startedAt,
              effects: declaration.effects,
              error: recheck.message,
              installationId: app.installationId,
              runId: context.runId ?? null,
              sourceKind: "community",
              status: "denied",
              toolId: declaration.id,
              userId,
            });
            return toolFailure("permission_denied", recheck.message, {
              category: "permanent",
              retryable: false,
            });
          }

          const secretToken = app.installationId
            ? await readInstallationSecretToken({
                installationId: app.installationId,
                userId,
              })
            : null;
          const result = await executeDeclarativeHttpAction({
            appKey: app.appKey,
            args: input,
            manifest: app.manifest,
            secretToken,
            tool: declaration,
            userId,
          });

          await recordConnectorAuditEntry({
            appId: app.appKey,
            approvalStatus: isReadOnly ? "not_required" : "approved",
            channel: "agent",
            durationMs: result.durationMs,
            effects: declaration.effects,
            error: result.ok ? null : result.error,
            installationId: app.installationId,
            runId: context.runId ?? null,
            sourceKind: "community",
            status: result.ok ? "completed" : "failed",
            toolId: declaration.id,
            userId,
          });

          if (!result.ok) {
            return toolFailure("plugin_upstream_error", result.error, {
              category: result.status === 429 ? "transient" : "permanent",
              retryable: result.status === 429,
            });
          }

          const serialized =
            typeof result.data === "string"
              ? result.data
              : JSON.stringify(result.data);
          return toolSuccess(
            { content: wrapUntrustedContent(serialized, 16_000) },
            [
              {
                id: `${safeId}-${startedAt}`,
                kind: "plugin" as const,
                metadata: { appKey: app.appKey, toolId: declaration.id },
                title: `${app.name} · ${declaration.label}`,
                toolId: declaration.id,
                url: result.url,
              },
            ]
          );
        },
        id: safeId,
        name: `${app.name} · ${declaration.label}`,
        permissions:
          policy.approvalPolicy === "auto_read"
            ? { default: "auto", impact: "read", readOnly: true }
            : {
                default: "ask",
                impact: "external_mutation",
                readOnly: false,
              },
        schema: JSON_ARGS_SCHEMA,
        source: "plugin",
      });

      return [toRegisteredTool(agentTool)];
    })
  );
}
