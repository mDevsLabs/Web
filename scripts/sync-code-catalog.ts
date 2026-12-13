import fs from "node:fs";
import path from "node:path";
import { getIntegrationByPluginId } from "../lib/integrations/providers";
import {
  getMcpCategoryLabel,
  MCP_CATEGORIES,
  MCP_TEMPLATE_LIST,
} from "../lib/mcp-templates/catalog";
import { isSupportedMcpOAuthTemplateId } from "../lib/mcp-templates/oauth-allowlist";
import {
  getCategoryLabel,
  PLUGIN_CATEGORIES,
  PLUGIN_MANIFEST_LIST,
} from "../lib/plugins/core/catalog";
import {
  getSkillCategoryLabel,
  SKILL_CATEGORIES,
  SKILL_TEMPLATE_LIST,
} from "../lib/skill-templates/catalog";

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  "apps/code/packages/auth/src/catalog.generated.ts"
);

const pluginCategories = PLUGIN_CATEGORIES.map((category) => ({
  id: category.id,
  label: category.label,
  name: category.label,
}));

const builtinPlugins = PLUGIN_MANIFEST_LIST.map((manifest) => {
  const descriptor = getIntegrationByPluginId(manifest.id);
  return {
    author: manifest.author,
    category: manifest.category,
    categoryLabel: getCategoryLabel(manifest.category),
    description: manifest.description,
    id: manifest.id,
    integration: descriptor
      ? {
          fields: (descriptor.token.fields ?? []).map((field) => ({
            key: field.id,
            label: field.label,
            placeholder: field.placeholder,
            secret: field.secret,
          })),
          helpUrl: descriptor.token.helpUrl,
          label: descriptor.label,
          placeholder: descriptor.token.placeholder,
          providerId: descriptor.id,
        }
      : null,
    ...(manifest.minTier ? { minTier: manifest.minTier } : {}),
    name: manifest.name,
    permissions: manifest.permissions,
    tags: manifest.tags,
    tools: manifest.tools.map((tool) => ({
      description: tool.description,
      id: tool.id,
      name: tool.label,
    })),
    version: manifest.version,
  };
});

const mcpCategories = MCP_CATEGORIES.map((category) => ({
  id: category.id,
  label: category.label,
}));

const mcpTemplates = MCP_TEMPLATE_LIST.map((tpl) => ({
  activation: tpl.activation,
  author: tpl.author,
  authType: tpl.authType,
  category: tpl.category,
  categoryLabel: getMcpCategoryLabel(tpl.category),
  credentials: tpl.credentials.map((cred) => ({
    helpText: cred.instructions,
    key: cred.key,
    label: cred.label,
    placeholder: cred.envVar ?? cred.headerName,
    required: cred.required,
    secret: true,
  })),
  description: tpl.description,
  docsUrl: tpl.docsUrl,
  id: tpl.id,
  minTier: tpl.minTier,
  name: tpl.name,
  oauthSupported: isSupportedMcpOAuthTemplateId(tpl.id),
  readOnly: tpl.readOnly,
  requireApproval: tpl.requireApproval,
  setupInstructions: tpl.setupInstructions,
  tags: tpl.tags,
  transport: tpl.transport,
  verifiedAt: tpl.verifiedAt,
}));

const skillCategories = SKILL_CATEGORIES.map((category) => ({
  id: category.id,
  label: category.label,
  name: category.label,
}));

const skillTemplates = SKILL_TEMPLATE_LIST.map((tpl) => ({
  author: tpl.author,
  category: tpl.category,
  categoryLabel: getSkillCategoryLabel(tpl.category),
  color: tpl.color,
  description: tpl.description,
  icon: tpl.icon,
  id: tpl.id,
  instructions: tpl.instructions,
  mcpServerNames: tpl.mcpServerNames,
  minTier: tpl.minTier,
  name: tpl.name,
  parameters: tpl.parameters,
  pluginIds: tpl.pluginIds,
  strictMcp: Boolean(tpl.strictMcp),
  tags: tpl.tags,
  tools: tpl.tools,
}));

