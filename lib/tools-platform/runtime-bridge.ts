import "server-only";

import { type Tool, tool } from "ai";
import { z } from "zod";
import type { AgentMode } from "@/lib/agent/channel";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";
import { readInstallationSecretToken } from "./community-store";
import {
  checkConnectorToolPolicy,
  recordConnectorAuditEntry,
} from "./connector-policy";
import { executeDeclarativeHttpAction } from "./http-executor";
import type { AppToolDeclaration } from "./manifest";
import { listUnifiedCatalogForUser } from "./registry";

/**
 * Pont d'exécution unifié des applications communautaires REST déclaratives
 * (et projection sécurisée) pour Chat, Agent, Plan (lecture seule) et May.
 *
 * Chaque invocation passe par :
 *  1. `checkConnectorToolPolicy` (mode, flags, révocations, opt-in May),
 *  2. `executeDeclarativeHttpAction` (SSRF DNS-pinned, Redis rate limit, caps),
 *  3. `wrapUntrustedContent` (défense anti-injection de prompt),
 *  4. `recordConnectorAuditEntry` (audit sans secret ni donnée sensible).
 */

const JSON_ARGS_SCHEMA = z.record(z.string(), z.unknown()).default({});

function safeToolKey(appId: string, toolId: string): string {
  const cleanApp = appId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10);
  const cleanTool = toolId.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 38);
  return `app_${cleanApp}_${cleanTool}`;
}

export async function buildDeclarativeAppAiTools(params: {
  chatId?: string | null;
  mayConnectorCategories?: Readonly<Record<string, boolean>> | null;
  mode: AgentMode;
  onApprovalRequired?: (info: {
    appKey: string;
    appName: string;
    args: Record<string, unknown>;
    declaration: AppToolDeclaration;
    toolKey: string;
  }) => Promise<{ allowed: boolean; message?: string }>;
  runId?: string | null;
  userId: string;
}): Promise<{
  toolIds: string[];
  tools: Record<string, Tool>;
}> {
  if (!params.userId) {
    return { toolIds: [], tools: {} };
  }

  const catalog = await listUnifiedCatalogForUser(params.userId).catch(
    () => []
  );
  const communityApps = catalog.filter(
    (app) =>
      app.kind === "community" &&
      app.installed &&
      app.enabled &&
      app.manifest.supportedModes.includes(params.mode) &&
      app.manifest.tools.some((t) => Boolean(t.http))
  );

  const tools: Record<string, Tool> = {};
  const toolIds: string[] = [];

  for (const app of communityApps) {
    for (const declaration of app.manifest.tools) {
      if (!declaration.http) {
        continue;
      }

      const policyCheck = checkConnectorToolPolicy({
        appId: app.appKey,
        chatId: params.chatId,
        effects: declaration.effects,
        environments: app.manifest.environments,
        installationId: app.installationId,
        mayConnectorCategories: params.mayConnectorCategories,
        mode: params.mode,
        requiredPermissions: declaration.requiredPermissions,
        revokedPermissions: app.revokedPermissions,
        runId: params.runId,
        runtime: "cloud",
        sourceKind: "community",
        toolId: declaration.id,
        userId: params.userId,
        userPolicy: app.toolPolicies[declaration.id] ?? null,
      });

      if (!policyCheck.allowed) {
        continue;
      }

      const key = safeToolKey(app.appId ?? app.slug, declaration.id);
      toolIds.push(key);

      tools[key] = tool({
        description: `[Plugin personnalisé · ${app.name}] ${declaration.description}`,
        execute: async (rawArgs) => {
          const startedAt = Date.now();
          // Recontrôle systématique à l'exécution (révocation temps réel)
          const recheck = checkConnectorToolPolicy({
            appId: app.appKey,
            chatId: params.chatId,
            effects: declaration.effects,
            environments: app.manifest.environments,
            installationId: app.installationId,
            mayConnectorCategories: params.mayConnectorCategories,
            mode: params.mode,
            requiredPermissions: declaration.requiredPermissions,
            revokedPermissions: app.revokedPermissions,
            runId: params.runId,
            runtime: "cloud",
            sourceKind: "community",
            toolId: declaration.id,
            userId: params.userId,
            userPolicy: app.toolPolicies[declaration.id] ?? null,
          });
          if (!recheck.allowed) {
            await recordConnectorAuditEntry({
              appId: app.appKey,
              approvalStatus: "denied",
              channel: params.mode,
              chatId: params.chatId,
              durationMs: Date.now() - startedAt,
              effects: declaration.effects,
              error: recheck.message,
              installationId: app.installationId,
              runId: params.runId,
              sourceKind: "community",
              status: "denied",
              toolId: declaration.id,
              userId: params.userId,
            });
            return { error: recheck.message };
          }

          let approvalStatus: "not_required" | "approved" | "denied" =
            "not_required";
          if (
            recheck.approvalPolicy === "always_ask" ||
            recheck.approvalPolicy === "session_allow"
          ) {
            if (!params.onApprovalRequired) {
              await recordConnectorAuditEntry({
                appId: app.appKey,
                approvalStatus: "denied",
                channel: params.mode,
                chatId: params.chatId,
                durationMs: Date.now() - startedAt,
                effects: declaration.effects,
                error: "Approbation requise indisponible dans ce canal.",
                installationId: app.installationId,
                runId: params.runId,
                sourceKind: "community",
                status: "denied",
                toolId: declaration.id,
                userId: params.userId,
              });
              return {
                error:
                  "Cette action exige votre approbation explicite dans Agent ou May.",
              };
            }
            const approval = await params.onApprovalRequired({
              appKey: app.appKey,
              appName: app.name,
              args: rawArgs,
              declaration,
              toolKey: key,
            });
            if (!approval.allowed) {
              approvalStatus = "denied";
              await recordConnectorAuditEntry({
                appId: app.appKey,
                approvalStatus,
                channel: params.mode,
                chatId: params.chatId,
                durationMs: Date.now() - startedAt,
                effects: declaration.effects,
                error: approval.message ?? "Action refusée.",
                installationId: app.installationId,
                runId: params.runId,
                sourceKind: "community",
                status: "denied",
                toolId: declaration.id,
                userId: params.userId,
              });
              return {
                error: approval.message ?? "Action en attente d'approbation.",
              };
            }
            approvalStatus = "approved";
          }

          const secretToken = app.installationId
            ? await readInstallationSecretToken({
                installationId: app.installationId,
                userId: params.userId,
              })
            : null;

          const result = await executeDeclarativeHttpAction({
            appKey: app.appKey,
            args: rawArgs,
            manifest: app.manifest,
            secretToken,
            tool: declaration,
            userId: params.userId,
          });

          await recordConnectorAuditEntry({
            appId: app.appKey,
            approvalStatus,
            channel: params.mode,
            chatId: params.chatId,
            durationMs: result.durationMs,
            effects: declaration.effects,
            error: result.ok ? null : result.error,
            installationId: app.installationId,
            runId: params.runId,
            sourceKind: "community",
            status: result.ok ? "completed" : "failed",
            toolId: declaration.id,
            userId: params.userId,
          });

          if (!result.ok) {
            return { error: result.error };
          }

          const serialized =
            typeof result.data === "string"
              ? result.data
              : JSON.stringify(result.data);
          return {
            content: wrapUntrustedContent(serialized, 16_000),
            source: {
              title: `${app.name} · ${declaration.label}`,
              url: result.url,
            },
            status: result.status,
          };
        },
        inputSchema: JSON_ARGS_SCHEMA,
      });
    }
  }

  return { toolIds, tools };
}
