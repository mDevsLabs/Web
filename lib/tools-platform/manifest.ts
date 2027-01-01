import { z } from "zod";
import { AGENT_MODES } from "@/lib/agent/channel";
import { isLucideIconName } from "@/lib/plugins/core/icon-allowlist";
import type { PluginManifest } from "@/lib/plugins/core/types";
import {
  APP_PERMISSIONS,
  type AppPermission,
  canonicalPermissionList,
  TOOL_EFFECTS,
  type ToolEffect,
} from "./permissions";

/**
 * Contrat commun des manifestes d'applications mAI Tools 1.0.0.
 *
 * Distingue explicitement :
 *  - les applications installables (`native`, `community`, `connected`, `bot`),
 *  - l'exposition en lecture seule des espaces (`space_readonly`, ex. Vibe),
 *  - les capacités exposées (UI déclarative / iframe isolée, outils HTTP / MCP).
 */

export const COMMUNITY_APP_LIMITS = {
  maxHosts: 5,
  maxRateLimitPerMin: 60,
  maxRequestBytes: 1_048_576, // 1 Mo
  maxResponseBytes: 2_097_152, // 2 Mo
  maxTimeoutMs: 30_000, // 30 s
  maxTools: 25,
} as const;

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const HOSTNAME_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const ICON_PATH_PATTERN = /^\/plugins\/[a-z0-9-]+\.svg$/;

export const appIconSchema = z.discriminatedUnion("type", [
  z.object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .refine(isLucideIconName, "Icône Lucide inconnue."),
    type: z.literal("lucide"),
  }),
  z.object({
    src: z
      .string()
      .trim()
      .regex(ICON_PATH_PATTERN, "Chemin d'icône refusé (/plugins/nom.svg)."),
    type: z.literal("image"),
  }),
]);

export const declarativeUiFieldSchema = z.object({
  defaultValue: z.string().max(500).optional(),
  key: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  options: z.array(z.string().max(120)).max(30).optional(),
  placeholder: z.string().max(200).optional(),
  required: z.boolean().optional(),
  type: z.enum(["text", "textarea", "number", "boolean", "select"]),
});

export const appUiConfigSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("none") }),
  z.object({
    actionToolId: z.string().trim().min(1).max(80).optional(),
    fields: z.array(declarativeUiFieldSchema).max(20).default([]),
    mode: z.literal("declarative"),
    submitLabel: z.string().trim().max(60).default("Exécuter"),
    title: z.string().trim().min(1).max(120),
  }),
  z.object({
    allowToolCalls: z.boolean().default(false),
    entryUrl: z
      .string()
      .trim()
      .url("URL HTTPS valide requise.")
      .refine(
        (v) => v.startsWith("https://"),
        "L'interface doit utiliser HTTPS."
      ),
    heightPx: z.number().int().min(200).max(1200).default(560),
    mode: z.literal("iframe"),
  }),
]);

export const httpActionSpecSchema = z.object({
  bodyTemplate: z.record(z.string(), z.unknown()).optional(),
  headers: z.record(z.string(), z.string().max(500)).optional(),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  pathTemplate: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (v) => v.startsWith("/") && !v.includes(".."),
      "Le chemin doit commencer par / et ne pas contenir '..'."
    ),
  queryMapping: z.record(z.string(), z.string().max(120)).optional(),
});

export const appToolDeclarationSchema = z.object({
  description: z.string().trim().min(1).max(600),
  effects: z.array(z.enum(TOOL_EFFECTS)).min(1).max(5).default(["read"]),
  http: httpActionSpecSchema.optional(),
  id: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-zA-Z][a-zA-Z0-9_-]{1,79}$/, "Identifiant d'outil invalide."),
  inputSchema: z.record(z.string(), z.unknown()).default({
    properties: {},
    type: "object",
  }),
  label: z.string().trim().min(1).max(100),
  mcpToolName: z.string().trim().min(1).max(120).optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  requiredPermissions: z
    .array(z.enum(APP_PERMISSIONS))
    .min(1)
    .default(["read"]),
  systemHint: z.string().trim().max(600).default(""),
});

export const appAuthConfigSchema = z.object({
  apiBaseUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS requis.")
    .optional(),
  authorizeUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS requis.")
    .optional(),
  clientId: z.string().trim().max(200).optional(),
  headerName: z.string().trim().max(80).optional(),
  isPublicClient: z.boolean().optional(),
  kind: z
    .enum([
      "none",
      "personal_token",
      "oauth2_user",
      "oauth2_pkce",
      "oauth2_author_app",
      "oauth2_platform",
      "custom_headers",
    ])
    .default("none"),
  queryParamName: z.string().trim().max(80).optional(),
  scopes: z.array(z.string().trim().max(80)).max(20).default([]),
  tokenUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => v.startsWith("https://"), "HTTPS requis.")
    .optional(),
});

