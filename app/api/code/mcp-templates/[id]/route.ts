import { z } from "zod";
import { BODY_LIMITS, readBoundedJsonBody } from "@/lib/api/bounded-body";
import {
  errorResponse,
  logError,
  zodIssuesMessage,
} from "@/lib/api/error-response";
import {
  enforceChatRateLimit,
  resolveEffectiveUserTier,
} from "@/lib/chat/auth";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { buildCodeMcpTemplatesSnapshot } from "@/lib/code/mcp-templates";
import {
  deleteMcpServer,
  getMcpServerById,
  getUserMcpPrefs,
  updateMcpServer,
} from "@/lib/db/queries";
import {
  assertMcpRuntimeEnabled,
  toMcpRuntimePreferences,
} from "@/lib/mcp/policy";
import {
  isSecretConfigured,
  loadMcpSecretDescriptors,
} from "@/lib/mcp/secrets-config";
import { persistTemplateServerSecrets } from "@/lib/mcp/template-secrets";
import { getMcpTemplate } from "@/lib/mcp-templates/catalog";

const patchServerSchema = z.object({
  credentials: z.record(z.string(), z.string().max(16_384)).optional(),
  isEnabled: z.boolean().optional(),
});

/** Configure les secrets ou l'état d'activation d'un serveur MCP depuis mAI Code. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    await enforceChatRateLimit(request, auth.userId);
    const current = await getMcpServerById({ id, userId: auth.userId });
    if (!current) {
      return errorResponse("not_found", {
        message: "Serveur MCP introuvable.",
      });
    }

    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = patchServerSchema.parse(json);

    if (parsed.credentials && Object.keys(parsed.credentials).length > 0) {
      const saved = await persistTemplateServerSecrets({
        secrets: parsed.credentials,
        serverId: id,
        userId: auth.userId,
      });
      if (!saved.ok) {
        return errorResponse(saved.code, { message: saved.message });
      }
    }

    if (typeof parsed.isEnabled === "boolean") {
      if (parsed.isEnabled) {
        const descriptors = await loadMcpSecretDescriptors({
          serverId: id,
          userId: auth.userId,
        });
        if (
          current.authType === "oauth2" &&
          !isSecretConfigured(descriptors, "token")
        ) {
          return errorResponse("conflict", {
            message:
              "Connectez ce serveur via OAuth sur mAI Web avant de l'activer.",
          });
        }
        if (current.templateId) {
          const tpl = getMcpTemplate(current.templateId);
          if (
            tpl &&
            !tpl.credentials
              .filter((cred) => cred.required)
              .every((cred) => isSecretConfigured(descriptors, cred.key))
          ) {
            return errorResponse("conflict", {
              message:
                "Renseignez tous les identifiants requis avant d'activer ce serveur MCP.",
            });
          }
        }
        const prefs = toMcpRuntimePreferences(
          await getUserMcpPrefs(auth.userId)
        );
        try {
          assertMcpRuntimeEnabled(
            {
              args: Array.isArray(current.args) ? current.args : [],
              command: current.command,
              env: (current.env ?? {}) as Record<string, string>,
              isEnabled: true,
              transport: current.transport as any,
            },
            prefs
          );
        } catch (policyError) {
          return errorResponse("access_denied", {
            message:
              policyError instanceof Error
                ? policyError.message
                : "Configuration MCP refusée par la politique de sécurité.",
          });
        }
      }

      await updateMcpServer({
        data: { isEnabled: parsed.isEnabled },
        id,
        userId: auth.userId,
      });
    }

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const snapshot = await buildCodeMcpTemplatesSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(
      {
        server: snapshot.servers.find((s) => s.id === id) ?? null,
        ...snapshot,
      },
      { headers: { "Cache-Control": "no-store" }, status: 200 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError(`PATCH /api/code/mcp-templates/${id}`, error);
    return errorResponse("internal_error");
  }
}

/** Supprime un serveur MCP installé sur le compte mAI. */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;

  try {
    await enforceChatRateLimit(request, auth.userId);
    const deleted = await deleteMcpServer({ id, userId: auth.userId });
    if (!deleted) {
      return errorResponse("not_found", {
        message: "Serveur MCP introuvable.",
      });
    }
    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const snapshot = await buildCodeMcpTemplatesSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError(`DELETE /api/code/mcp-templates/${id}`, error);
    return errorResponse("internal_error");
  }
}
