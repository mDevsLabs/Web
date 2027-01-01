"use client";

import {
  CheckCircle2Icon,
  Edit2Icon,
  FlaskConicalIcon,
  PlusIcon,
  SendIcon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { CommunityAppSandbox } from "@/components/tools/community-app-sandbox";
import { Button } from "@/components/ui/button";
import { PluginIcon } from "@/lib/plugins/core/icon";
import { APP_PERMISSION_META } from "@/lib/tools-platform/permissions";
import type { CatalogAppEntry } from "@/lib/tools-platform/registry";
import { fetcher } from "@/lib/utils";

type CatalogResponse = { apps: CatalogAppEntry[] };

/**
 * Panneau Communauté de Tools :
 * - Découverte des plugins communautaires publiés, de vos créations et
 *   de vos modèles d'agents (`/agents`) projetés au catalogue ;
 * - Banc de test intégré et prévisualisation UI ;
 * - Soumission à la revue admin (`draft -> pending_review -> published`).
 * La création et l'édition passent désormais par le concepteur unifié
 * `/tools/plugins/custom/new` (aucune conception à part).
 */
export default function CommunityAppsPanel({
  searchQuery = "",
}: {
  searchQuery?: string;
}) {
  const { data, isLoading, mutate } = useSWR<CatalogResponse>(
    "/api/tools/catalog",
    fetcher
  );
  const [testingAppId, setTestingAppId] = useState<string | null>(null);
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [previewApp, setPreviewApp] = useState<CatalogAppEntry | null>(null);

  const items = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.apps ?? []).filter((app) => {
      if (app.kind !== "community" && app.kind !== "bot") {
        return false;
      }
      if (!q) {
        return true;
      }
      return `${app.name} ${app.description} ${app.slug} ${app.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [data, searchQuery]);

  async function handleRunTest(app: CatalogAppEntry) {
    if (!app.appId || app.manifest.tools.length === 0) {
      toast.info("Aucun outil HTTP testable déclaré dans ce plugin.");
      return;
    }
    setTestingAppId(app.appId);
    setTestOutput(null);
    try {
      const res = await fetch(`/api/apps/${app.appId}/test`, {
        body: JSON.stringify({
          args: {},
          dryRun: true,
          toolId: app.manifest.tools[0].id,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = await res.json();
      setTestOutput(JSON.stringify(payload, null, 2));
      if (res.ok) {
        toast.success("Manifeste et action validés par le banc de test.");
      } else {
        toast.error(payload?.error ?? "Échec du banc de test.");
      }
    } finally {
      setTestingAppId(null);
    }
  }

  async function handleSubmitPublic(appId: string) {
    const res = await fetch(`/api/apps/${appId}/publish`, {
      body: JSON.stringify({ visibility: "public" }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!res.ok) {
      toast.error("Soumission impossible.");
      return;
    }
    toast.success("Plugin soumis à la revue administrateur.");
    await mutate();
  }

  async function handleAcceptUpdate(installationId: string) {
    const res = await fetch(
      `/api/tools/installations/${installationId}/accept-update`,
      { method: "POST" }
    );
    if (!res.ok) {
      toast.error("Impossible d'accepter la mise à jour.");
      return;
    }
    toast.success("Mise à jour et nouvelles permissions acceptées.");
    await mutate();
  }

  async function handleInstall(appId: string) {
    const res = await fetch(`/api/apps/${appId}/install`, {
      body: JSON.stringify({}),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!res.ok) {
      toast.error("Installation impossible.");
      return;
    }
    toast.success("Plugin installé.");
    await mutate();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="surface-muted flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs leading-relaxed text-muted-foreground">
          <strong className="text-foreground">
            Plugins communautaires, Modèles d&apos;Agents et Skills :
          </strong>{" "}
          les <strong>Plugins</strong> créés dans votre espace (Service web,
          Connecteur MCP ou OAuth) peuvent être publiés ici avec permissions
          granulaires, aux côtés de vos <strong>Modèles d&apos;Agents</strong> (
          <code className="font-mono text-foreground">/agents</code>).
        </div>
        <Button asChild size="sm">
          <Link href="/tools/plugins/custom/new">
            <PlusIcon className="mr-1.5 size-4" />
            Créer un plugin
          </Link>
        </Button>
      </div>

      {testOutput ? (
        <div className="surface-card flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Résultat du banc de test (sanitisé)</span>
            <button
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setTestOutput(null)}
              type="button"
            >
              Fermer
            </button>
          </div>
          <pre className="surface-muted max-h-60 overflow-auto text-xs">
            {testOutput}
          </pre>
        </div>
      ) : null}

      {previewApp && previewApp.manifest.ui.mode !== "none" ? (
        <CommunityAppSandbox
          appName={previewApp.name}
          ui={previewApp.manifest.ui}
        />
      ) : null}

      {isLoading ? (
        <div className="text-sm text-muted-foreground">
          Chargement du catalogue communautaire…
        </div>
      ) : items.length === 0 ? (
        <div className="surface-card text-sm text-muted-foreground">
          Aucun plugin communautaire ou modèle d&apos;agent trouvé. Créez votre
          premier plugin via le bouton ci-dessus ou un modèle d&apos;agent dans{" "}
          <code>/agents</code>.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((app) => {
            const editHref =
              app.isOwner && app.appId
                ? app.legacyUserPluginId
                  ? `/tools/plugins/custom/${app.legacyUserPluginId}`
                  : `/tools/plugins/custom/app-${app.appId}`
                : null;
            return (
              <div
                className="surface-card flex flex-col justify-between gap-4"
                key={app.appKey}
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background">
                        <PluginIcon className="size-4" icon={app.icon} />
                      </span>
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {app.name}
                      </h3>
                    </div>
                    <span className="chip shrink-0 text-[11px]">
                      {app.kind === "bot"
                        ? "Modèle d'agent"
                        : `v${app.version}`}
                    </span>
                  </div>
                  <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                    {app.description}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {app.permissions.map((perm) => (
                      <span
                        className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground"
                        key={perm}
                      >
                        {APP_PERMISSION_META[perm]?.label ?? perm}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  {app.appId && !app.installed ? (
                    <Button
                      onClick={() => handleInstall(app.appId as string)}
                      size="sm"
                      type="button"
                    >
                      Installer
                    </Button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-success">
                      <CheckCircle2Icon className="size-3.5" />
                      Installée
                    </span>
                  )}
                  {editHref ? (
                    <Button asChild size="sm" variant="outline">
                      <Link href={editHref}>
                        <Edit2Icon className="mr-1 size-3.5" />
                        Éditer
                      </Link>
                    </Button>
                  ) : null}
                  {app.appId && app.manifest.tools.length > 0 ? (
                    <Button
                      disabled={testingAppId === app.appId}
                      onClick={() => handleRunTest(app)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <FlaskConicalIcon className="mr-1 size-3.5" />
                      Tester
                    </Button>
                  ) : null}
                  {app.isOwner && app.appId && app.reviewStatus === "draft" ? (
                    <Button
                      onClick={() => handleSubmitPublic(app.appId as string)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <SendIcon className="mr-1 size-3.5" />
                      Soumettre
                    </Button>
                  ) : null}
                  {app.pendingUpdateVersion && app.installationId ? (
                    <Button
                      className="border-warning/40 text-warning"
                      onClick={() =>
                        handleAcceptUpdate(app.installationId as string)
                      }
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Valider v{app.pendingUpdateVersion}
                    </Button>
                  ) : null}
                  {app.manifest.ui.mode === "none" ? null : (
                    <Button
                      onClick={() => setPreviewApp(app)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      <ShieldCheckIcon className="mr-1 size-3.5" />
                      Ouvrir UI
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