export const appManifestSchema = z.object({
  author: z.string().trim().min(1).max(80).default("Communauté mAI"),
  auth: appAuthConfigSchema.default({ kind: "none", scopes: [] }),
  category: z.string().trim().min(1).max(64).default("outils"),
  description: z.string().trim().min(1).max(1000),
  environments: z
    .array(z.enum(["cloud", "local"]))
    .min(1)
    .default(["cloud", "local"]),
  icon: appIconSchema.default({ name: "Puzzle", type: "lucide" }),
  id: z.string().trim().min(2).max(96),
  kind: z
    .enum(["native", "community", "connected", "bot", "space_readonly"])
    .default("community"),
  manifestVersion: z.literal("1.0.0").default("1.0.0"),
  mcp: z
    .object({
      transport: z.enum(["http", "sse"]),
      url: z
        .string()
        .trim()
        .url()
        .refine((v) => v.startsWith("https://"), "HTTPS requis."),
    })
    .optional(),
  minTier: z.enum(["free", "plus", "pro", "max"]).default("free"),
  name: z.string().trim().min(1).max(100),
  network: z
    .object({
      hosts: z
        .array(z.string().trim().toLowerCase().regex(HOSTNAME_PATTERN))
        .max(COMMUNITY_APP_LIMITS.maxHosts)
        .default([]),
      maxTimeoutMs: z
        .number()
        .int()
        .min(1000)
        .max(COMMUNITY_APP_LIMITS.maxTimeoutMs)
        .default(15_000),
      rateLimitPerMin: z
        .number()
        .int()
        .min(1)
        .max(COMMUNITY_APP_LIMITS.maxRateLimitPerMin)
        .default(COMMUNITY_APP_LIMITS.maxRateLimitPerMin),
    })
    .default({
      hosts: [],
      maxTimeoutMs: 15_000,
      rateLimitPerMin: COMMUNITY_APP_LIMITS.maxRateLimitPerMin,
    }),
  permissions: z.array(z.enum(APP_PERMISSIONS)).min(1).default(["read"]),
  settingsSchema: z.array(declarativeUiFieldSchema).max(20).default([]),
  slug: z.string().trim().regex(SLUG_PATTERN, "Slug invalide (a-z, 0-9, -)."),
  supportedModes: z
    .array(z.enum(AGENT_MODES))
    .min(1)
    .default(["chat", "agent", "plan"]),
  tags: z.array(z.string().trim().max(40)).max(12).default([]),
  tools: z
    .array(appToolDeclarationSchema)
    .max(COMMUNITY_APP_LIMITS.maxTools)
    .default([]),
  ui: appUiConfigSchema.default({ mode: "none" }),
  version: z.string().trim().regex(SEMVER_PATTERN, "Version SemVer requise."),
});

export type AppManifest = z.infer<typeof appManifestSchema>;
export type AppToolDeclaration = z.infer<typeof appToolDeclarationSchema>;
export type AppUiConfig = z.infer<typeof appUiConfigSchema>;

/**
 * Projette un manifeste de plugin natif historique (`lib/plugins/index.json`)
 * vers le contrat unifié `AppManifest` (8 permissions granulaires).
 */
export function fromLegacyPluginManifest(
  manifest: PluginManifest,
  options?: { hasIntegrationConnector?: boolean; hasMcpTemplate?: boolean }
): AppManifest {
  const perms = new Set<AppPermission>(["read"]);
  if (manifest.permissions.network !== "none") {
    perms.add("network");
  }
  if (manifest.permissions.readsUserData) {
    perms.add("personal_data");
  }
  if (manifest.permissions.writesUserData) {
    perms.add("write");
    perms.add("create");
  }

  const parsedIcon = appIconSchema.safeParse(manifest.icon);

  const tools: AppToolDeclaration[] = manifest.tools.map((tool) => {
    const isWrite = tool.effect === "write";
    const effects: ToolEffect[] = isWrite ? ["write", "create"] : ["read"];
    const requiredPermissions: AppPermission[] = ["read"];
    if (manifest.permissions.network !== "none") {
      requiredPermissions.push("network");
    }
    if (manifest.permissions.readsUserData) {
      requiredPermissions.push("personal_data");
    }
    if (isWrite) {
      requiredPermissions.push("write");
    }
    return {
      description: tool.description,
      effects,
      id: tool.id,
      inputSchema: { properties: {}, type: "object" },
      label: tool.label,
      requiredPermissions: canonicalPermissionList(requiredPermissions),
      systemHint: tool.systemHint,
    };
  });

  return {
    auth: {
      kind: options?.hasIntegrationConnector ? "personal_token" : "none",
      scopes: [],
    },
    author: manifest.author || "mAI",
    category: manifest.category,
    description: manifest.description,
    environments: ["cloud", "local"],
    icon: parsedIcon.success
      ? parsedIcon.data
      : { name: "Puzzle", type: "lucide" },
    id: `native:${manifest.id}`,
    kind: options?.hasIntegrationConnector ? "connected" : "native",
    manifestVersion: "1.0.0",
    minTier:
      manifest.minTier === "plus" ||
      manifest.minTier === "pro" ||
      manifest.minTier === "max"
        ? manifest.minTier
        : "free",
    name: manifest.name,
    network: {
      hosts: [],
      maxTimeoutMs: 15_000,
      rateLimitPerMin: 60,
    },
    permissions: canonicalPermissionList([...perms]),
    settingsSchema: [],
    slug: manifest.id,
    supportedModes: ["chat", "agent", "plan"],
    tags: manifest.tags,
    tools,
    ui: { mode: "none" },
    version: manifest.version || "1.0.0",
  };
}
