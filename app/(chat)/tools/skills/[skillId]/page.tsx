import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { RouteSkeleton } from "@/components/common/route-skeleton";
import { tierMeetsMinimum } from "@/lib/auth/plan";
import { getMaiUser } from "@/lib/auth/session";
import {
  getSkillCategoryLabel,
  getSkillTemplate,
} from "@/lib/skill-templates/catalog";
import SkillDetailClient from "./skill-detail-client";

export const metadata: Metadata = {
  description:
    "Fiche détaillée d'un Skill mAI : instructions, outils, paramètres.",
  title: "Skill | mAI",
};

async function SkillDetailContent({
  params,
}: {
  params: Promise<{ skillId: string }>;
}) {
  await io();
  const { skillId } = await params;
  const manifest = getSkillTemplate(skillId);

  if (!manifest) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
        <h1 className="text-xl font-bold">Skill introuvable</h1>
        <p className="text-sm text-muted-foreground">
          Ce skill n'existe pas ou a été retiré du catalogue.
        </p>
        <a
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          href="/tools?tab=skills"
        >
          Retour aux skills
        </a>
      </div>
    );
  }

  const user = await getMaiUser();
  const userId = user ? user.id || user.email : null;
  const locked = !tierMeetsMinimum(user?.tier, manifest.minTier);

  // État d'installation et d'activation lu directement en base (appariement
  // templateId, migrations 0019 & 0123) : ouvert à tous les forfaits éligibles.
  let installed = false;
  let enabled = false;
  let installedSkillId: string | null = null;
  if (userId) {
    const [{ dbReady }, { skill }, { and, eq }] = await Promise.all([
      import("@/lib/db/queries"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
    ]);
    try {
      const db = await dbReady();
      const rows = await db
        .select({ id: skill.id, isEnabled: skill.isEnabled })
        .from(skill)
        .where(and(eq(skill.userId, userId), eq(skill.templateId, manifest.id)))
        .limit(1);
      if (rows[0]) {
        installed = true;
        enabled = rows[0].isEnabled !== false;
        installedSkillId = rows[0].id;
      }
    } catch {
      // Base indisponible : la fiche reste consultable sans état d'installation.
    }
  }

  return (
    <SkillDetailClient
      categoryLabel={getSkillCategoryLabel(manifest.category)}
      enabled={enabled}
      installed={installed}
      installedSkillId={installedSkillId}
      locked={locked}
      manifest={manifest}
    />
  );
}

// Page dédiée d'un Skill (URL stable, serveur) : même modèle d'expérience que
// les Plugins et les MCP. Accessible en lien direct, bouton retour fonctionnel.
export default function SkillDetailPage({
  params,
}: {
  params: Promise<{ skillId: string }>;
}) {
  return (
    <Suspense fallback={<RouteSkeleton cards={2} />}>
      <SkillDetailContent params={params} />
    </Suspense>
  );
}
