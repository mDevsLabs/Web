import "server-only";

import { tool } from "ai";
import { z } from "zod";
import type { CanonicalTier } from "@/lib/auth/plan";
import {
  assertMayComputerOperational,
  auditComputerAction,
  toSafeComputerErrorMessage,
} from "@/lib/may/computer/broker";
import {
  computerBrowserAction,
  computerBrowserDownload,
} from "@/lib/may/computer/browser";
import {
  deleteWorkspaceFileForUser,
  listUserWorkspaceFiles,
  readWorkspaceFileBytesForUser,
  sendWorkspaceFileToLibraryAndThread,
  writeValidatedFileToWorkspace,
} from "@/lib/may/computer/files";
import { acquireComputerSessionThroughQueue } from "@/lib/may/computer/queue";
import { runComputerTerminalCommand } from "@/lib/may/computer/terminal";
import { eraseUserComputerWorkspace } from "@/lib/may/computer/workspace";
import type { MayWriteCategory } from "@/lib/may/contracts";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";

/**
 * Outils ordinateur exposés au modèle May (`lib/may/computer/tools.ts`).
 *
 * Garanties :
 * - Validation Zod stricte des entrées.
 * - Garde plan/état/incident + file équitable avant toute action sur la VM.
 * - Jamais de détail d'infrastructure ni de clé API rendu au modèle.
 * - Approbation May obligatoire pour publication/envoi externe, suppression
 *   dans l'espace ou effacement complet de l'espace.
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

export type MayComputerAttachmentOut = {
  mediaType: string;
  name: string;
  url: string;
};

export function buildMayComputerTools(params: {
  abortSignal?: AbortSignal;
  email: string;
  gateWrite: MayGateWriteFn;
  onAttachmentSent?: (att: MayComputerAttachmentOut) => void;
  runId: string;
  tier: CanonicalTier;
  userId: string;
}) {
  const notifyComputerDone = (status: "cancelled" | "completed" | "failed") =>
    publishMayRealtimeEvent(params.userId, {
      payload: { status },
      type: "computer_step",
    }).catch(() => {});

  const notifyComputerResult = (
    out: { ok?: boolean; userControlActive?: boolean },
    fallback: "cancelled" | "completed" | "failed" = "completed"
  ) =>
    out.userControlActive ? Promise.resolve() : notifyComputerDone(fallback);

  const handleComputerError = async (err: unknown) => {
    const aborted =
      Boolean(params.abortSignal?.aborted) ||
      (err instanceof Error && err.name === "AbortError");
    await notifyComputerDone(aborted ? "cancelled" : "failed");
    return {
      message: aborted
        ? "L'opération sur l'ordinateur a été interrompue."
        : toSafeComputerErrorMessage(err),
      ok: false,
    };
  };
  const ensureReadySession = async () => {
    const guard = await assertMayComputerOperational({
      email: params.email,
      tier: params.tier,
      userId: params.userId,
    });
    if (!guard.allowed) {
      return {
        error: {
          available: false,
          message: guard.message,
          ok: false,
        },
        ok: false as const,
      };
    }

    const admission = await acquireComputerSessionThroughQueue({
      runId: params.runId,
      userId: params.userId,
    });
    if (!admission.admitted) {
      return {
        error: {
          estimatedWaitSeconds: admission.estimatedWaitSeconds,
          message: admission.message,
          ok: false,
          position: admission.position,
          queued: admission.reason === "queued",
        },
        ok: false as const,
      };
    }

    return { ok: true as const, session: admission.session };
  };

  return {
    computerbrowserclick: tool({
      description:
        "Clique sur un élément d'une page web publique (navigation publique uniquement, aucun compte ni CAPTCHA).",
      execute: async (input) => {
        try {
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const out = await computerBrowserAction({
            action: "click",
            runId: params.runId,
            selector: input.selector,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            url: input.url,
            userId: params.userId,
          });
          await notifyComputerResult(out);
          return out;
        } catch (err) {
          return handleComputerError(err);
        }
      },
      inputSchema: z.object({
        selector: z.string().min(1).max(300),
        url: z.string().url().max(2000),
      }),
    }),

    computerbrowserdownload: tool({
      description:
        "Télécharge un petit fichier depuis une URL web publique ; le fichier est analysé avant ouverture et les exécutables sont refusés.",
      execute: async (input) => {
        try {
          const gate = await params.gateWrite({
            category: "computer",
            dataSummary: `Téléchargement public depuis ${input.url}`,
            effect: "write_non_destructive",
            effectDescription:
              "Téléchargement d'un fichier public analysé vers l'espace temporaire de la VM",
            paramsPayload: {
              targetPath: input.targetPath ?? null,
              url: input.url,
            },
            title: "Télécharger un fichier public dans la VM",
            toolId: "may.computerbrowserdownload",
          });
          if (!gate.allowed) {
            return { approvalRequired: true, message: gate.message, ok: false };
          }
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const out = await computerBrowserDownload({
            runId: params.runId,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            targetPath: input.targetPath,
            url: input.url,
            userId: params.userId,
          });
          await notifyComputerResult(out);
          return out;
        } catch (err) {
          return handleComputerError(err);
        }
      },
      inputSchema: z.object({
        targetPath: z.string().max(200).optional(),
        url: z.string().url().max(2000),
      }),
    }),

    computerbrowseropen: tool({
      description:
        "Ouvre une URL web publique dans un navigateur vierge et retourne le titre, le texte utile et les liens.",
      execute: async (input) => {
        try {
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const out = await computerBrowserAction({
            action: "open",
            runId: params.runId,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            url: input.url,
            userId: params.userId,
          });
          await notifyComputerResult(out);
          return out;
        } catch (err) {
          return handleComputerError(err);
        }
      },
      inputSchema: z.object({
        url: z.string().url().max(2000),
      }),
    }),

    computerbrowsersubmit: tool({
      description:
        "Envoie un formulaire public (hors connexion/inscription/paiement). Toute publication ou envoi externe exige une approbation préalable de l'utilisateur.",
      execute: async (input) => {
        try {
          const fieldsMap = input.fields
            ? Object.fromEntries(
                input.fields.map((entry) => [entry.key, entry.value])
              )
            : undefined;
          if (input.isExternalPublishOrSend !== false) {
            const gate = await params.gateWrite({
              category: "computer",
              dataSummary: `Envoi de formulaire public sur ${input.url}`,
              effect: "external_send",
              effectDescription:
                "Publication ou envoi externe d'un formulaire public depuis le navigateur",
              paramsPayload: {
                fieldsKeys: Object.keys(fieldsMap ?? {}),
                url: input.url,
              },
              title: "Confirmer l'envoi ou la publication sur un site public",
              toolId: "may.computerbrowsersubmit",
            });
            if (!gate.allowed) {
              return {
                approvalRequired: true,
                message: gate.message,
                ok: false,
              };
            }
          }

          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const out = await computerBrowserAction({
            action: "submit",
            fields: fieldsMap,
            runId: params.runId,
            selector: input.selector,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            url: input.url,
            userId: params.userId,
          });
          await notifyComputerResult(out);
          return out;
        } catch (err) {
          return handleComputerError(err);
        }
      },
      // Tableau clé/valeur plutôt que z.record : Zod v4 émet `propertyNames`,
      // non supporté par le mode de compatibilité OpenAI Chat.
      inputSchema: z.object({
        fields: z
          .array(
            z.object({
              key: z.string().max(120),
              value: z.string().max(2000),
            })
          )
          .max(50)
          .optional(),
        isExternalPublishOrSend: z.boolean().optional(),
        selector: z.string().max(300).optional(),
        url: z.string().url().max(2000),
      }),
    }),

    computerbrowsertype: tool({
      description:
        "Saisit du texte dans un champ d'une page publique (jamais d'identifiants, mots de passe ou informations bancaires).",
      execute: async (input) => {
        try {
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const out = await computerBrowserAction({
            action: "type",
            runId: params.runId,
            selector: input.selector,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            text: input.text,
            url: input.url,
            userId: params.userId,
          });
          await notifyComputerResult(out);
          return out;
        } catch (err) {
          return handleComputerError(err);
        }
      },
      inputSchema: z.object({
        selector: z.string().min(1).max(300),
        text: z.string().max(2000),
        url: z.string().url().max(2000),
      }),
    }),

    computereraseworkspace: tool({
      description:
        "Efface complètement l'espace de travail de l'ordinateur de May. Uniquement sur demande explicite de l'utilisateur et après approbation.",
      execute: async (input) => {
        try {
          const gate = await params.gateWrite({
            category: "computer",
            dataSummary:
              "Effacement complet des fichiers temporaires de l'ordinateur de May",
            effect: "delete",
            effectDescription:
              "Suppression définitive de tous les fichiers temporaires de votre espace ordinateur",
            paramsPayload: { reason: input.reason ?? "user_request" },
            title: "Effacer l'espace de l'ordinateur de May",
            toolId: "may.computereraseworkspace",
          });
          if (!gate.allowed) {
            return { approvalRequired: true, message: gate.message, ok: false };
          }
          const res = await eraseUserComputerWorkspace({
            purgeJournal: false,
            reason: "user_erase",
            userId: params.userId,
          });
          return { erasedFiles: res.erasedFiles, ok: true };
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        reason: z.string().max(200).optional(),
      }),
    }),

    computerfiledelete: tool({
      description:
        "Supprime un fichier de l'espace de travail de l'ordinateur uniquement (jamais de fichiers mAI), selon les permissions May.",
      execute: async (input) => {
        try {
          const gate = await params.gateWrite({
            category: "computer",
            dataSummary: `Fichier de l'ordinateur : ${input.path}`,
            effect: "delete",
            effectDescription:
              "Suppression d'un fichier temporaire dans l'espace de l'ordinateur",
            paramsPayload: { path: input.path },
            title: `Supprimer « ${input.path} » de l'ordinateur`,
            toolId: "may.computerfiledelete",
          });
          if (!gate.allowed) {
            return { approvalRequired: true, message: gate.message, ok: false };
          }
          return await deleteWorkspaceFileForUser({
            path: input.path,
            userId: params.userId,
          });
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        path: z.string().min(1).max(300),
      }),
    }),

    computerfilelist: tool({
      description:
        "Liste les fichiers présents dans l'espace de travail temporaire (1 Go, conservation 7 jours) de l'ordinateur.",
      execute: async () => {
        try {
          const guard = await assertMayComputerOperational({
            email: params.email,
            tier: params.tier,
            userId: params.userId,
          });
          if (!guard.allowed) {
            return { message: guard.message, ok: false };
          }
          const files = await listUserWorkspaceFiles(params.userId);
          return { files, ok: true };
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({}),
    }),

    computerfileread: tool({
      description:
        "Lit le contenu textuel d'un fichier de l'espace de travail de l'ordinateur (borné).",
      execute: async (input) => {
        try {
          const guard = await assertMayComputerOperational({
            email: params.email,
            tier: params.tier,
            userId: params.userId,
          });
          if (!guard.allowed) {
            return { message: guard.message, ok: false };
          }
          const res = await readWorkspaceFileBytesForUser({
            path: input.path,
            userId: params.userId,
          });
          if (!res.ok) return res;
          const text = Buffer.from(res.bytes.subarray(0, 32_768)).toString(
            "utf8"
          );
          return {
            content: text,
            ok: true,
            path: res.file.path,
            truncated: res.bytes.byteLength > 32_768,
          };
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        path: z.string().min(1).max(300),
      }),
    }),

    computerfilesendtothread: tool({
      description:
        "Analyse un fichier créé dans l'ordinateur, l'enregistre dans la Bibliothèque mAI de l'utilisateur et le renvoie comme pièce jointe dans le fil May.",
      execute: async (input) => {
        try {
          const guard = await assertMayComputerOperational({
            email: params.email,
            tier: params.tier,
            userId: params.userId,
          });
          if (!guard.allowed) {
            return { message: guard.message, ok: false };
          }
          await publishMayRealtimeEvent(params.userId, {
            payload: {
              status: "running",
              summary: `Je prépare le fichier ${input.path.split("/").pop() ?? ""}…`,
            },
            type: "computer_step",
          }).catch(() => {});

          const res = await sendWorkspaceFileToLibraryAndThread({
            path: input.path,
            tier: params.tier,
            userId: params.userId,
          });
          if (res.ok && params.onAttachmentSent) {
            params.onAttachmentSent({
              mediaType: res.mimeType,
              name: res.name,
              url: res.url,
            });
          }
          await publishMayRealtimeEvent(params.userId, {
            payload: { status: "completed" },
            type: "computer_step",
          }).catch(() => {});
          return res;
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        path: z.string().min(1).max(300),
      }),
    }),

    computerfilewrite: tool({
      description:
        "Écrit un fichier non exécutable dans l'espace de travail de l'ordinateur (plafond 1 Go, expiration 7 jours).",
      execute: async (input) => {
        try {
          const gate = await params.gateWrite({
            category: "computer",
            dataSummary: `Écriture du fichier « ${input.path} » (${input.content.length} car.)`,
            effect: "write_non_destructive",
            effectDescription:
              "Création ou mise à jour d'un fichier non exécutable dans l'espace temporaire VM",
            paramsPayload: {
              mimeType: input.mimeType ?? "text/plain",
              path: input.path,
            },
            title: `Écrire « ${input.path} » dans la VM`,
            toolId: "may.computerfilewrite",
          });
          if (!gate.allowed) {
            return { approvalRequired: true, message: gate.message, ok: false };
          }
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          return await writeValidatedFileToWorkspace({
            bytes: Buffer.from(input.content, "utf8"),
            declaredMimeType: input.mimeType ?? "text/plain",
            enforceSmallLimit: true,
            origin: "created_by_may",
            path: input.path,
            sessionId: ready.session.id,
            userId: params.userId,
          });
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        content: z.string().max(500_000),
        mimeType: z.string().max(120).optional(),
        path: z.string().min(1).max(300),
      }),
    }),

    computerterminalexec: tool({
      description:
        "Exécute une commande dans le terminal isolé de l'ordinateur (Python, Node.js, outils Linux de base ; 5 minutes max ; aucune installation système ; aucun exécutable).",
      execute: async (input) => {
        try {
          const gate = await params.gateWrite({
            category: "computer",
            dataSummary: input.command.slice(0, 180),
            effect: "write_non_destructive",
            effectDescription:
              "Exécution d'une commande dans le terminal Linux isolé de la VM",
            paramsPayload: { command: input.command.slice(0, 1000) },
            title: "Exécuter une commande dans la VM",
            toolId: "may.computerterminalexec",
          });
          if (!gate.allowed) {
            return { approvalRequired: true, message: gate.message, ok: false };
          }
          const ready = await ensureReadySession();
          if (!ready.ok) return ready.error;
          const res = await runComputerTerminalCommand({
            command: input.command,
            runId: params.runId,
            sessionId: ready.session.id,
            signal: params.abortSignal,
            userId: params.userId,
          });
          await notifyComputerResult(res);
          return res;
        } catch (err) {
          await auditComputerAction({
            action: "computer_terminal_exec",
            runId: params.runId,
            status: "failed",
            userId: params.userId,
          }).catch(() => {});
          return handleComputerError(err);
        }
      },
      inputSchema: z.object({
        command: z.string().min(1).max(4000),
      }),
    }),
  };
}

/**
 * Outil navigateur en lecture publique uniquement pour les briefings et veilles
 * (jamais de terminal en arrière-plan pour cet usage).
 */
export function buildMayBriefingBrowserTools(params: {
  email: string;
  runId?: string | null;
  tier: CanonicalTier;
  userId: string;
}) {
  return {
    computerbrowseropen: tool({
      description:
        "Consulte un site web public (en lecture seule, sans terminal) pour enrichir un briefing ou une veille.",
      execute: async (input) => {
        try {
          const guard = await assertMayComputerOperational({
            email: params.email,
            tier: params.tier,
            userId: params.userId,
          });
          if (!guard.allowed) {
            return { message: guard.message, ok: false };
          }
          const admission = await acquireComputerSessionThroughQueue({
            runId: params.runId ?? null,
            userId: params.userId,
          });
          if (!admission.admitted) {
            return { message: admission.message, ok: false };
          }
          return await computerBrowserAction({
            action: "open",
            runId: params.runId ?? null,
            sessionId: admission.session.id,
            url: input.url,
            userId: params.userId,
          });
        } catch (err) {
          return { message: toSafeComputerErrorMessage(err), ok: false };
        }
      },
      inputSchema: z.object({
        url: z.string().url().max(2000),
      }),
    }),
  };
}
