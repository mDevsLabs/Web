import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/queries/connection";
import {
  maiApp,
  maiAppAuthorSecret,
  maiAppInstallation,
  maiAppInstallationSecret,
  maiAppVersion,
} from "@/lib/db/schema";
import {
  appAuthorSecretContext,
  appInstallationSecretContext,
  decrypt,
  encrypt,
  isEncryptionConfigured,
} from "@/lib/mcp/encryption";
import { type AppManifest, appManifestSchema } from "./manifest";
import {
  type AppPermission,
  canonicalPermissionList,
  diffPermissions,
} from "./permissions";

/**
 * Persistance & cycle de vie des Community Apps mAI Tools (Q20-Q24).
 *
 * Invariants de sécurité :
 *  - Les secrets d'auteur A (`AppAuthorSecret`, ex. OAuth `clientSecret`) sont
 *    chiffrés sous `app_author:<appId>:owner:<ownerUserId>` et JAMAIS lisibles
 *    par un installateur B.
 *  - Les secrets d'installation B (`AppInstallationSecret`) sont chiffrés sous
 *    `app_install:<installationId>:user:<userId>` et JAMAIS lisibles par A.
 *  - Une mise à jour de version ne s'applique automatiquement que si les
 *    permissions ne s'élargissent pas (`diffPermissions.expanded === false`).
 */

export function computePermissionsDigest(
  permissions: readonly AppPermission[]
): string {
  const canonical = canonicalPermissionList(permissions).join(",");
  return createHash("sha256").update(canonical).digest("hex");
}

function generateShareToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function createCommunityApp(params: {
  authorClientSecret?: string | null;
  changelog?: string;
  manifest: unknown;
  ownerUserId: string;
  visibility?: "private" | "unlisted" | "public";
}) {
  const parsed = appManifestSchema.parse(params.manifest);
  const db = getDb();
  const visibility = params.visibility ?? "private";
  const shareToken = visibility === "unlisted" ? generateShareToken() : null;
  const reviewStatus = "draft" as const;

  const [createdApp] = await db
    .insert(maiApp)
    .values({
      category: parsed.category,
      description: parsed.description,
      icon: parsed.icon,
      kind: parsed.kind === "bot" ? "bot" : "community",
      latestVersion: parsed.version,
      name: parsed.name,
      ownerUserId: params.ownerUserId,
      reviewStatus,
      shareToken,
      slug: parsed.slug,
      visibility,
    })
    .returning();

  const normalizedManifest: AppManifest = {
    ...parsed,
    id: `community:${createdApp.id}`,
  };

  await db.insert(maiAppVersion).values({
    appId: createdApp.id,
    changelog: params.changelog ?? "Version initiale.",
    manifest: normalizedManifest as unknown as Record<string, unknown>,
    permissionsDigest: computePermissionsDigest(normalizedManifest.permissions),
    version: normalizedManifest.version,
  });

  if (params.authorClientSecret?.trim()) {
    if (!isEncryptionConfigured()) {
      throw new Error(
        "Le coffre de secrets (MCP_ENCRYPTION_KEY) n'est pas configuré sur cette instance."
      );
    }
    const encryptedValue = encrypt(
      params.authorClientSecret.trim(),
      appAuthorSecretContext({
        appId: createdApp.id,
        ownerUserId: params.ownerUserId,
      })
    );
    await db.insert(maiAppAuthorSecret).values({
      appId: createdApp.id,
      encryptedValue,
      ownerUserId: params.ownerUserId,
      secretKey: "oauth_client_secret",
    });
  }

  return { app: createdApp, manifest: normalizedManifest };
}

