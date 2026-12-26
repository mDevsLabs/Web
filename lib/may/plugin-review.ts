import "server-only";

import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { dbReady } from "@/lib/db/queries/connection";
import {
  mayPluginFinding,
  mayPluginReview,
  toolExecution,
} from "@/lib/db/schema";
import { recordMayAuditEvent } from "@/lib/may/audit";
import {
  type MayCardPart,
  type MayPluginFindingCardItem,
  mayIdempotencyKey,
} from "@/lib/may/contracts";
import { listMayInterests } from "@/lib/may/interests";
import { dispatchMayNotification } from "@/lib/may/notifications";
import { publishMayRealtimeEvent } from "@/lib/may/realtime";
import { getMayChat, insertIdempotentMayMessage } from "@/lib/may/thread";
import {
  type AppPermission,
  diffPermissions,
} from "@/lib/tools-platform/permissions";
import { listUnifiedCatalogForUser } from "@/lib/tools-platform/registry";

/**
 * Revue intelligente et silencieuse des plugins par May.
 *
 * Règles produit impératives :
 * - Instantané complet (catalogue cloud, installations, versions, état activé,
 *   permissions, erreurs récentes, usage récent — jamais d'outils locaux Desktop).
 * - Diff exact contre la revue précédente (`snapshotHash` + `diffPermissions`).
 * - Silence absolu (`status = "silent"`) si rien de nouveau ou d'utile.
 * - Nouveautés ordinaires (`update`, `new_matching_interest`, `broken`, `unused`)
 *   intégrées au briefing suivant (`reportStatus = "in_briefing"`).
 * - Faille de sécurité ou élargissement de permissions (`security`,
 *   `permission_expanded`) : signalées IMMÉDIATEMENT par message May et push
 *   urgent, et JAMAIS appliquées silencieusement (approbation explicite).
 */

type PluginSnapshotEntry = {
  appKey: string;
  category: string;
  description: string;
  enabled: boolean;
  installed: boolean;
  installedVersion: string | null;
  name: string;
  pendingUpdateVersion: string | null;
  permissions: AppPermission[];
  recentErrors: number;
  recentUses: number;
  reviewStatus: string | null;
  updateAvailable: boolean;
  version: string;
};

type PluginSnapshot = {
  apps: PluginSnapshotEntry[];
};

export type PluginFindingInput = {
  appKey: string;
  detail: string;
  findingType:
    | "update"
    | "new_matching_interest"
    | "security"
    | "permission_expanded"
    | "broken"
    | "unused";
  pluginName: string;
  proposedAction: {
    kind: "install" | "update" | "disable" | "review_permissions";
    label: string;
    requiresApproval: boolean;
  } | null;
  severity: "info" | "warning" | "urgent";
};

