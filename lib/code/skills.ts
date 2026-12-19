import "server-only";

import { tierMeetsMinimum } from "@/lib/auth/plan";
import {
  deleteSkill,
  getSkillById,
  getSkillByTemplateId,
  getSkillsByUserId,
  setSkillEnabled,
} from "@/lib/db/queries";
import {
  getSkillCategoryLabel,
  getSkillTemplate,
  SKILL_CATEGORIES,
  SKILL_TEMPLATE_LIST,
} from "@/lib/skill-templates/catalog";
import {
  installSkillTemplate,
  uninstallSkillTemplate,
} from "@/lib/skill-templates/install";
import type {
  SkillTemplateCategory,
  SkillTemplateParameter,
} from "@/lib/skill-templates/types";

export type CodeSkillCategory = SkillTemplateCategory & {
  name: string;
};

export type CodeSkillTemplateItem = {
  author: string;
  category: string;
  categoryLabel: string;
  color: string;
  description: string;
  enabled: boolean;
  icon: { name: string; type: "lucide" };
  id: string;
  installed: boolean;
  installedSkillId: string | null;
  instructions: string;
  mcpServerNames: string[];
  minTier: "free" | "plus" | "pro" | "max";
  name: string;
  parameters: SkillTemplateParameter[];
  pluginIds: string[];
  strictMcp: boolean;
  tags: string[];
  tierAllowed: boolean;
  tools: string[];
};

export type CodePersonalSkillItem = {
  color: string;
  description: string;
  enabled: boolean;
  id: string;
  instructions: string;
  mcpServerIds: string[];
  name: string;
  pinned: boolean;
  tags: string[];
  templateId: string | null;
  tools: string[];
  updatedAt: string;
};

export type CodeSkillsSnapshot = {
  categories: CodeSkillCategory[];
  personal: CodePersonalSkillItem[];
  templates: CodeSkillTemplateItem[];
};

/**
 * Construit le catalogue complet des modèles de Skills (`lib/skill-templates`)
 * fusionné avec les skills installés/personnels de l'utilisateur pour mAI Code.
 */
export async function buildCodeSkillsSnapshot(params: {
  tier: string | null | undefined;
  userId: string;
}): Promise<CodeSkillsSnapshot> {
  const userSkills = await getSkillsByUserId({ userId: params.userId }).catch(
    (error) => {
      console.error("[code/skills] Impossible de charger les skills:", {
        message: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  );

  const byTemplateId = new Map<string, (typeof userSkills)[number]>();
  const byName = new Map<string, (typeof userSkills)[number]>();
  for (const item of userSkills) {
    if (item.templateId && !byTemplateId.has(item.templateId)) {
      byTemplateId.set(item.templateId, item);
    }
    if (!byName.has(item.name)) {
      byName.set(item.name, item);
    }
  }

  const templateSkillIds = new Set<string>();
  const templates: CodeSkillTemplateItem[] = SKILL_TEMPLATE_LIST.map(
    (manifest) => {
      const installation =
        byTemplateId.get(manifest.id) ?? byName.get(manifest.name);
      if (installation) {
        templateSkillIds.add(installation.id);
      }

      return {
        author: manifest.author,
        category: manifest.category,
        categoryLabel: getSkillCategoryLabel(manifest.category),
        color: manifest.color,
        description: manifest.description,
        enabled: installation ? installation.isEnabled !== false : false,
        icon: manifest.icon,
        id: manifest.id,
        installed: Boolean(installation),
        installedSkillId: installation?.id ?? null,
        instructions: manifest.instructions,
        mcpServerNames: manifest.mcpServerNames,
        minTier: manifest.minTier,
        name: manifest.name,
        parameters: manifest.parameters,
        pluginIds: manifest.pluginIds,
        strictMcp: Boolean(manifest.strictMcp),
        tags: manifest.tags,
        tierAllowed: tierMeetsMinimum(params.tier, manifest.minTier),
        tools: manifest.tools,
      };
    }
  );

  const personal: CodePersonalSkillItem[] = userSkills
    .filter((item) => !templateSkillIds.has(item.id) && !item.templateId)
    .map((item) => ({
      color: item.color ?? "#6366f1",
      description: item.description ?? "",
      enabled: item.isEnabled !== false,
      id: item.id,
      instructions: item.instructions,
      mcpServerIds: Array.isArray(item.mcpServerIds)
        ? (item.mcpServerIds as string[])
        : [],
      name: item.name,
      pinned: Boolean(item.pinned),
      tags: Array.isArray(item.tags) ? item.tags : [],
      templateId: item.templateId ?? null,
      tools: Array.isArray(item.tools) ? (item.tools as string[]) : [],
      updatedAt:
        item.updatedAt instanceof Date
          ? item.updatedAt.toISOString()
          : new Date().toISOString(),
    }));

  return {
    categories: SKILL_CATEGORIES.map((category) => ({
      ...category,
      name: category.label,
    })),
    personal,
    templates,
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Résout un identifiant reçu dans `/api/code/skill-templates/:id` : il peut
 * s'agir du slug du modèle (`sql-data-analyst`) ou de l'UUID d'un Skill installé.
 */
async function resolveTargetSkill(params: { id: string; userId: string }) {
  const byTemplate = await getSkillByTemplateId({
    templateId: params.id,
    userId: params.userId,
  });
  if (byTemplate) {
    return byTemplate;
  }
  if (UUID_RE.test(params.id)) {
    return getSkillById({ id: params.id, userId: params.userId });
  }
  const tpl = getSkillTemplate(params.id);
  if (!tpl) {
    return null;
  }
  const all = await getSkillsByUserId({ userId: params.userId });
  return all.find((item) => item.name === tpl.name) ?? null;
}

export async function toggleCodeSkillTemplate(params: {
  id: string;
  isEnabled: boolean;
  tier: string | null | undefined;
  userId: string;
}) {
  const existing = await resolveTargetSkill({
    id: params.id,
    userId: params.userId,
  });
  if (!existing) {
    if (!params.isEnabled) {
      return {
        code: "not_found" as const,
        message: "Skill introuvable ou non installé.",
        ok: false as const,
      };
    }
    const installed = await installSkillTemplate({
      templateId: params.id,
      tier: params.tier,
      userId: params.userId,
    });
    if (!installed.ok) {
      return installed;
    }
    return { ok: true as const, skill: installed.skill };
  }

  const updated = await setSkillEnabled({
    id: existing.id,
    isEnabled: params.isEnabled,
    userId: params.userId,
  });
  if (!updated) {
    return {
      code: "not_found" as const,
      message: "Skill introuvable.",
      ok: false as const,
    };
  }
  return { ok: true as const, skill: updated };
}

export async function removeCodeSkillTemplate(params: {
  id: string;
  userId: string;
}) {
  const template = getSkillTemplate(params.id);
  if (template) {
    return uninstallSkillTemplate({
      templateId: template.id,
      userId: params.userId,
    });
  }
  if (!UUID_RE.test(params.id)) {
    return {
      code: "not_found" as const,
      message: "Modèle de skill introuvable.",
      ok: false as const,
    };
  }
  const deleted = await deleteSkill({ id: params.id, userId: params.userId });
  if (!deleted) {
    return {
      code: "not_found" as const,
      message: "Skill introuvable.",
      ok: false as const,
    };
  }
  return {
    message: `Skill « ${deleted.name} » désinstallé.`,
    ok: true as const,
    removed: true,
  };
}