export async function publishNewCommunityAppVersion(params: {
  appId: string;
  changelog?: string;
  manifest: unknown;
  ownerUserId: string;
}) {
  const parsed = appManifestSchema.parse(params.manifest);
  const db = getDb();

  const [existing] = await db
    .select()
    .from(maiApp)
    .where(
      and(
        eq(maiApp.id, params.appId),
        eq(maiApp.ownerUserId, params.ownerUserId)
      )
    )
    .limit(1);

  if (!existing) {
    return null;
  }

  const [prevVersionRow] = await db
    .select()
    .from(maiAppVersion)
    .where(
      and(
        eq(maiAppVersion.appId, existing.id),
        eq(maiAppVersion.version, existing.latestVersion)
      )
    )
    .limit(1);

  const prevPerms = ((
    prevVersionRow?.manifest as { permissions?: AppPermission[] } | undefined
  )?.permissions ?? []) as AppPermission[];
  const diff = diffPermissions({
    next: parsed.permissions,
    previous: prevPerms,
  });

  const normalizedManifest: AppManifest = {
    ...parsed,
    id: `community:${existing.id}`,
  };

  await db.insert(maiAppVersion).values({
    appId: existing.id,
    changelog: params.changelog ?? "",
    manifest: normalizedManifest as unknown as Record<string, unknown>,
    permissionsDigest: computePermissionsDigest(normalizedManifest.permissions),
    version: normalizedManifest.version,
  });

  const [updatedApp] = await db
    .update(maiApp)
    .set({
      category: normalizedManifest.category,
      description: normalizedManifest.description,
      icon: normalizedManifest.icon,
      latestVersion: normalizedManifest.version,
      name: normalizedManifest.name,
      // Si l'app était publique, une nouvelle version élargissant les
      // permissions repasse en revue admin avant publication publique.
      ...(existing.visibility === "public" && diff.expanded
        ? { reviewStatus: "pending_review" as const }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(maiApp.id, existing.id))
    .returning();

  // Politique de mise à jour des installations existantes (Q23) :
  // - sans élargissement : mise à jour automatique ;
  // - avec élargissement : mise en attente de confirmation (`pendingUpdateVersion`).
  const appKey = `community:${existing.id}`;
  if (diff.expanded) {
    await db
      .update(maiAppInstallation)
      .set({
        pendingUpdateVersion: normalizedManifest.version,
        updatedAt: new Date(),
      })
      .where(eq(maiAppInstallation.appKey, appKey));
  } else {
    await db
      .update(maiAppInstallation)
      .set({
        installedVersion: normalizedManifest.version,
        pendingUpdateVersion: null,
        updatedAt: new Date(),
      })
      .where(eq(maiAppInstallation.appKey, appKey));
  }

  return { app: updatedApp, diff, manifest: normalizedManifest };
}

export async function submitCommunityAppForPublication(params: {
  appId: string;
  ownerUserId: string;
  visibility: "private" | "unlisted" | "public";
}) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(maiApp)
    .where(
      and(
        eq(maiApp.id, params.appId),
        eq(maiApp.ownerUserId, params.ownerUserId)
      )
    )
    .limit(1);

  if (!existing) {
    return null;
  }

  const nextShareToken =
    params.visibility === "unlisted"
      ? (existing.shareToken ?? generateShareToken())
      : existing.shareToken;

  const nextReviewStatus =
    params.visibility === "public" ? "pending_review" : existing.reviewStatus;

  const [updated] = await db
    .update(maiApp)
    .set({
      reviewStatus: nextReviewStatus,
      shareToken: nextShareToken,
      updatedAt: new Date(),
      visibility: params.visibility,
    })
    .where(eq(maiApp.id, existing.id))
    .returning();

  return updated;
}

export async function reviewCommunityApp(params: {
  appId: string;
  decision: "published" | "rejected";
  reviewNote?: string | null;
  reviewerUserId: string;
}) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(maiApp)
    .where(eq(maiApp.id, params.appId))
    .limit(1);

  if (!existing) {
    return null;
  }

  const [updated] = await db
    .update(maiApp)
    .set({
      ...(params.decision === "published"
        ? { publishedVersion: existing.latestVersion }
        : {}),
      reviewNote: params.reviewNote ?? null,
      reviewStatus: params.decision,
      reviewedAt: new Date(),
      reviewedBy: params.reviewerUserId,
      updatedAt: new Date(),
    })
    .where(eq(maiApp.id, existing.id))
    .returning();

  return updated;
}