const source = `// Fichier généré automatiquement depuis lib/plugins et lib/mcp-templates par scripts/sync-code-catalog.ts.
// Ne pas modifier manuellement : exécutez \`pnpm exec tsx scripts/sync-code-catalog.ts\` après toute mise à jour de lib/.

import type { MaiMcpTemplateCategory, MaiMcpTemplateCredential, MaiPluginCategory, MaiPluginTokenField } from "./sync.js"

export interface BundledPluginCatalogEntry {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly description: string
  readonly id: string
  readonly integration: {
    readonly fields: readonly MaiPluginTokenField[]
    readonly helpUrl: string
    readonly label: string
    readonly placeholder: string
    readonly providerId: string
  } | null
  readonly minTier?: string
  readonly name: string
  readonly permissions: {
    readonly allowedHosts?: readonly string[]
    readonly allowedTools?: readonly string[]
    readonly allowWrite?: boolean
    readonly requiresAuth?: boolean
    readonly network?: string
    readonly readsUserData?: boolean
    readonly writesUserData?: boolean
    readonly requiresApproval?: boolean
  }
  readonly tags: readonly string[]
  readonly tools: ReadonlyArray<{ readonly id: string; readonly description: string; readonly name: string }>
  readonly version: string
}

export interface BundledMcpTemplateEntry {
  readonly activation: string
  readonly author: string
  readonly authType: "none" | "api_key" | "bearer" | "oauth2" | "custom_headers"
  readonly category: string
  readonly categoryLabel: string
  readonly credentials: readonly MaiMcpTemplateCredential[]
  readonly description: string
  readonly docsUrl: string
  readonly id: string
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly name: string
  readonly oauthSupported: boolean
  readonly readOnly: boolean
  readonly requireApproval: "always_allow" | "ask_permission" | "write_only"
  readonly setupInstructions: readonly string[]
  readonly tags: readonly string[]
  readonly transport: "streamable_http" | "http" | "sse" | "stdio"
  readonly verifiedAt: string
}

export interface BundledSkillCategoryEntry {
  readonly id: string
  readonly label: string
  readonly name: string
}

export interface BundledSkillParameter {
  readonly name: string
  readonly description?: string
  readonly type?: string
  readonly required?: boolean
  readonly defaultValue?: string
  readonly enumValues?: readonly string[]
}

export interface BundledSkillTemplateEntry {
  readonly author: string
  readonly category: string
  readonly categoryLabel: string
  readonly color: string
  readonly description: string
  readonly icon: { readonly type: "lucide"; readonly name: string }
  readonly id: string
  readonly instructions: string
  readonly mcpServerNames: readonly string[]
  readonly minTier: "free" | "plus" | "pro" | "max"
  readonly name: string
  readonly parameters: readonly BundledSkillParameter[]
  readonly pluginIds: readonly string[]
  readonly strictMcp: boolean
  readonly tags: readonly string[]
  readonly tools: readonly string[]
}

export const MAI_CODE_PLUGIN_CATEGORIES: readonly MaiPluginCategory[] = ${JSON.stringify(pluginCategories, null, 2)}

export const MAI_CODE_BUILTIN_PLUGINS: readonly BundledPluginCatalogEntry[] = ${JSON.stringify(builtinPlugins, null, 2)}

export const MAI_CODE_MCP_CATEGORIES: readonly MaiMcpTemplateCategory[] = ${JSON.stringify(mcpCategories, null, 2)}

export const MAI_CODE_MCP_TEMPLATES: readonly BundledMcpTemplateEntry[] = ${JSON.stringify(mcpTemplates, null, 2)}

export const MAI_CODE_SKILL_CATEGORIES: readonly BundledSkillCategoryEntry[] = ${JSON.stringify(skillCategories, null, 2)}

export const MAI_CODE_SKILL_TEMPLATES: readonly BundledSkillTemplateEntry[] = ${JSON.stringify(skillTemplates, null, 2)}
`;

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, `${source}\n`, "utf-8");
console.log(
  `✓ ${path.relative(process.cwd(), OUTPUT_PATH)} (${builtinPlugins.length} plugins, ${mcpTemplates.length} templates MCP, ${skillTemplates.length} templates Skills)`
);
