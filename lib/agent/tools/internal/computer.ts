import "server-only";

import { z } from "zod";
import { requireAgentToolMetadata } from "@/lib/agent/tools/catalog";
import { defineTool } from "@/lib/agent/tools/define-tool";
import {
  type ToolExecutionContext,
  toolFailure,
  toolSuccess,
} from "@/lib/agent/types";
import {
  assertComputerOperational,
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
import { normalizeTierKey } from "@/lib/plans/tier-limits";

/**
 * Outils Machine virtuelle partagée exposés aux modes Agent et Plan.
 *
 * Garanties :
 * - Même espace de travail (1 Go, 7 jours, même journal) que May.
 * - Strictement réservés aux forfaits Plus/Pro/Max (`assertComputerOperational`
 *   refuse `free` même en cas d'appel direct).
 * - En mode Plan, seuls `computerfilelist`, `computerfileread` et
 *   `computerbrowseropen` (`readOnly: true`) sont retenus par le serveur.
 * - `context.signal` est propagé jusqu'au navigateur et au terminal Docker.
 */

async function ensureComputerSession(context: ToolExecutionContext) {
  const tier = normalizeTierKey(context.tier);
  const guard = await assertComputerOperational({
    email: context.userEmail,
    tier,
    userId: context.userId,
  });
  if (!guard.allowed) {
    return {
      error: toolFailure(guard.code, guard.message, {
        category: guard.code === "plan_required" ? "permission" : "transient",
        retryable: guard.code === "vm_unavailable",
      }),
      ok: false as const,
    };
  }
  const admission = await acquireComputerSessionThroughQueue({
    chatId: context.chatId,
    ownerScope: "agent",
    runId: context.runId,
    userId: context.userId,
  });
  if (!admission.admitted) {
    return {
      error: toolFailure("vm_queued", admission.message, {
        category: "transient",
        retryable: true,
      }),
      ok: false as const,
    };
  }
  return { ok: true as const, session: admission.session, tier };
}

function safeVmFailure(err: unknown) {
  return toolFailure(
    "vm_error",
    toSafeComputerErrorMessage(
      err,
      "La machine virtuelle n'a pas pu terminer cette action."
    ),
    { category: "transient", retryable: true }
  );
}

export const computerBrowserOpenTool = defineTool({
  ...requireAgentToolMetadata("computerbrowseropen"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await computerBrowserAction({
        action: "open",
        ownerScope: "agent",
        runId: context.runId,
        sessionId: ready.session.id,
        signal: context.signal,
        url: input.url,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive ? "user_control_active" : "vm_browser_error",
            String(out.message ?? "Navigation impossible."),
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ url: z.string().url().max(2000) }),
});

export const computerBrowserClickTool = defineTool({
  ...requireAgentToolMetadata("computerbrowserclick"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await computerBrowserAction({
        action: "click",
        ownerScope: "agent",
        runId: context.runId,
        selector: input.selector,
        sessionId: ready.session.id,
        signal: context.signal,
        url: input.url,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive ? "user_control_active" : "vm_browser_error",
            String(out.message ?? "Action impossible."),
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({
    selector: z.string().min(1).max(300),
    url: z.string().url().max(2000),
  }),
});

export const computerBrowserTypeTool = defineTool({
  ...requireAgentToolMetadata("computerbrowsertype"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await computerBrowserAction({
        action: "type",
        ownerScope: "agent",
        runId: context.runId,
        selector: input.selector,
        sessionId: ready.session.id,
        signal: context.signal,
        text: input.text,
        url: input.url,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive ? "user_control_active" : "vm_browser_error",
            String(out.message ?? "Saisie impossible."),
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({
    selector: z.string().min(1).max(300),
    text: z.string().max(2000),
    url: z.string().url().max(2000),
  }),
});

export const computerBrowserSubmitTool = defineTool({
  ...requireAgentToolMetadata("computerbrowsersubmit"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const fieldsMap = input.fields
        ? Object.fromEntries(input.fields.map((e) => [e.key, e.value]))
        : undefined;
      const out = await computerBrowserAction({
        action: "submit",
        fields: fieldsMap,
        ownerScope: "agent",
        runId: context.runId,
        selector: input.selector,
        sessionId: ready.session.id,
        signal: context.signal,
        url: input.url,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive ? "user_control_active" : "vm_browser_error",
            String(out.message ?? "Envoi impossible."),
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({
    fields: z
      .array(
        z.object({ key: z.string().max(120), value: z.string().max(2000) })
      )
      .max(50)
      .optional(),
    selector: z.string().max(300).optional(),
    url: z.string().url().max(2000),
  }),
});

export const computerBrowserDownloadTool = defineTool({
  ...requireAgentToolMetadata("computerbrowserdownload"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await computerBrowserDownload({
        ownerScope: "agent",
        runId: context.runId,
        sessionId: ready.session.id,
        signal: context.signal,
        targetPath: input.targetPath,
        url: input.url,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive ? "user_control_active" : "vm_download_error",
            out.message,
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({
    targetPath: z.string().max(200).optional(),
    url: z.string().url().max(2000),
  }),
});

export const computerTerminalExecTool = defineTool({
  ...requireAgentToolMetadata("computerterminalexec"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await runComputerTerminalCommand({
        command: input.command,
        ownerScope: "agent",
        runId: context.runId,
        sessionId: ready.session.id,
        signal: context.signal,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            out.userControlActive
              ? "user_control_active"
              : out.timedOut
                ? "vm_timeout"
                : "vm_terminal_error",
            out.message ??
              (out.stderr.trim() || "La commande s'est terminée en erreur."),
            out.userControlActive ? { retryable: false } : undefined
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ command: z.string().min(1).max(4000) }),
});

export const computerFileListTool = defineTool({
  ...requireAgentToolMetadata("computerfilelist"),
  execute: async (_input, context) => {
    try {
      const tier = normalizeTierKey(context.tier);
      const guard = await assertComputerOperational({
        email: context.userEmail,
        tier,
        userId: context.userId,
      });
      if (!guard.allowed) {
        return toolFailure(guard.code, guard.message);
      }
      const files = await listUserWorkspaceFiles(context.userId);
      return toolSuccess({ files });
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({}),
});

export const computerFileReadTool = defineTool({
  ...requireAgentToolMetadata("computerfileread"),
  execute: async (input, context) => {
    try {
      const tier = normalizeTierKey(context.tier);
      const guard = await assertComputerOperational({
        email: context.userEmail,
        tier,
        userId: context.userId,
      });
      if (!guard.allowed) {
        return toolFailure(guard.code, guard.message);
      }
      const res = await readWorkspaceFileBytesForUser({
        path: input.path,
        userId: context.userId,
      });
      if (!res.ok) {
        return toolFailure("vm_file_not_found", res.message);
      }
      const content = Buffer.from(res.bytes.subarray(0, 32_768)).toString(
        "utf8"
      );
      return toolSuccess({
        content,
        path: res.file.path,
        truncated: res.bytes.byteLength > 32_768,
      });
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ path: z.string().min(1).max(300) }),
});

export const computerFileWriteTool = defineTool({
  ...requireAgentToolMetadata("computerfilewrite"),
  execute: async (input, context) => {
    try {
      const ready = await ensureComputerSession(context);
      if (!ready.ok) return ready.error;
      const out = await writeValidatedFileToWorkspace({
        bytes: Buffer.from(input.content, "utf8"),
        declaredMimeType: input.mimeType ?? "text/plain",
        enforceSmallLimit: true,
        origin: "created_by_may",
        path: input.path,
        sessionId: ready.session.id,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure("vm_write_error", out.message);
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({
    content: z.string().max(500_000),
    mimeType: z.string().max(120).optional(),
    path: z.string().min(1).max(300),
  }),
});

export const computerFileDeleteTool = defineTool({
  ...requireAgentToolMetadata("computerfiledelete"),
  execute: async (input, context) => {
    try {
      const tier = normalizeTierKey(context.tier);
      const guard = await assertComputerOperational({
        email: context.userEmail,
        tier,
        userId: context.userId,
      });
      if (!guard.allowed) {
        return toolFailure(guard.code, guard.message);
      }
      const out = await deleteWorkspaceFileForUser({
        path: input.path,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure(
            "vm_delete_error",
            out.message ?? "Suppression impossible."
          );
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ path: z.string().min(1).max(300) }),
});

export const computerFileSendToThreadTool = defineTool({
  ...requireAgentToolMetadata("computerfilesendtothread"),
  execute: async (input, context) => {
    try {
      const tier = normalizeTierKey(context.tier);
      const guard = await assertComputerOperational({
        email: context.userEmail,
        tier,
        userId: context.userId,
      });
      if (!guard.allowed) {
        return toolFailure(guard.code, guard.message);
      }
      const out = await sendWorkspaceFileToLibraryAndThread({
        path: input.path,
        tier,
        userId: context.userId,
      });
      return out.ok
        ? toolSuccess(out)
        : toolFailure("vm_send_error", out.message);
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ path: z.string().min(1).max(300) }),
});

export const computerEraseWorkspaceTool = defineTool({
  ...requireAgentToolMetadata("computereraseworkspace"),
  execute: async (_input, context) => {
    try {
      const tier = normalizeTierKey(context.tier);
      const guard = await assertComputerOperational({
        email: context.userEmail,
        tier,
        userId: context.userId,
      });
      if (!guard.allowed) {
        return toolFailure(guard.code, guard.message);
      }
      const res = await eraseUserComputerWorkspace({
        purgeJournal: false,
        reason: "user_erase",
        userId: context.userId,
      });
      return toolSuccess({ erasedFiles: res.erasedFiles });
    } catch (err) {
      return safeVmFailure(err);
    }
  },
  schema: z.object({ reason: z.string().max(200).optional() }),
});

export const AGENT_COMPUTER_TOOLS = [
  computerBrowserOpenTool,
  computerBrowserClickTool,
  computerBrowserTypeTool,
  computerBrowserSubmitTool,
  computerBrowserDownloadTool,
  computerTerminalExecTool,
  computerFileListTool,
  computerFileReadTool,
  computerFileWriteTool,
  computerFileDeleteTool,
  computerFileSendToThreadTool,
  computerEraseWorkspaceTool,
] as const;
