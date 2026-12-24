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
import { persistTemplateServerSecrets } from "@/lib/mcp/template-secrets";
import { installMcpTemplate } from "@/lib/mcp-templates/install";

const installTemplateSchema = z.object({
  credentials: z.record(z.string(), z.string().max(16_384)).optional(),
  templateId: z.string().min(1).max(64),
});

/**
 * Retourne le catalogue `lib/mcp-templates` et la liste des serveurs MCP du compte
 * pour mAI Code (App, TUI, CLI), sans jamais exposer de secret chiffré.
 */
export async function GET(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  const tierResult = await resolveEffectiveUserTier(auth.user);
  if (!tierResult.ok) {
    return tierResult.response;
  }

  try {
    const snapshot = await buildCodeMcpTemplatesSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
      status: 200,
    });
  } catch (error) {
    logError("GET /api/code/mcp-templates", error);
    return errorResponse("internal_error");
  }
}

/** Installe un modèle MCP (et enregistre ses credentials chiffrés si fournis). */
export async function POST(request: Request) {
  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    await enforceChatRateLimit(request, auth.userId);
    const bodyResult = await readBoundedJsonBody(
      request,
      BODY_LIMITS.STANDARD_CRUD
    );
    if (!bodyResult.ok) {
      return bodyResult.response;
    }
    const json = bodyResult.data;
    const parsed = installTemplateSchema.parse(json);

    const tierResult = await resolveEffectiveUserTier(auth.user);
    if (!tierResult.ok) {
      return tierResult.response;
    }

    const result = await installMcpTemplate({
      templateId: parsed.templateId,
      tier: tierResult.tier,
      userId: auth.userId,
    });
    if (!result.ok) {
      return errorResponse(result.code, { message: result.message });
    }

    let requiresConfiguration = result.requiresConfiguration;
    if (
      parsed.credentials &&
      Object.keys(parsed.credentials).length > 0 &&
      result.template.authType !== "oauth2"
    ) {
      const saved = await persistTemplateServerSecrets({
        secrets: parsed.credentials,
        serverId: result.server.id,
        userId: auth.userId,
      });
      if (!saved.ok) {
        return errorResponse(saved.code, { message: saved.message });
      }
      if (saved.autoEnabled) {
        requiresConfiguration = false;
      }
    }

    const snapshot = await buildCodeMcpTemplatesSnapshot({
      tier: tierResult.tier,
      userId: auth.userId,
    });

    return Response.json(
      {
        alreadyInstalled: result.alreadyInstalled,
        installedServerId: result.server.id,
        message: result.message,
        requiresConfiguration,
        template:
          snapshot.templates.find((item) => item.id === result.template.id) ??
          null,
        ...snapshot,
      },
      {
        headers: { "Cache-Control": "no-store" },
        status: result.alreadyInstalled ? 200 : 201,
      }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return errorResponse("invalid_request", {
        message: zodIssuesMessage(error),
      });
    }
    logError("POST /api/code/mcp-templates", error);
    return errorResponse("internal_error");
  }
}
