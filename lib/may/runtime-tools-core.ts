import "server-only";

import { tool } from "ai";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { CanonicalTier } from "@/lib/auth/plan";
import { dbReady } from "@/lib/db/queries/connection";
import { document } from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import type { MayWriteCategory } from "@/lib/may/contracts";
import {
  listMayInterests,
  upsertDeclaredOrManualInterest,
} from "@/lib/may/interests";
import {
  createSharedMemoryFromMay,
  getSharedMemoryContextLines,
} from "@/lib/may/memory";
import {
  cancelMayBackgroundTaskByQuery,
  launchMayBackgroundTask,
  listActiveMayBackgroundTasks,
} from "@/lib/may/tasks";
import {
  HOURLY_ONLY_ERROR_MESSAGE,
  isFullHourDate,
} from "@/lib/planning/hourly-policy";
import { listUnifiedCatalogForUser } from "@/lib/tools-platform/registry";
import { generateUUID } from "@/lib/utils";

/**
 * Outils de gestion métier du runtime May (tâches de fond, documents,
 * centres d'intérêt, mémoire partagée et plugins cloud).
 */

export type MayGateWriteFn = (opts: {
  category: MayWriteCategory;
  dataSummary: string;
  effect:
    | "write_non_destructive"
    | "delete"
    | "payment"
    | "external_send"
    | "permission_change"
    | "security_change"
    | "unknown";
  effectDescription: string;
  paramsPayload: Record<string, unknown>;
  title: string;
  toolId: string;
}) => Promise<
  { allowed: true } | { allowed: false; approvalId: string; message: string }
>;

