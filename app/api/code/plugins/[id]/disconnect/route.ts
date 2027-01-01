import { NextResponse } from "next/server";
import { errorResponse, logError } from "@/lib/api/error-response";
import { requireCodeBearerUser } from "@/lib/code/auth-bearer";
import { recordCliRemoteAudit } from "@/lib/code/device-registry";
import { purgeUserConnectorIndex } from "@/lib/connectors/index/store";
import { getCliBridgeFlags } from "@/lib/features/cli-bridge-flags";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import {
  listActiveConnections,
  markConnectionRevoked,
} from "@/lib/integrations/repository";
import { getPluginManifest } from "@/lib/plugins/core/catalog";

/**
 * POST /api/code/plugins/[id]/disconnect
 * Déconnecte une Application / un Plugin OAuth depuis le CLI (CLI-D40 / PLG-2) :
 * révocation immédiate des connexions + purge complète de l'index du connecteur
 * + journalisation d'audit unifiée, identique à la déconnexion mAI Web.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!getCliBridgeFlags()["cli.plugins"]) {
    return errorResponse("access_denied", {
      message:
        "Les plugins CLI sont actuellement désactivés sur cette instance.",
      status: 403,
    });
  }

  const auth = await requireCodeBearerUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await context.params;
    const manifest = getPluginManifest(id);
    if (!manifest) {
      return errorResponse("not_found", {
        message: `Plugin « ${id} » introuvable dans le catalogue mAI.`,
        status: 404,
      });
    }

    const descriptor = getIntegrationByPluginId(manifest.id);
    if (!descriptor) {
      return errorResponse("invalid_request", {
        message: `Le plugin « ${manifest.name} » ne possède pas de connexion OAuth à révoquer.`,
        status: 400,
      });
    }

    const allActiveConnections = await listActiveConnections({
      userId: auth.userId,
    });
    const activeConnections = allActiveConnections.filter(
      (c) => c.provider === descriptor.id
    );

    let revokedCount = 0;
    for (const conn of activeConnections) {
      const ok = await markConnectionRevoked({
        connectionId: conn.id,
        userId: auth.userId,
      });
      if (ok) {
        revokedCount += 1;
      }
    }

    const { deletedItems } = await purgeUserConnectorIndex({
      provider: descriptor.id,
      userId: auth.userId,
    });

    await recordCliRemoteAudit({
      action: "plugin.oauth_disconnect",
      metadata: {
        deletedIndexItems: deletedItems,
        pluginId: manifest.id,
        providerId: descriptor.id,
        revokedCount,
      },
      result: "allowed",
      surface: "cli",
      userId: auth.userId,
    });

    return NextResponse.json(
      {
        deletedIndexItems: deletedItems,
        ok: true,
        pluginId: manifest.id,
        providerId: descriptor.id,
        revokedCount,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    logError("POST /api/code/plugins/[id]/disconnect", error);
    return errorResponse("internal_error", {
      message: "Impossible de déconnecter ce plugin OAuth.",
    });
  }
}
