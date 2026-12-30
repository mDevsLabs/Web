import type { Metadata } from "next";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { RouteSkeleton } from "@/components/common/route-skeleton";
import { getMaiUser } from "@/lib/auth/session";
import { getPluginInstallationsByUserId } from "@/lib/db/queries";
import { getPluginManifest } from "@/lib/plugins/core/catalog";
import PluginDetailClient from "./plugin-detail-client";

export const metadata: Metadata = {
  description:
    "Détails d'un plugin mAI : version, outils, permissions, sécurité et gestion.",
  title: "Plugin | mAI",
};

async function PluginDetailContent({
  params,
}: {
  params: Promise<{ pluginId: string }>;
}) {
  await io();
  const { pluginId } = await params;
  const [user, manifest] = await Promise.all([
    getMaiUser(),
    Promise.resolve(getPluginManifest(pluginId)),
  ]);

  if (!manifest) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center">
        <h1 className="text-xl font-bold">Plugin introuvable</h1>
        <p className="text-sm text-muted-foreground">
          Ce plugin n'existe pas ou a été retiré du catalogue.
        </p>
        <a
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          href="/tools?tab=plugins"
        >
          Retour aux plugins
        </a>
      </div>
    );
  }

  if (pluginId !== manifest.id) {
    redirect(`/tools/plugins/${manifest.id}`);
  }

  let installed = false;
  let enabled = false;
  let installedVersion: string | null = null;
  if (user) {
    const installations = await getPluginInstallationsByUserId({
      userId: user.id || user.email,
    });
    const matched = installations.filter(
      (i) =>
        i.pluginId === manifest.id ||
        getPluginManifest(i.pluginId)?.id === manifest.id
    );
    const primary =
      matched.find((i) => i.pluginId === manifest.id) ?? matched[0];
    installed = matched.length > 0;
    enabled = matched.some((i) => i.isEnabled);
    installedVersion = primary?.version ?? null;
  }

  return (
    <PluginDetailClient
      enabled={enabled}
      installed={installed}
      installedVersion={installedVersion}
      manifest={manifest}
    />
  );
}

// Page dédiée d'un plugin (remplace la fenêtre contextuelle) : accessible
// depuis la vignette d'un plugin installé sur la page Plugins.
export default function PluginDetailPage({
  params,
}: {
  params: Promise<{ pluginId: string }>;
}) {
  return (
    <Suspense fallback={<RouteSkeleton cards={2} />}>
      <PluginDetailContent params={params} />
    </Suspense>
  );
}