export function diffPluginSnapshots(params: {
  activeInterests: string[];
  current: PluginSnapshot;
  previous: PluginSnapshot | null;
}): PluginFindingInput[] {
  const findings: PluginFindingInput[] = [];
  const prevByKey = new Map<string, PluginSnapshotEntry>();
  for (const app of params.previous?.apps ?? []) {
    prevByKey.set(app.appKey, app);
  }

  const normalizedInterests = params.activeInterests
    .map((i) => i.toLowerCase().trim())
    .filter((i) => i.length >= 3);

  for (const app of params.current.apps) {
    const prev = prevByKey.get(app.appKey);

    // 1. Sécurité : plugin installé rejeté / révoqué
    if (
      app.installed &&
      app.reviewStatus === "rejected" &&
      prev?.reviewStatus !== "rejected"
    ) {
      findings.push({
        appKey: app.appKey,
        detail: `Le plugin « ${app.name} » a été signalé ou retiré suite à un contrôle de sécurité. Il est recommandé de le désactiver immédiatement.`,
        findingType: "security",
        pluginName: app.name,
        proposedAction: {
          kind: "disable",
          label: "Désactiver ce plugin",
          requiresApproval: true,
        },
        severity: "urgent",
      });
    }

    // 2. Permissions élargies (JAMAIS appliquées silencieusement)
    if (app.installed && prev) {
      const diff = diffPermissions({
        next: app.permissions,
        previous: prev.permissions,
      });
      if (diff.expanded) {
        findings.push({
          appKey: app.appKey,
          detail: `Le plugin « ${app.name} » demande de nouvelles permissions (${diff.added.join(", ")}). Aucune mise à jour élargissant les permissions n'est appliquée sans votre accord explicite.`,
          findingType: "permission_expanded",
          pluginName: app.name,
          proposedAction: {
            kind: "review_permissions",
            label: "Revoir les permissions",
            requiresApproval: true,
          },
          severity: "urgent",
        });
      }
    }

    // 3. Mise à jour disponible
    if (
      app.installed &&
      app.updateAvailable &&
      (!prev?.updateAvailable ||
        prev.pendingUpdateVersion !== app.pendingUpdateVersion)
    ) {
      const hasRiskyPerm = app.permissions.some(
        (p) =>
          p === "write" ||
          p === "delete" ||
          p === "sensitive" ||
          p === "personal_data"
      );
      findings.push({
        appKey: app.appKey,
        detail: `Une mise à jour (${app.pendingUpdateVersion ?? app.version}) est disponible pour « ${app.name} ».`,
        findingType: "update",
        pluginName: app.name,
        proposedAction: {
          kind: "update",
          label: "Mettre à jour",
          requiresApproval: hasRiskyPerm,
        },
        severity: "info",
      });
    }

    // 4. Plugin cassé (erreurs répétées sur 7 jours)
    if (
      app.installed &&
      app.enabled &&
      app.recentErrors >= 3 &&
      (prev?.recentErrors ?? 0) < 3
    ) {
      findings.push({
        appKey: app.appKey,
        detail: `Le plugin « ${app.name} » a rencontré ${app.recentErrors} erreurs récentes. Vous pouvez le vérifier ou le désactiver temporairement.`,
        findingType: "broken",
        pluginName: app.name,
        proposedAction: {
          kind: "disable",
          label: "Désactiver temporairement",
          requiresApproval: true,
        },
        severity: "warning",
      });
    }

    // 5. Plugin installé mais inutilisé sur 30 jours (une seule suggestion)
    if (
      app.installed &&
      app.enabled &&
      prev?.installed &&
      app.recentUses === 0 &&
      prev.recentUses > 0
    ) {
      findings.push({
        appKey: app.appKey,
        detail: `Vous n'avez pas utilisé « ${app.name} » ces dernières semaines. Souhaitez-vous le désactiver pour alléger vos outils ?`,
        findingType: "unused",
        pluginName: app.name,
        proposedAction: {
          kind: "disable",
          label: "Désactiver",
          requiresApproval: true,
        },
        severity: "info",
      });
    }

    // 6. Nouveau plugin catalogue lié aux centres d'intérêt
    if (!app.installed && !prev && normalizedInterests.length > 0) {
      const haystack =
        `${app.name} ${app.description} ${app.category}`.toLowerCase();
      const matched = normalizedInterests.find((kw) => haystack.includes(kw));
      if (matched) {
        findings.push({
          appKey: app.appKey,
          detail: `Nouveau plugin cloud « ${app.name} » en lien avec votre intérêt « ${matched} » : ${app.description.slice(0, 140)}`,
          findingType: "new_matching_interest",
          pluginName: app.name,
          proposedAction: {
            kind: "install",
            label: "Installer",
            requiresApproval: true,
          },
          severity: "info",
        });
      }
    }
  }

  return findings;
}