export async function installCommunityAppForUser(params: {
  appId: string;
  secretToken?: string | null;
  settings?: Record<string, unknown>;
  userId: string;
}) {
  const db = getDb();
  const [app] = await db
    .select()
    .from(maiApp)
    .where(eq(maiApp.id, params.appId))
    .limit(1);

  if (!app) {
    return null;
  }

  const isOwner = app.ownerUserId === params.userId;
  const isInstallable =
    isOwner ||
    app.visibility === "unlisted" ||
    (app.visibility === "public" && app.reviewStatus === "published");
  if (!isInstallable) {
    return null;
  }

  const version = isOwner
    ? app.latestVersion
    : (app.publishedVersion ?? app.latestVersion);
  const appKey = `community:${app.id}`;

  const [existingInstall] = await db
    .select()
    .from(maiAppInstallation)
    .where(
      and(
        eq(maiAppInstallation.userId, params.userId),
        eq(maiAppInstallation.appKey, appKey)
      )
    )
    .limit(1);

  const installation = existingInstall
    ? (
        await db
          .update(maiAppInstallation)
          .set({
            installedVersion: version,
            isEnabled: true,
            pendingUpdateVersion: null,
            ...(params.settings ? { settings: params.settings } : {}),
            updatedAt: new Date(),
          })
          .where(eq(maiAppInstallation.id, existingInstall.id))
          .returning()
      )[0]
    : (
        await db
          .insert(maiAppInstallation)
          .values({
            appId: app.id,
            appKey,
            installedVersion: version,
            isEnabled: true,
            settings: params.settings ?? {},
            sourceKind: "community",
            userId: params.userId,
          })
          .returning()
      )[0];

  if (params.secretToken?.trim()) {
    if (!isEncryptionConfigured()) {
      throw new Error(
        "Le coffre de secrets (MCP_ENCRYPTION_KEY) n'est pas configuré sur cette instance."
      );
    }
    const encryptedValue = encrypt(
      params.secretToken.trim(),
      appInstallationSecretContext({
        installationId: installation.id,
        userId: params.userId,
      })
    );
    await db
      .insert(maiAppInstallationSecret)
      .values({
        encryptedValue,
        installationId: installation.id,
        secretKey: "api_token",
        userId: params.userId,
      })
      .onConflictDoUpdate({
        set: { encryptedValue, updatedAt: new Date() },
        target: [
          maiAppInstallationSecret.installationId,
          maiAppInstallationSecret.secretKey,
        ],
      });
  }

  return installation;
}

export async function readInstallationSecretToken(params: {
  installationId: string;
  secretKey?: string;
  userId: string;
}): Promise<string | null> {
  if (!isEncryptionConfigured()) {
    return null;
  }
  const db = getDb();
  const [row] = await db
    .select()
    .from(maiAppInstallationSecret)
    .where(
      and(
        eq(maiAppInstallationSecret.installationId, params.installationId),
        eq(maiAppInstallationSecret.userId, params.userId),
        eq(maiAppInstallationSecret.secretKey, params.secretKey ?? "api_token")
      )
    )
    .limit(1);

  if (!row) {
    return null;
  }
  try {
    return decrypt(
      row.encryptedValue,
      appInstallationSecretContext({
        installationId: params.installationId,
        userId: params.userId,
      })
    );
  } catch {
    return null;
  }
}

export async function getCommunityAppWithVersions(params: {
  appId: string;
  userId: string;
}) {
  const db = getDb();
  const [app] = await db
    .select()
    .from(maiApp)
    .where(eq(maiApp.id, params.appId))
    .limit(1);

  if (!app) {
    return null;
  }

  const canRead =
    app.ownerUserId === params.userId ||
    app.visibility === "unlisted" ||
    (app.visibility === "public" && app.reviewStatus === "published");
  if (!canRead) {
    return null;
  }

  const versions = await db
    .select()
    .from(maiAppVersion)
    .where(eq(maiAppVersion.appId, app.id))
    .orderBy(desc(maiAppVersion.createdAt));

  return { app, versions };
}
