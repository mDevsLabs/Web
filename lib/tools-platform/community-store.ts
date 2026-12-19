import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/lib/db/queries/connection";
import {
  maiApp,
  maiAppAuthorSecret,
  maiAppInstallation,
  maiAppInstallationSecret,
  maiAppVersion,
  mcpServer,
  userPlugin,
} from "@/lib/db/schema";
import {
  appAuthorSecretContext,
  appInstallationSecretContext,
  decrypt,
  encrypt,
  isEncryptionConfigured,
} from "@/lib/mcp/encryption";
import { isLucideIconName } from "@/lib/plugins/core/icon-allowlist";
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

function slugifyName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-+|-+$/g, "")
    .slice(0, 52);
  return cleaned.length >= 3
    ? cleaned
    : `plugin-${randomBytes(3).toString("hex")}`;
}

async function resolveAvailableSlug(
  baseSlug: string,
  excludeAppId?: string
): Promise<string> {
  const db = getDb();
  const normalized = slugifyName(baseSlug);
  const [collision] = await db
    .select({ id: maiApp.id })
    .from(maiApp)
    .where(
      excludeAppId
        ? and(eq(maiApp.slug, normalized), ne(maiApp.id, excludeAppId))
        : eq(maiApp.slug, normalized)
    )
    .limit(1);
  if (!collision) {
    return normalized;
  }
  return `${normalized.slice(0, 48)}-${randomBytes(3).toString("hex")}`;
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
  const reviewStatus =
    visibility === "public" ? ("pending_review" as const) : ("draft" as const);
  const uniqueSlug = await resolveAvailableSlug(parsed.slug);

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
      slug: uniqueSlug,
      visibility,
    })
    .returning();

  const normalizedManifest: AppManifest = {
    ...parsed,
    id: `community:${createdApp.id}`,
    slug: uniqueSlug,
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

  // Base de comparaison des permissions : pour une app publique déjà publiée,
  // on compare toujours à `publishedVersion` afin qu'une seconde mise à jour ne
  // puisse pas faire passer en silence un élargissement resté en attente.
  const baselineVersion =
    existing.visibility === "public" && existing.publishedVersion
      ? existing.publishedVersion
      : existing.latestVersion;

  const [prevVersionRow] = await db
    .select()
    .from(maiAppVersion)
    .where(
      and(
        eq(maiAppVersion.appId, existing.id),
        eq(maiAppVersion.version, baselineVersion)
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

  const isAlreadyPublishedPublic =
    existing.visibility === "public" && Boolean(existing.publishedVersion);
  const needsReview = existing.visibility === "public" && diff.expanded;

  // Cycle de publication cohérent (F7) :
  // - app publique déjà publiée, sans élargissement : la nouvelle version est
  //   promue immédiatement (`publishedVersion = next`, `pendingVersion = null`)
  //   afin que le catalogue et `installedVersion` restent alignés ;
  // - app publique déjà publiée, avec élargissement : `publishedVersion` et
  //   `reviewStatus: "published"` restent en ligne pour les installateurs
  //   existants pendant que la mise à jour attend la modération dans `pendingVersion`.
  const versionUpdateFields = isAlreadyPublishedPublic
    ? diff.expanded
      ? {
          pendingVersion: normalizedManifest.version,
          reviewStatus: "published" as const,
        }
      : {
          pendingVersion: null,
          publishedVersion: normalizedManifest.version,
          reviewStatus: "published" as const,
        }
    : needsReview
      ? {
          pendingVersion: normalizedManifest.version,
          reviewStatus: "pending_review" as const,
        }
      : {};

  const [updatedApp] = await db
    .update(maiApp)
    .set({
      category: normalizedManifest.category,
      description: normalizedManifest.description,
      icon: normalizedManifest.icon,
      latestVersion: normalizedManifest.version,
      name: normalizedManifest.name,
      ...versionUpdateFields,
      updatedAt: new Date(),
    })
    .where(eq(maiApp.id, existing.id))
    .returning();

  // Politique de mise à jour des installations existantes (Q23) :
  // - sans élargissement : mise à jour automatique vers la version servie ;
  // - avec élargissement : mise en attente (`pendingUpdateVersion`).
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
    params.visibility === "public"
      ? existing.publishedVersion
        ? "published"
        : "pending_review"
      : existing.reviewStatus;
  const nextPendingVersion =
    params.visibility === "public" && !existing.publishedVersion
      ? existing.latestVersion
      : existing.pendingVersion;

  const [updated] = await db
    .update(maiApp)
    .set({
      pendingVersion: nextPendingVersion,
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

  const versionToPublish = existing.pendingVersion ?? existing.latestVersion;
  const keepPreviouslyPublished =
    params.decision === "rejected" && Boolean(existing.publishedVersion);

  const [updated] = await db
    .update(maiApp)
    .set({
      ...(params.decision === "published"
        ? {
            pendingVersion: null,
            publishedVersion: versionToPublish,
            reviewStatus: "published" as const,
          }
        : {
            pendingVersion: null,
            reviewStatus: keepPreviouslyPublished
              ? ("published" as const)
              : ("rejected" as const),
          }),
      reviewNote: params.reviewNote ?? null,
      reviewedAt: new Date(),
      reviewedBy: params.reviewerUserId,
      updatedAt: new Date(),
    })
    .where(eq(maiApp.id, existing.id))
    .returning();

  if (params.decision === "rejected" && existing.pendingVersion) {
    await db
      .update(maiAppInstallation)
      .set({
        pendingUpdateVersion: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(maiAppInstallation.appKey, `community:${existing.id}`),
          eq(maiAppInstallation.pendingUpdateVersion, existing.pendingVersion)
        )
      );
  }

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

export async function getCommunityAppByUserPluginId(params: {
  ownerUserId: string;
  userPluginId: string;
}) {
  const db = getDb();
  const [app] = await db
    .select()
    .from(maiApp)
    .where(
      and(
        eq(maiApp.legacyUserPluginId, params.userPluginId),
        eq(maiApp.ownerUserId, params.ownerUserId)
      )
    )
    .limit(1);

  if (!app) {
    return null;
  }

  const [latestVersion] = await db
    .select()
    .from(maiAppVersion)
    .where(
      and(
        eq(maiAppVersion.appId, app.id),
        eq(maiAppVersion.version, app.latestVersion)
      )
    )
    .limit(1);

  return {
    app,
    manifest: (latestVersion?.manifest as AppManifest | undefined) ?? null,
  };
}

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function buildSafeIconFromString(icon: string): AppManifest["icon"] {
  if (icon.startsWith("/plugins/") && icon.endsWith(".svg")) {
    return { src: icon, type: "image" };
  }
  return { name: isLucideIconName(icon) ? icon : "Puzzle", type: "lucide" };
}

export async function syncAndPublishUserPluginToCommunity(params: {
  category?: string;
  changelog?: string;
  ownerUserId: string;
  permissions?: AppPermission[];
  slug?: string;
  supportedModes?: ("chat" | "agent" | "plan")[];
  tags?: string[];
  ui?: AppManifest["ui"];
  userPluginId: string;
  visibility: "private" | "unlisted" | "public";
}) {
  const db = getDb();
  const [plugin] = await db
    .select()
    .from(userPlugin)
    .where(
      and(
        eq(userPlugin.id, params.userPluginId),
        eq(userPlugin.userId, params.ownerUserId)
      )
    )
    .limit(1);

  if (!plugin) {
    return null;
  }

  const serverRow = plugin.mcpServerId
    ? (
        await db
          .select()
          .from(mcpServer)
          .where(eq(mcpServer.id, plugin.mcpServerId))
          .limit(1)
      )[0]
    : undefined;

  const cachedTools = Array.isArray(serverRow?.toolsCache)
    ? serverRow.toolsCache
    : [];
  const mappedTools: AppManifest["tools"] = [];
  for (const item of cachedTools.slice(0, 25)) {
    if (!item || typeof item !== "object") continue;
    const rec = item as { description?: unknown; name?: unknown };
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    const safeId = rec.name
      .trim()
      .replaceAll(/[^a-zA-Z0-9_-]/g, "_")
      .replace(/^[^a-zA-Z]+/, "t_")
      .slice(0, 80);
    if (safeId.length < 2) continue;
    mappedTools.push({
      description:
        typeof rec.description === "string" && rec.description.trim()
          ? rec.description.trim().slice(0, 600)
          : `Outil MCP ${rec.name.trim()}.`,
      effects: ["read"],
      id: safeId,
      inputSchema: { properties: {}, type: "object" },
      label: rec.name.trim().slice(0, 100),
      mcpToolName: rec.name.trim().slice(0, 120),
      requiredPermissions: ["read", "network"],
      systemHint: "",
    });
  }

  const [existingApp] = await db
    .select()
    .from(maiApp)
    .where(
      and(
        eq(maiApp.legacyUserPluginId, plugin.id),
        eq(maiApp.ownerUserId, params.ownerUserId)
      )
    )
    .limit(1);

  const uniqueSlug = await resolveAvailableSlug(
    params.slug?.trim() || existingApp?.slug || plugin.name,
    existingApp?.id
  );

  const hosts = asStringList(plugin.hosts);
  const resolvedHosts =
    hosts.length > 0
      ? hosts
      : plugin.url?.startsWith("https://")
        ? [new URL(plugin.url).host.toLowerCase()]
        : [];

  const resolvedPermissions = canonicalPermissionList(
    params.permissions && params.permissions.length > 0
      ? params.permissions
      : resolvedHosts.length > 0 || plugin.url || plugin.apiBaseUrl
        ? ["read", "network"]
        : ["read"]
  );

  // Aucun secret personnel (jeton bearer, secret client, en-tête privé) n'est copié
  // dans le manifeste communautaire : les installateurs fournissent leurs propres identifiants.
  const authConfig: AppManifest["auth"] =
    plugin.kind === "oauth"
      ? {
          ...(plugin.apiBaseUrl ? { apiBaseUrl: plugin.apiBaseUrl } : {}),
          ...(plugin.authorizeUrl ? { authorizeUrl: plugin.authorizeUrl } : {}),
          ...(plugin.clientId ? { clientId: plugin.clientId } : {}),
          kind: "oauth2_user",
          scopes: plugin.scopes
            ? plugin.scopes.split(/\s+/).filter(Boolean).slice(0, 20)
            : [],
          ...(plugin.tokenUrl ? { tokenUrl: plugin.tokenUrl } : {}),
        }
      : {
          kind:
            plugin.authType === "custom_headers"
              ? "custom_headers"
              : plugin.authType === "none"
                ? "none"
                : "personal_token",
          scopes: [],
        };

  const mcpConfig =
    plugin.kind === "mcp" &&
    plugin.url?.startsWith("https://") &&
    (plugin.transport === "http" || plugin.transport === "sse")
      ? {
          transport: plugin.transport,
          url: plugin.url,
        }
      : undefined;

  const version = /^\d+\.\d+\.\d+$/.test(plugin.version)
    ? plugin.version
    : "1.0.0";

  const candidateManifest = appManifestSchema.parse({
    auth: authConfig,
    author: "Communauté mAI",
    category: params.category?.trim() || existingApp?.category || "outils",
    description:
      plugin.description.trim() ||
      `Plugin ${plugin.kind === "oauth" ? "OAuth" : "MCP"} ${plugin.name}.`,
    environments: ["cloud", "local"],
    icon: buildSafeIconFromString(plugin.icon),
    id: existingApp ? `community:${existingApp.id}` : `community:${uniqueSlug}`,
    kind: "community",
    manifestVersion: "1.0.0",
    ...(mcpConfig ? { mcp: mcpConfig } : {}),
    minTier: "free",
    name: plugin.name,
    network: {
      hosts: resolvedHosts.slice(0, 5),
      maxTimeoutMs: Math.min(
        Math.max(plugin.timeoutMs || 15_000, 1000),
        30_000
      ),
      rateLimitPerMin: Math.min(Math.max(plugin.rateLimitPerMin || 60, 1), 60),
    },
    permissions: resolvedPermissions,
    settingsSchema: [],
    slug: uniqueSlug,
    supportedModes:
      params.supportedModes && params.supportedModes.length > 0
        ? params.supportedModes
        : ["chat", "agent", "plan"],
    tags:
      params.tags && params.tags.length > 0
        ? params.tags.slice(0, 12)
        : [plugin.kind],
    tools: mappedTools,
    ui: params.ui ?? { mode: "none" },
    version,
  });

  if (!existingApp) {
    const shareToken =
      params.visibility === "unlisted" ? generateShareToken() : null;
    const reviewStatus =
      params.visibility === "public"
        ? ("pending_review" as const)
        : ("draft" as const);

    const [createdApp] = await db
      .insert(maiApp)
      .values({
        category: candidateManifest.category,
        description: candidateManifest.description,
        icon: candidateManifest.icon,
        kind: "community",
        latestVersion: candidateManifest.version,
        legacyUserPluginId: plugin.id,
        name: candidateManifest.name,
        ownerUserId: params.ownerUserId,
        reviewStatus,
        shareToken,
        slug: uniqueSlug,
        visibility: params.visibility,
      })
      .returning();

    const normalizedManifest: AppManifest = {
      ...candidateManifest,
      id: `community:${createdApp.id}`,
    };

    await db.insert(maiAppVersion).values({
      appId: createdApp.id,
      changelog: params.changelog ?? "Publication depuis Mes plugins.",
      manifest: normalizedManifest as unknown as Record<string, unknown>,
      permissionsDigest: computePermissionsDigest(
        normalizedManifest.permissions
      ),
      version: normalizedManifest.version,
    });

    return { app: createdApp, manifest: normalizedManifest };
  }

  const nextShareToken =
    params.visibility === "unlisted"
      ? (existingApp.shareToken ?? generateShareToken())
      : existingApp.shareToken;
  const isPublishedPublic =
    params.visibility === "public" &&
    Boolean(existingApp.publishedVersion) &&
    existingApp.reviewStatus === "published";
  const nextReviewStatus =
    params.visibility === "public"
      ? existingApp.publishedVersion || existingApp.reviewStatus === "published"
        ? "published"
        : "pending_review"
      : existingApp.reviewStatus;

  const normalizedManifest: AppManifest = {
    ...candidateManifest,
    id: `community:${existingApp.id}`,
  };

  await db
    .insert(maiAppVersion)
    .values({
      appId: existingApp.id,
      changelog: params.changelog ?? "Mise à jour du plugin.",
      manifest: normalizedManifest as unknown as Record<string, unknown>,
      permissionsDigest: computePermissionsDigest(
        normalizedManifest.permissions
      ),
      version: normalizedManifest.version,
    })
    .onConflictDoUpdate({
      set: {
        changelog: params.changelog ?? "Mise à jour du plugin.",
        manifest: normalizedManifest as unknown as Record<string, unknown>,
        permissionsDigest: computePermissionsDigest(
          normalizedManifest.permissions
        ),
      },
      target: [maiAppVersion.appId, maiAppVersion.version],
    });

  let nextPendingVersion = existingApp.pendingVersion ?? null;
  let nextPublishedVersion = existingApp.publishedVersion ?? null;
  if (isPublishedPublic) {
    const [publishedRow] = await db
      .select()
      .from(maiAppVersion)
      .where(
        and(
          eq(maiAppVersion.appId, existingApp.id),
          eq(maiAppVersion.version, existingApp.publishedVersion as string)
        )
      )
      .limit(1);
    const prevPerms = ((
      publishedRow?.manifest as { permissions?: AppPermission[] } | undefined
    )?.permissions ?? []) as AppPermission[];
    const diff = diffPermissions({
      next: normalizedManifest.permissions,
      previous: prevPerms,
    });
    if (diff.expanded) {
      nextPendingVersion = normalizedManifest.version;
    } else {
      nextPendingVersion = null;
      nextPublishedVersion = normalizedManifest.version;
    }
  } else if (
    params.visibility === "public" &&
    nextReviewStatus === "pending_review"
  ) {
    nextPendingVersion = normalizedManifest.version;
  }

  const [updatedApp] = await db
    .update(maiApp)
    .set({
      category: normalizedManifest.category,
      description: normalizedManifest.description,
      icon: normalizedManifest.icon,
      latestVersion: normalizedManifest.version,
      name: normalizedManifest.name,
      pendingVersion: nextPendingVersion,
      publishedVersion: nextPublishedVersion,
      reviewStatus: nextReviewStatus,
      shareToken: nextShareToken,
      slug: uniqueSlug,
      updatedAt: new Date(),
      visibility: params.visibility,
    })
    .where(eq(maiApp.id, existingApp.id))
    .returning();

  return { app: updatedApp, manifest: normalizedManifest };
}