export async function runMayPluginReview(params: {
  includeInBriefing?: boolean;
  userId: string;
}): Promise<{
  briefingHighlights: MayPluginFindingCardItem[];
  reviewId: string | null;
  status: "silent" | "reported";
  urgentCount: number;
}> {
  const db = await dbReady();
  const [catalog, interests, previousReviews] = await Promise.all([
    listUnifiedCatalogForUser(params.userId),
    listMayInterests({ userId: params.userId }),
    db
      .select()
      .from(mayPluginReview)
      .where(eq(mayPluginReview.userId, params.userId))
      .orderBy(desc(mayPluginReview.createdAt))
      .limit(1),
  ]);

  // Filtrage strict cloud : aucun outil desktop_local dans May
  const cloudApps = catalog.filter(
    (app) => !app.permissions.includes("desktop_local")
  );

  // Statistiques d'erreurs (7j) et d'usage (30j)
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const recentExecs = await db
    .select({
      createdAt: toolExecution.createdAt,
      status: toolExecution.status,
      toolId: toolExecution.toolId,
    })
    .from(toolExecution)
    .where(
      and(
        eq(toolExecution.userId, params.userId),
        gte(toolExecution.createdAt, sevenDaysAgo)
      )
    )
    .limit(500)
    .catch(() => []);

  const currentSnapshot: PluginSnapshot = {
    apps: cloudApps
      .map((app) => {
        const prefix = app.appKey.toLowerCase();
        const matchingExecs = recentExecs.filter((e) =>
          e.toolId.toLowerCase().includes(prefix)
        );
        return {
          appKey: app.appKey,
          category: app.category,
          description: app.description,
          enabled: app.enabled,
          installed: app.installed,
          installedVersion: app.installedVersion,
          name: app.name,
          pendingUpdateVersion: app.pendingUpdateVersion,
          permissions: app.permissions,
          recentErrors: matchingExecs.filter((e) => e.status === "failed")
            .length,
          recentUses: matchingExecs.length,
          reviewStatus: app.reviewStatus,
          updateAvailable: app.updateAvailable,
          version: app.version,
        };
      })
      .sort((a, b) => a.appKey.localeCompare(b.appKey)),
  };

  const snapshotHash = createHash("sha256")
    .update(JSON.stringify(currentSnapshot))
    .digest("hex");

  const previous = previousReviews[0] ?? null;
  if (previous && previous.snapshotHash === snapshotHash) {
    return {
      briefingHighlights: [],
      reviewId: previous.id,
      status: "silent",
      urgentCount: 0,
    };
  }

  const findingsInput = diffPluginSnapshots({
    activeInterests: interests.map((i) => i.label),
    current: currentSnapshot,
    previous: previous
      ? (previous.snapshot as unknown as PluginSnapshot)
      : null,
  });

  const status: "silent" | "reported" =
    findingsInput.length > 0 ? "reported" : "silent";

  const [reviewRow] = await db
    .insert(mayPluginReview)
    .values({
      idempotencyKey: mayIdempotencyKey.pluginReview(
        params.userId,
        snapshotHash
      ),
      snapshot: currentSnapshot as unknown as Record<string, unknown>,
      snapshotHash,
      status,
      userId: params.userId,
    })
    .onConflictDoNothing()
    .returning();

  if (!reviewRow || findingsInput.length === 0) {
    return {
      briefingHighlights: [],
      reviewId: reviewRow?.id ?? previous?.id ?? null,
      status: "silent",
      urgentCount: 0,
    };
  }

  const urgentInputs = findingsInput.filter(
    (f) =>
      f.findingType === "security" || f.findingType === "permission_expanded"
  );
  const briefingInputs = findingsInput.filter(
    (f) =>
      f.findingType !== "security" && f.findingType !== "permission_expanded"
  );

  const insertedFindings = await db
    .insert(mayPluginFinding)
    .values(
      findingsInput.map((f) => ({
        appKey: f.appKey,
        detail: f.detail,
        findingType: f.findingType,
        pluginName: f.pluginName,
        proposedAction: f.proposedAction,
        reportStatus:
          f.findingType === "security" ||
          f.findingType === "permission_expanded"
            ? ("immediate_sent" as const)
            : params.includeInBriefing
              ? ("in_briefing" as const)
              : ("pending" as const),
        reviewId: reviewRow.id,
        severity: f.severity,
        userId: params.userId,
      }))
    )
    .returning();

  const toCardItem = (
    f: (typeof insertedFindings)[number]
  ): MayPluginFindingCardItem => ({
    appKey: f.appKey,
    detail: f.detail,
    findingType: f.findingType as MayPluginFindingCardItem["findingType"],
    id: f.id,
    pluginName: f.pluginName,
    proposedAction: f.proposedAction ?? null,
    severity: f.severity as MayPluginFindingCardItem["severity"],
  });

  // Signalement immédiat pour sécurité ou permissions élargies (+ push urgent)
  if (urgentInputs.length > 0) {
    const chatRow = await getMayChat(params.userId);
    const urgentCards = insertedFindings
      .filter(
        (f) =>
          f.findingType === "security" ||
          f.findingType === "permission_expanded"
      )
      .map(toCardItem);

    if (chatRow) {
      const card: MayCardPart = {
        cardKind: "plugin_review",
        findings: urgentCards,
        reviewId: reviewRow.id,
        summary:
          "J'ai détecté un changement de sécurité ou d'élargissement de permissions sur vos plugins. Rien n'a été appliqué automatiquement.",
        type: "data-may-card",
      };
      const insertedMsg = await insertIdempotentMayMessage({
        chatId: chatRow.id,
        idempotencyKey: mayIdempotencyKey.pluginReview(
          params.userId,
          `${snapshotHash}:urgent`
        ),
        parts: [card],
        role: "assistant",
        userId: params.userId,
      });

      await db
        .update(mayPluginReview)
        .set({ messageId: insertedMsg.messageId })
        .where(eq(mayPluginReview.id, reviewRow.id));

      await publishMayRealtimeEvent(params.userId, {
        payload: { messageId: insertedMsg.messageId },
        type: "message_created",
      });

      await dispatchMayNotification({
        body:
          urgentCards[0]?.detail ??
          "Alerte sécurité ou permissions sur un plugin.",
        dedupeKey: `may:plugin-urgent:${reviewRow.id}`,
        messageId: insertedMsg.messageId,
        reason: urgentInputs.some((f) => f.findingType === "security")
          ? "plugin_security"
          : "plugin_permission_expanded",
        title: "May — Alerte sécurité plugins",
        userId: params.userId,
      });
    }
  }

  await recordMayAuditEvent({
    action: "plugin_review_completed",
    detail: {
      briefingCount: briefingInputs.length,
      reviewId: reviewRow.id,
      urgentCount: urgentInputs.length,
    },
    userId: params.userId,
  });

  const briefingHighlights = insertedFindings
    .filter(
      (f) =>
        f.findingType !== "security" && f.findingType !== "permission_expanded"
    )
    .map(toCardItem);

  return {
    briefingHighlights,
    reviewId: reviewRow.id,
    status,
    urgentCount: urgentInputs.length,
  };
}

export async function listMayPluginReviewsHistory(params: {
  limit?: number;
  userId: string;
}) {
  const db = await dbReady();
  const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const reviews = await db
    .select()
    .from(mayPluginReview)
    .where(eq(mayPluginReview.userId, params.userId))
    .orderBy(desc(mayPluginReview.createdAt))
    .limit(limit);

  if (reviews.length === 0) return [];
  const reviewIds = reviews.map((r) => r.id);
  const findings = await db
    .select()
    .from(mayPluginFinding)
    .where(inArray(mayPluginFinding.reviewId, reviewIds))
    .orderBy(desc(mayPluginFinding.createdAt));

  return reviews.map((rev) => ({
    createdAt: rev.createdAt.toISOString(),
    findings: findings
      .filter((f) => f.reviewId === rev.id)
      .map((f) => ({
        appKey: f.appKey,
        detail: f.detail,
        findingType: f.findingType,
        id: f.id,
        pluginName: f.pluginName,
        proposedAction: f.proposedAction,
        reportStatus: f.reportStatus,
        severity: f.severity,
      })),
    id: rev.id,
    messageId: rev.messageId ?? null,
    status: rev.status,
  }));
}