export function buildMayCoreEntityTools(params: {
  chatId: string;
  gateWrite: MayGateWriteFn;
  runId: string;
  sessionToken?: string | null;
  tier: CanonicalTier;
  userId: string;
  userMessageId: string;
}) {
  const { chatId, gateWrite, runId, tier, userId } = params;

  return {
    manage_background_tasks: tool({
      description:
        "Lance une tâche en arrière-plan (recherche approfondie, synthèse, suivi), liste vos tâches actives en langage humain ou annule une tâche à la demande de l'utilisateur.",
      execute: async (input) => {
        if (input.action === "list") {
          const active = await listActiveMayBackgroundTasks(userId);
          return {
            tasks: active.map((t) => ({
              createdAt: t.createdAt,
              kind: t.kind,
              label: t.label,
            })),
          };
        }

        if (input.action === "cancel") {
          const res = await cancelMayBackgroundTaskByQuery({
            query: input.query,
            userId,
          });
          if (res.status === "ambiguous") {
            return {
              matchingLabels: res.matchingLabels,
              message:
                "Plusieurs tâches correspondent : demande à l'utilisateur de préciser laquelle en citant uniquement ces libellés courts.",
              status: "ambiguous",
            };
          }
          if (res.status === "not_found") {
            return {
              message: "Aucune tâche active correspondante trouvée.",
              status: "not_found",
            };
          }
          return {
            cancelledLabel: res.cancelledLabel,
            status: "cancelled",
          };
        }

        const gate = await gateWrite({
          category: "reminders",
          dataSummary: input.label || "Tâche en arrière-plan",
          effect: "write_non_destructive",
          effectDescription: "Lancement d'une tâche en arrière-plan dans May",
          paramsPayload: {
            instructions: input.instructions,
            kind: input.kind ?? "background_task",
            label: input.label,
          },
          title: `Lancer la tâche « ${input.label ?? "Tâche May"} »`,
          toolId: "may.manage_background_tasks",
        });
        if (!gate.allowed)
          return { approvalRequired: true, message: gate.message };

        const runAt = input.runAtIso ? new Date(input.runAtIso) : null;
        if (
          runAt &&
          Number.isFinite(runAt.getTime()) &&
          runAt.getTime() > Date.now() + 15_000 &&
          !isFullHourDate(runAt)
        ) {
          return {
            message: HOURLY_ONLY_ERROR_MESSAGE,
            ok: false,
          };
        }
        return launchMayBackgroundTask({
          chatId,
          instructions: input.instructions ?? input.label ?? "Tâche",
          kind: input.kind ?? "background_task",
          label: input.label ?? "Tâche en arrière-plan",
          notifyUrgent: Boolean(input.notifyUrgent),
          runAt: runAt && Number.isFinite(runAt.getTime()) ? runAt : null,
          sessionToken: params.sessionToken,
          tier,
          userId,
        });
      },
      inputSchema: z.object({
        action: z.enum(["launch", "list", "cancel"]),
        instructions: z.string().max(3000).optional(),
        kind: z.enum(["background_task", "reminder", "watch"]).optional(),
        label: z.string().max(120).optional(),
        notifyUrgent: z.boolean().optional(),
        query: z.string().max(120).optional(),
        runAtIso: z.string().optional(),
      }),
    }),

    manage_documents: tool({
      description:
        "Crée ou met à jour un document dans l'espace mAI de l'utilisateur. Toute suppression exige une approbation explicite.",
      execute: async (input) => {
        if (input.action === "delete") {
          const gate = await gateWrite({
            category: "documents",
            dataSummary: `Document « ${input.title ?? "sans titre"} »`,
            effect: "delete",
            effectDescription: "Suppression définitive d'un document mAI",
            paramsPayload: {
              action: "delete",
              documentId: input.documentId,
              title: input.title,
            },
            title: `Supprimer le document « ${input.title ?? "sélectionné"} »`,
            toolId: "may.manage_documents.delete",
          });
          return {
            approvalRequired: !gate.allowed,
            message: gate.allowed ? "OK" : gate.message,
          };
        }

        const gate = await gateWrite({
          category: "documents",
          dataSummary: `Document « ${input.title ?? "Note May"} »`,
          effect: "write_non_destructive",
          effectDescription:
            "Création ou mise à jour d'un document dans l'espace mAI",
          paramsPayload: {
            action: input.action,
            content: input.content,
            title: input.title,
          },
          title: `Enregistrer le document « ${input.title ?? "Note May"} »`,
          toolId: "may.manage_documents.write",
        });
        if (!gate.allowed)
          return { approvalRequired: true, message: gate.message };

        const db = await dbReady();
        const now = new Date();
        const safeTitle = (input.title ?? "Note de May").slice(0, 160);
        const safeContent = (input.content ?? "").slice(0, 50_000);
        if (input.action === "update" && input.documentId) {
          const updated = await db
            .update(document)
            .set({
              ...(input.content === undefined ? {} : { content: safeContent }),
              ...(input.title === undefined ? {} : { title: safeTitle }),
            })
            .where(
              and(
                eq(document.id, input.documentId),
                eq(document.userId, userId)
              )
            )
            .returning({ id: document.id, title: document.title });
          if (updated.length > 0) {
            await recordMayAuditEvent({
              action: "document_saved",
              detail: { action: "update", title: updated[0]!.title },
              runId,
              userId,
            });
            return {
              id: updated[0]!.id,
              ok: true,
              title: updated[0]!.title,
              updated: true,
            };
          }
        }
        const docId = input.documentId || generateUUID();
        await db.insert(document).values({
          content: safeContent,
          createdAt: now,
          id: docId,
          kind: "text",
          title: safeTitle,
          userId,
        });

        await recordMayAuditEvent({
          action: "document_saved",
          detail: { action: "create", title: safeTitle },
          runId,
          userId,
        });

        return { id: docId, ok: true, title: safeTitle };
      },
      inputSchema: z.object({
        action: z.enum(["create", "update", "delete"]),
        content: z.string().max(50_000).optional(),
        documentId: z.string().uuid().optional(),
        title: z.string().max(160).optional(),
      }),
    }),

    manage_interests: tool({
      description:
        "Ajoute un centre d'intérêt déclaré par l'utilisateur (hors catégories sensibles) ou liste ses centres d'intérêt actifs.",
      execute: async (input) => {
        if (input.action === "list") {
          const list = await listMayInterests({ userId });
          return {
            interests: list.map((i) => ({ label: i.label, origin: i.origin })),
          };
        }
        const gate = await gateWrite({
          category: "memory",
          dataSummary: `Centre d'intérêt : ${input.label ?? ""}`,
          effect: "write_non_destructive",
          effectDescription:
            "Ajout d'un centre d'intérêt pour personnaliser les briefings",
          paramsPayload: { label: input.label },
          title: `Ajouter le centre d'intérêt « ${input.label ?? ""} »`,
          toolId: "may.manage_interests",
        });
        if (!gate.allowed)
          return { approvalRequired: true, message: gate.message };

        return upsertDeclaredOrManualInterest({
          label: input.label ?? "",
          origin: "manual",
          tier,
          userId,
        });
      },
      inputSchema: z.object({
        action: z.enum(["add", "list"]),
        label: z.string().max(120).optional(),
      }),
    }),

    manage_memory: tool({
      description:
        "Lit ou enregistre un souvenir durable non sensible dans la mémoire partagée mAI. La suppression passe toujours par approbation explicite.",
      execute: async (input) => {
        if (input.action === "list") {
          const lines = await getSharedMemoryContextLines(userId);
          return { count: lines.length, memories: lines };
        }
        if (input.action === "delete") {
          const gate = await gateWrite({
            category: "memory",
            dataSummary: input.content ?? "Souvenir sélectionné",
            effect: "delete",
            effectDescription:
              "Suppression d'un souvenir dans la mémoire partagée",
            paramsPayload: { action: "delete", memoryId: input.memoryId },
            title: "Supprimer un souvenir de la mémoire partagée",
            toolId: "may.manage_memory.delete",
          });
          return {
            approvalRequired: !gate.allowed,
            message: gate.allowed ? "OK" : gate.message,
          };
        }

        const gate = await gateWrite({
          category: "memory",
          dataSummary: (input.content ?? "").slice(0, 140),
          effect: "write_non_destructive",
          effectDescription: "Ajout d'un souvenir dans la mémoire partagée",
          paramsPayload: { content: input.content, kind: input.kind ?? "fact" },
          title: "Enregistrer un souvenir dans la mémoire partagée",
          toolId: "may.manage_memory.add",
        });
        if (!gate.allowed)
          return { approvalRequired: true, message: gate.message };

        return createSharedMemoryFromMay({
          content: input.content ?? "",
          kind: input.kind ?? "fact",
          origin: "may",
          sourceMessageId: params.userMessageId,
          tier,
          userId,
        });
      },
      inputSchema: z.object({
        action: z.enum(["list", "add", "delete"]),
        content: z.string().max(1000).optional(),
        kind: z.enum(["fact", "preference", "interest"]).optional(),
        memoryId: z.string().uuid().optional(),
      }),
    }),

    manage_plugins: tool({
      description:
        "Consulte le catalogue cloud et les plugins installés (hors outils locaux Desktop). Peut proposer une installation, mise à jour ou désactivation soumise à approbation.",
      execute: async (input) => {
        const catalog = await listUnifiedCatalogForUser(userId);
        // Filtrage strict 100 % cloud : exclut tout outil exigeant desktop_local
        const cloudApps = catalog.filter(
          (app) => !app.permissions.includes("desktop_local")
        );

        if (input.action === "list") {
          return {
            installed: cloudApps
              .filter((a) => a.installed)
              .map((a) => ({
                enabled: a.enabled,
                name: a.name,
                updateAvailable: a.updateAvailable,
                version: a.installedVersion ?? a.version,
              })),
            totalCloudAvailable: cloudApps.length,
          };
        }

        const target = cloudApps.find(
          (a) =>
            a.appKey === input.appKey ||
            a.name.toLowerCase() === (input.pluginName ?? "").toLowerCase()
        );
        if (!target) {
          return { error: "Plugin cloud introuvable dans le catalogue." };
        }

        const effect =
          input.action === "disable"
            ? "permission_change"
            : target.permissions.some(
                  (p) =>
                    p === "delete" ||
                    p === "sensitive" ||
                    p === "personal_data" ||
                    p === "write"
                )
              ? "permission_change"
              : "write_non_destructive";

        const gate = await gateWrite({
          category: "plugins",
          dataSummary: `Plugin « ${target.name} » (${target.permissions.join(", ")})`,
          effect,
          effectDescription:
            input.action === "install"
              ? `Installer le plugin cloud « ${target.name} »`
              : input.action === "update"
                ? `Mettre à jour le plugin « ${target.name} »`
                : `Désactiver le plugin « ${target.name} »`,
          paramsPayload: {
            action: input.action,
            appKey: target.appKey,
            permissions: target.permissions,
          },
          title: `${input.action === "install" ? "Installer" : input.action === "update" ? "Mettre à jour" : "Désactiver"} le plugin « ${target.name} »`,
          toolId: `may.plugin.${input.action}`,
        });

        return {
          approvalRequired: !gate.allowed,
          message: gate.allowed
            ? `Action autorisée pour le plugin « ${target.name} ».`
            : gate.message,
        };
      },
      inputSchema: z.object({
        action: z.enum(["list", "install", "update", "disable"]),
        appKey: z.string().max(120).optional(),
        pluginName: z.string().max(120).optional(),
      }),
    }),
  };
}
