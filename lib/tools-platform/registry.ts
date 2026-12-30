import "server-only";

import { and, desc, eq, isNotNull, or } from "drizzle-orm";
import type { AgentMode } from "@/lib/agent/channel";
import { getAgentsByUserId } from "@/lib/db/queries/agents";
import { getDb } from "@/lib/db/queries/connection";
import { getMcpServersByUserId } from "@/lib/db/queries/mcp";
import { getPluginInstallationsByUserId } from "@/lib/db/queries/planning";
import { maiApp, maiAppInstallation, maiAppVersion } from "@/lib/db/schema";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import { MCP_TEMPLATE_LIST } from "@/lib/mcp-templates/catalog";
import {
  PLUGIN_MANIFEST_LIST,
  resolvePluginId,
} from "@/lib/plugins/core/catalog";
import { listUserPlugins } from "@/lib/plugins/core/user-plugin-store";
import {
  type AppManifest,
  type AppToolDeclaration,
  fromLegacyPluginManifest,
} from "./manifest";
import {
  type AppPermission,
  type ExecutionRuntime,
  evaluateToolAccess,
  type ToolApprovalPolicy,
} from "./permissions";

/**
 * Registre unifié mAI Tools 1.0.0.
 *
 * Sépare strictement :
 *  1. L'application installée (`InstalledAppRecord`),
 *  2. Les capacités déclarées dans le manifeste (`CatalogAppEntry`),
 *  3. Les outils effectivement autorisés (`AuthorizedAppTool`) pour un couple
 *     `(userId, mode, runtime, modelSupportsTools)`.
 */

export type CatalogAppSource =
  "native" | "community" | "connected" | "bot" | "space_readonly";

export type CatalogAppEntry = {
  appKey: string;
  appId: string | null;
  author: string;
  category: string;
  description: string;
  enabled: boolean;
  hasMcpAlternative: boolean;
  icon: AppManifest["icon"];
  installed: boolean;
  installationId: string | null;
  installedVersion: string | null;
  isOwner?: boolean;
  kind: CatalogAppSource;
  legacyUserPluginId?: string | null;
  manifest: AppManifest;
  name: string;
  ownerUserId: string | null;
  pendingUpdateVersion: string | null;
  permissions: AppPermission[];
  reviewStatus: "draft" | "pending_review" | "published" | "rejected" | null;
  revokedPermissions: string[];
  shareToken?: string | null;
  slug: string;
  toolPolicies: Record<string, ToolApprovalPolicy>;
  updateAvailable: boolean;
  version: string;
  visibility: "private" | "unlisted" | "public" | null;
};

export type AuthorizedAppTool = {
  appKey: string;
  appName: string;
  approvalPolicy: ToolApprovalPolicy;
  declaration: AppToolDeclaration;
  installationId: string | null;
  sourceKind: CatalogAppSource;
};

/**
 * Capacités exposées en lecture seule par l'espace Vibe (Q29) :
 * Vibe reste isolé (`vibe-tools.ts`, `mai_tools_*`) mais ses capacités sont
 * visibles de façon transparente dans mAI Tools.
 */
function buildVibeReadonlyEntry(): CatalogAppEntry {
  const manifest: AppManifest = {
    auth: { kind: "none", scopes: [] },
    author: "mAI",
    category: "social",
    description:
      "Espace social et divertissement intégré à mAI. Ses outils sociaux internes restent isolés dans Vibe et sont présentés ici à titre informatif.",
    environments: ["cloud", "local"],
    icon: { name: "Sparkles", type: "lucide" },
    id: "space:vibe",
    kind: "space_readonly",
    manifestVersion: "1.0.0",
    minTier: "free",
    name: "Vibe (Espace)",
    network: { hosts: [], maxTimeoutMs: 15_000, rateLimitPerMin: 60 },
    permissions: ["read"],
    settingsSchema: [],
    slug: "vibe-space",
    supportedModes: ["chat", "agent", "plan"],
    tags: ["vibe", "social", "espace", "lecture-seule"],
    tools: [],
    ui: { mode: "none" },
    version: "1.0.0",
  };
  return {
    appId: null,
    appKey: "space:vibe",
    author: "mAI",
    category: "social",
    description: manifest.description,
    enabled: true,
    hasMcpAlternative: false,
    icon: manifest.icon,
    installed: true,
    installationId: null,
    installedVersion: "1.0.0",
    isOwner: false,
    kind: "space_readonly",
    manifest,
    name: manifest.name,
    ownerUserId: null,
    pendingUpdateVersion: null,
    permissions: ["read"],
    reviewStatus: "published",
    revokedPermissions: [],
    slug: manifest.slug,
    toolPolicies: {},
    updateAvailable: false,
    version: "1.0.0",
    visibility: "public",
  };
}

