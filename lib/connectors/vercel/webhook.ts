import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import { upsertConnectorIndexItems } from "@/lib/connectors/index/store";
import { dbReady } from "@/lib/db/queries/connection";
import { integrationConnection } from "@/lib/db/schema";
import { getPersistedTier } from "@/lib/db/users";
import { emitMayConnectorAlert } from "@/lib/may/connector-alerts";

/**
 * Webhook Vercel : met à jour l'index des déploiements et émet une alerte May
 * dédupliquée uniquement en cas d'échec de déploiement (`deployment.error`).
 */
export async function handleVercelWebhookEvent(params: {
  payload: Record<string, unknown>;
}): Promise<{ affectedUsers: number; handled: boolean }> {
  const type = String(params.payload.type ?? "");
  const payloadInner = (params.payload.payload ?? params.payload) as Record<
    string,
    unknown
  >;
  const dep = (payloadInner.deployment ?? {}) as Record<string, unknown>;
  const depId = String(dep.id ?? dep.uid ?? "");
  const projectName = String(dep.name ?? payloadInner.name ?? "projet Vercel");
  const depUrl =
    typeof dep.url === "string"
      ? dep.url.startsWith("https://")
        ? dep.url
        : `https://${dep.url}`
      : null;

  const teamId = String(
    (payloadInner.team as { id?: string } | undefined)?.id ??
      params.payload.teamId ??
      ""
  );
  const ownerId = String(
    (payloadInner.user as { id?: string } | undefined)?.id ??
      params.payload.userId ??
      ""
  );

  const db = await dbReady();
  const candidates = await db
    .select({
      providerAccountId: integrationConnection.providerAccountId,
      userId: integrationConnection.userId,
    })
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.provider, "vercel"),
        isNull(integrationConnection.revokedAt)
      )
    )
    .limit(50);

  const matched = candidates.filter(
    (c) =>
      (ownerId && c.providerAccountId === ownerId) ||
      (teamId && c.providerAccountId === teamId)
  );

  for (const u of matched) {
    if (depId) {
      const tierRes = await getPersistedTier({ userId: u.userId }).catch(
        () => null
      );
      const tier = tierRes?.ok ? tierRes.tier : "free";
      await upsertConnectorIndexItems({
        items: [
          {
            excerpt: `Événement webhook ${type} · ${projectName}`,
            externalId: `deployment:${depId}`,
            itemType: "vercel_deployment",
            metadata: { eventType: type, projectName },
            provider: "vercel",
            service: "vercel",
            sourceUpdatedAt: new Date(),
            title: `${projectName} (${type})`,
            url: depUrl,
          },
        ],
        tier,
        userId: u.userId,
      }).catch(() => {});
    }

    if (type === "deployment.error" || type === "deployment-error") {
      await emitMayConnectorAlert({
        alertType: "vercel_deploy_failed",
        body: `Le déploiement ${projectName} a échoué sur Vercel.`,
        externalKey: `vercel-err:${depId || projectName}`,
        link: depUrl,
        provider: "vercel",
        title: `Vercel — Échec de déploiement (${projectName})`,
        userId: u.userId,
      }).catch(() => {});
    }
  }

  return { affectedUsers: matched.length, handled: true };
}
