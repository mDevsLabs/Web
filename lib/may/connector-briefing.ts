import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import { connectorIndexItem } from "@/lib/db/schema";
import type { MayConnectorBriefingHighlight } from "@/lib/may/contracts";
import { wrapUntrustedContent } from "@/lib/security/untrusted-content";

/**
 * Alimentation du briefing quotidien May depuis les connecteurs indexés (MAY-1).
 * Lecture locale bornée (zéro appel réseau lent, zéro wake supplémentaire,
 * dégradation silencieuse si aucun connecteur n'est connecté).
 */
export async function collectMayConnectorBriefingHighlights(
  userId: string
): Promise<MayConnectorBriefingHighlight[]> {
  if (!userId) return [];
  try {
    const db = await dbReady();
    const recent = await db
      .select({
        excerpt: connectorIndexItem.excerpt,
        itemType: connectorIndexItem.itemType,
        metadata: connectorIndexItem.metadata,
        provider: connectorIndexItem.provider,
        sourceUpdatedAt: connectorIndexItem.sourceUpdatedAt,
        title: connectorIndexItem.title,
        url: connectorIndexItem.url,
      })
      .from(connectorIndexItem)
      .where(
        and(
          eq(connectorIndexItem.userId, userId),
          inArray(connectorIndexItem.itemType, [
            "pull_request",
            "workflow_run",
            "email",
            "calendar_event",
            "vercel_deployment",
          ])
        )
      )
      .orderBy(desc(connectorIndexItem.sourceUpdatedAt))
      .limit(20);

    const highlights: MayConnectorBriefingHighlight[] = [];
    for (const item of recent) {
      const safeUrl = item.url?.startsWith("https://") ? item.url : null;
      if (!safeUrl) continue;
      const meta = (item.metadata ?? {}) as Record<string, unknown>;
      let category: MayConnectorBriefingHighlight["category"] | null = null;
      if (item.itemType === "pull_request" && meta.state !== "closed") {
        category = "pr_review";
      } else if (item.itemType === "workflow_run") {
        category = "workflow_failed";
      } else if (item.itemType === "email") {
        category = "important_mail";
      } else if (item.itemType === "calendar_event") {
        category = "calendar_today";
      } else if (item.itemType === "vercel_deployment") {
        category = "deployment";
      }
      if (!category) continue;
      highlights.push({
        category,
        provider: item.provider,
        subtitle: wrapUntrustedContent(item.excerpt.slice(0, 120), 160),
        title: item.title.slice(0, 140),
        url: safeUrl,
      });
      if (highlights.length >= 6) break;
    }
    return highlights;
  } catch {
    return [];
  }
}