/**
 * Construit le catalogue unifié mAI Tools pour un utilisateur :
 * - Native Apps + Connected Apps (fusionnant les doublons plugin/template MCP),
 * - Applications de la communauté (publiques publiées + créations personnelles),
 * - Bots personnalisés (`/agents`) exposés comme applications installables,
 * - Espace Vibe en lecture seule.
 */
export async function listUnifiedCatalogForUser(
  userId: string
): Promise<CatalogAppEntry[]> {
  const db = getDb();

  const [
    legacyPluginInstalls,
    appInstallRows,
    communityAppRows,
    userBots,
    userPlugins,
    userMcpServers,
  ] = await Promise.all([
    getPluginInstallationsByUserId({ userId }).catch(() => []),
    db
      .select()
      .from(maiAppInstallation)
      .where(eq(maiAppInstallation.userId, userId))
      .catch(() => []),
    db
      .select()
      .from(maiApp)
      .where(
        or(
          eq(maiApp.ownerUserId, userId),
          and(
            eq(maiApp.visibility, "public"),
            or(
              eq(maiApp.reviewStatus, "published"),
              isNotNull(maiApp.publishedVersion)
            )
          )
        )
      )
      .orderBy(desc(maiApp.updatedAt))
      .catch(() => []),
    getAgentsByUserId({ userId }).catch(() => []),
    listUserPlugins(userId).catch(() => []),
    getMcpServersByUserId({ userId }).catch(() => []),
  ]);

  const legacyByPluginId = new Map<
    string,
    (typeof legacyPluginInstalls)[number]
  >();
  for (const row of legacyPluginInstalls) {
    const canonicalId = resolvePluginId(row.pluginId);
    const existing = legacyByPluginId.get(canonicalId);
    if (!existing) {
      legacyByPluginId.set(canonicalId, row);
      continue;
    }
    legacyByPluginId.set(canonicalId, {
      ...existing,
      isEnabled: existing.isEnabled || row.isEnabled,
    });
  }
  const installByAppKey = new Map(
    appInstallRows.map((row) => [row.appKey, row])
  );
  const mcpTemplateById = new Set(MCP_TEMPLATE_LIST.map((t) => t.id));
  const mcpServerByTemplate = new Map(
    userMcpServers
      .filter((s) => Boolean(s.templateId))
      .map((s) => [s.templateId as string, s])
  );

  const entries: CatalogAppEntry[] = [];

  // 1. Native & Connected Apps (unification fiche plugin + connecteur + template MCP)
  for (const plugin of PLUGIN_MANIFEST_LIST) {
    const appKey = `native:${plugin.id}`;
    const hasConnector = Boolean(getIntegrationByPluginId(plugin.id));
    const hasMcpAlt = mcpTemplateById.has(plugin.id);
    const manifest = fromLegacyPluginManifest(plugin, {
      hasIntegrationConnector: hasConnector,
      hasMcpTemplate: hasMcpAlt,
    });
    const legacyInstall = legacyByPluginId.get(plugin.id);
    const modernInstall = installByAppKey.get(appKey);
    const mcpInstall = mcpServerByTemplate.get(plugin.id);
    const installed = Boolean(legacyInstall || modernInstall || mcpInstall);
    const enabled = modernInstall
      ? modernInstall.isEnabled
      : legacyInstall
        ? legacyInstall.isEnabled
        : Boolean(mcpInstall?.isEnabled);
    const installedVersion =
      modernInstall?.installedVersion ?? legacyInstall?.version ?? null;

    entries.push({
      appId: null,
      appKey,
      author: manifest.author,
      category: manifest.category,
      description: manifest.description,
      enabled,
      hasMcpAlternative: hasMcpAlt,
      icon: manifest.icon,
      installed,
      installationId: modernInstall?.id ?? legacyInstall?.id ?? null,
      installedVersion,
      isOwner: false,
      kind: hasConnector ? "connected" : "native",
      manifest,
      name: manifest.name,
      ownerUserId: null,
      pendingUpdateVersion: modernInstall?.pendingUpdateVersion ?? null,
      permissions: manifest.permissions,
      reviewStatus: "published",
      revokedPermissions: modernInstall?.revokedPermissions ?? [],
      slug: plugin.id,
      toolPolicies: modernInstall?.toolPolicies ?? {},
      updateAvailable: Boolean(
        installedVersion && installedVersion !== manifest.version
      ),
      version: manifest.version,
      visibility: "public",
    });
  }

  // 2. Applications de la communauté (table "App" + dernière "AppVersion")
  for (const app of communityAppRows) {
    const versionToLoad =
      app.ownerUserId === userId
        ? app.latestVersion
        : (app.publishedVersion ?? app.latestVersion);
    const [versionRow] = await db
      .select()
      .from(maiAppVersion)
      .where(
        and(
          eq(maiAppVersion.appId, app.id),
          eq(maiAppVersion.version, versionToLoad)
        )
      )
      .limit(1)
      .catch(() => []);

    const manifest = (versionRow?.manifest ?? {
      auth: { kind: "none", scopes: [] },
      author: "Communauté mAI",
      category: app.category,
      description: app.description,
      environments: ["cloud", "local"],
      icon: app.icon,
      id: `community:${app.id}`,
      kind: app.kind === "bot" ? "bot" : "community",
      manifestVersion: "1.0.0",
      minTier: "free",
      name: app.name,
      network: { hosts: [], maxTimeoutMs: 15_000, rateLimitPerMin: 60 },
      permissions: ["read"],
      settingsSchema: [],
      slug: app.slug,
      supportedModes: ["chat", "agent", "plan"],
      tags: [],
      tools: [],
      ui: { mode: "none" },
      version: versionToLoad,
    }) as AppManifest;

    const appKey = `community:${app.id}`;
    const install = installByAppKey.get(appKey);
    entries.push({
      appId: app.id,
      appKey,
      author: manifest.author,
      category: app.category,
      description: app.description,
      enabled: install?.isEnabled ?? false,
      hasMcpAlternative: Boolean(manifest.mcp),
      icon: manifest.icon,
      installed: Boolean(install),
      installationId: install?.id ?? null,
      installedVersion: install?.installedVersion ?? null,
      isOwner: app.ownerUserId === userId,
      kind: app.kind === "bot" ? "bot" : "community",
      legacyUserPluginId: app.legacyUserPluginId ?? null,
      manifest,
      name: app.name,
      ownerUserId: app.ownerUserId,
      pendingUpdateVersion: install?.pendingUpdateVersion ?? null,
      permissions: manifest.permissions,
      reviewStatus: app.reviewStatus,
      revokedPermissions: install?.revokedPermissions ?? [],
      shareToken: app.ownerUserId === userId ? (app.shareToken ?? null) : null,
      slug: app.slug,
      toolPolicies: install?.toolPolicies ?? {},
      updateAvailable: Boolean(
        install && install.installedVersion !== versionToLoad
      ),
      version: versionToLoad,
      visibility: app.visibility,
    });
  }

  // 3. Modèles d'Agents personnalisés (`/agents`) projetés comme fiches installables (Q8)
  for (const bot of userBots) {
    const appKey = `bot:${bot.id}`;
    const install = installByAppKey.get(appKey);
    const manifest: AppManifest = {
      auth: { kind: "none", scopes: [] },
      author: "Votre compte",
      category: "bots",
      description:
        bot.description ||
        "Modèle d'agent personnalisé créé dans /agents et activable dans Tools.",
      environments: ["cloud", "local"],
      icon: { name: "Bot", type: "lucide" },
      id: appKey,
      kind: "bot",
      manifestVersion: "1.0.0",
      minTier: "free",
      name: bot.name,
      network: { hosts: [], maxTimeoutMs: 15_000, rateLimitPerMin: 60 },
      permissions: ["read"],
      settingsSchema: [],
      slug: `bot-${bot.id.slice(0, 8)}`,
      supportedModes: ["chat", "agent", "plan"],
      tags: ["bot", "assistant"],
      tools: [],
      ui: { mode: "none" },
      version: "1.0.0",
    };

    entries.push({
      appId: null,
      appKey,
      author: "Votre compte",
      category: "bots",
      description: manifest.description,
      enabled: install?.isEnabled ?? true,
      hasMcpAlternative: false,
      icon: manifest.icon,
      installed: true,
      installationId: install?.id ?? null,
      installedVersion: "1.0.0",
      isOwner: true,
      kind: "bot",
      manifest,
      name: bot.name,
      ownerUserId: userId,
      pendingUpdateVersion: null,
      permissions: ["read"],
      reviewStatus: bot.isPublic ? "published" : "draft",
      revokedPermissions: install?.revokedPermissions ?? [],
      slug: manifest.slug,
      toolPolicies: install?.toolPolicies ?? {},
      updateAvailable: false,
      version: "1.0.0",
      visibility: bot.isPublic ? "public" : "private",
    });
  }

  // 4. Plugins personnels historiques (`UserPlugin`) non encore publiés/migrés en `App`
  const migratedLegacyIds = new Set(
    communityAppRows
      .map((row) => row.legacyUserPluginId)
      .filter((id): id is string => Boolean(id))
  );
  for (const legacyUp of userPlugins) {
    if (migratedLegacyIds.has(legacyUp.id)) {
      continue;
    }
    const appKey = `userplugin:${legacyUp.id}`;
    const install = installByAppKey.get(appKey);
    const manifest: AppManifest = {
      auth: {
        kind: legacyUp.kind === "oauth" ? "oauth2_user" : "personal_token",
        scopes: legacyUp.scopes
          ? legacyUp.scopes.split(/\s+/).filter(Boolean)
          : [],
      },
      author: "Personnel",
      category: "personnel",
      description: legacyUp.description || "Application personnelle connectée.",
      environments: ["cloud", "local"],
      icon: { name: "Puzzle", type: "lucide" },
      id: appKey,
      kind: "connected",
      manifestVersion: "1.0.0",
      minTier: "free",
      name: legacyUp.name,
      network: {
        hosts: legacyUp.hosts ?? [],
        maxTimeoutMs: Math.min(legacyUp.timeoutMs ?? 15_000, 30_000),
        rateLimitPerMin: Math.min(legacyUp.rateLimitPerMin ?? 60, 60),
      },
      permissions: ["read", "network"],
      settingsSchema: [],
      slug: `personal-${legacyUp.id.slice(0, 8)}`,
      supportedModes: ["chat", "agent", "plan"],
      tags: ["personnel", legacyUp.kind],
      tools: [],
      ui: { mode: "none" },
      version: legacyUp.version || "1.0.0",
    };

    entries.push({
      appId: null,
      appKey,
      author: "Personnel",
      category: "personnel",
      description: manifest.description,
      enabled: install ? install.isEnabled : legacyUp.isEnabled,
      hasMcpAlternative: legacyUp.kind === "mcp",
      icon: manifest.icon,
      installed: true,
      installationId: install?.id ?? null,
      installedVersion: legacyUp.version || "1.0.0",
      isOwner: true,
      kind: "connected",
      manifest,
      name: legacyUp.name,
      ownerUserId: userId,
      pendingUpdateVersion: null,
      permissions: manifest.permissions,
      reviewStatus: "draft",
      revokedPermissions: install?.revokedPermissions ?? [],
      slug: manifest.slug,
      toolPolicies: install?.toolPolicies ?? {},
      updateAvailable: false,
      version: legacyUp.version || "1.0.0",
      visibility: "private",
    });
  }

  // 5. Espace Vibe (lecture seule informative, Q29)
  entries.push(buildVibeReadonlyEntry());

  return entries;
}

/**
 * Couche 3 : résout les outils effectivement autorisés pour un utilisateur,
 * un mode (`chat`, `agent`, `plan`) et un runtime (`cloud`, `local`).
 */
export async function resolveAuthorizedAppTools(params: {
  mode: AgentMode;
  modelSupportsTools: boolean;
  runtime: ExecutionRuntime;
  userId: string;
}): Promise<AuthorizedAppTool[]> {
  const catalog = await listUnifiedCatalogForUser(params.userId);
  const authorized: AuthorizedAppTool[] = [];

  for (const app of catalog) {
    if (!app.installed || !app.enabled || app.kind === "space_readonly") {
      continue;
    }
    if (!app.manifest.supportedModes.includes(params.mode)) {
      continue;
    }

    for (const declaration of app.manifest.tools) {
      const decision = evaluateToolAccess({
        effects: declaration.effects,
        environments: app.manifest.environments,
        mode: params.mode,
        modelSupportsTools: params.modelSupportsTools,
        requiredPermissions: declaration.requiredPermissions,
        revokedPermissions: app.revokedPermissions,
        runtime: params.runtime,
        userPolicy: app.toolPolicies[declaration.id] ?? null,
      });

      if (decision.allowed) {
        authorized.push({
          appKey: app.appKey,
          appName: app.name,
          approvalPolicy: decision.approvalPolicy,
          declaration,
          installationId: app.installationId,
          sourceKind: app.kind,
        });
      }
    }
  }

  return authorized;
}
