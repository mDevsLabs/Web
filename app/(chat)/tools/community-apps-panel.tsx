"use client";

import {
  CheckCircle2Icon,
  FlaskConicalIcon,
  PlusIcon,
  SendIcon,
  ShieldCheckIcon,
} from "@mdevs/icons";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { CommunityAppSandbox } from "@/components/tools/community-app-sandbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AppManifest } from "@/lib/tools-platform/manifest";
import { APP_PERMISSION_META } from "@/lib/tools-platform/permissions";
import type { CatalogAppEntry } from "@/lib/tools-platform/registry";
import { fetcher } from "@/lib/utils";

type CatalogResponse = { apps: CatalogAppEntry[] };

/**
 * Panneau Community Apps & Bots de mAI Tools :
 * - Découverte des applications communautaires publiées, de vos créations et
 *   de vos bots (`/agents`) projetés au catalogue ;
 * - Éditeur de manifeste + banc de test intégré avant publication (Q24) ;
 * - Soumission à la revue admin (`draft -> pending_review -> published`).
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
  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [toolId, setToolId] = useState("fetch_status");
  const [toolPath, setToolPath] = useState("/status");
  const [uiUrl, setUiUrl] = useState("");
  const [visibility, setVisibility] = useState<
    "private" | "unlisted" | "public"
  >("private");
  const [saving, setSaving] = useState(false);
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

  async function handleCreateApp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const normalizedSlug = (
        slug.trim() ||
        name
          .toLowerCase()
          .normalize("NFD")
          .replaceAll(/[\u0300-\u036f]/g, "")
          .replaceAll(/[^a-z0-9]+/g, "-")
          .replaceAll(/^-+|-+$/g, "")
      ).slice(0, 60);

      let hosts: string[] = [];
      if (apiBaseUrl.trim()) {
        hosts = [new URL(apiBaseUrl.trim()).host.toLowerCase()];
      }

      const manifest: AppManifest = {
        auth: {
          ...(apiBaseUrl.trim() ? { apiBaseUrl: apiBaseUrl.trim() } : {}),
          kind: apiBaseUrl.trim() ? "personal_token" : "none",
          scopes: [],
        },
        author: "Communauté mAI",
        category: "outils",
        description: description.trim() || "Application communautaire mAI.",
        environments: ["cloud", "local"],
        icon: { name: "Puzzle", type: "lucide" },
        id: `community:${normalizedSlug}`,
        kind: "community",
        manifestVersion: "1.0.0",
        minTier: "free",
        name: name.trim(),
        network: {
          hosts,
          maxTimeoutMs: 15_000,
          rateLimitPerMin: 60,
        },
        permissions: hosts.length > 0 ? ["read", "network"] : ["read"],
        settingsSchema: [],
        slug: normalizedSlug,
        supportedModes: ["chat", "agent", "plan"],
        tags: ["community"],
        tools: apiBaseUrl.trim()
          ? [
              {
                description: `Action HTTP GET ${toolPath} sur ${name.trim()}.`,
                effects: ["read"],
                http: {
                  method: "GET",
                  pathTemplate: toolPath.trim() || "/status",
                },
                id: toolId.trim() || "fetch_status",
                inputSchema: { properties: {}, type: "object" },
                label: "Action principale",
                requiredPermissions: ["read", "network"],
                systemHint: "",
              },
            ]
          : [],
        ui: uiUrl.trim()
          ? {
              allowToolCalls: false,
              entryUrl: uiUrl.trim(),
              heightPx: 520,
              mode: "iframe",
            }
          : { mode: "none" },
        version: "1.0.0",
      };

      const res = await fetch("/api/apps", {
        body: JSON.stringify({ manifest, visibility }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message ?? "Création impossible.");
      }
      toast.success("Application créée dans mAI Tools.");
      setShowBuilder(false);
      setName("");
      setSlug("");
      setDescription("");
      setApiBaseUrl("");
      setUiUrl("");
      await mutate();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Erreur lors de la création."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRunTest(app: CatalogAppEntry) {
    if (!app.appId || app.manifest.tools.length === 0) {
      toast.info("Aucun outil HTTP testable déclaré dans cette application.");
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
    toast.success("Application soumise à la revue administrateur.");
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
    toast.success("Application installée.");
    await mutate();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="surface-muted flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-xs leading-relaxed text-muted-foreground">
          <strong className="text-foreground">
            Applications, Bots et Skills :
          </strong>{" "}
          les <strong>Applications</strong> (natives, communautaires ou
          connectées) et les <strong>Bots</strong> (créés dans{" "}
          <code className="font-mono text-foreground">/agents</code>)
          s&apos;installent ici avec permissions granulaires ; les{" "}
          <strong>Skills</strong> restent des compétences de prompt
          réutilisables dans l&apos;onglet dédié.
        </div>
        <Button
          onClick={() => setShowBuilder((prev) => !prev)}
          size="sm"
          type="button"
        >
          <PlusIcon className="mr-1.5 size-4" />
          {showBuilder ? "Fermer l'éditeur" : "Créer une Community App"}
        </Button>
      </div>

      {showBuilder ? (
        <form
          className="surface-card flex flex-col gap-4"
          onSubmit={handleCreateApp}
        >
          <h2 className="text-base font-semibold">
            Nouvelle Community App (manifeste 1.0.0)
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              onChange={(e) => setName(e.target.value)}
              placeholder="Nom de l'application"
              required
              value={name}
            />
            <Input
              onChange={(e) => setSlug(e.target.value)}
              placeholder="Slug (ex: mon-service-api)"
              value={slug}
            />
          </div>
          <Input
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description courte des capacités exposées"
            required
            value={description}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              onChange={(e) => setApiBaseUrl(e.target.value)}
              placeholder="API HTTPS de base (optionnel)"
              type="url"
              value={apiBaseUrl}
            />
            <Input
              onChange={(e) => setToolId(e.target.value)}
              placeholder="ID d'action (ex: fetch_status)"
              value={toolId}
            />
            <Input
              onChange={(e) => setToolPath(e.target.value)}
              placeholder="Chemin GET (ex: /v1/status)"
              value={toolPath}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              onChange={(e) => setUiUrl(e.target.value)}
              placeholder="URL HTTPS d'interface isolée iframe (optionnel)"
              type="url"
              value={uiUrl}
            />
            <select
              aria-label="Visibilité"
              className="field-input h-9 text-sm"
              onChange={(e) =>
                setVisibility(
                  e.target.value as "private" | "unlisted" | "public"
                )
              }
              value={visibility}
            >
              <option value="private">Privée (personnelle)</option>
              <option value="unlisted">
                Non répertoriée (lien de partage)
              </option>
              <option value="public">
                Publique (soumise à validation admin)
              </option>
            </select>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button disabled={saving} size="sm" type="submit">
              {saving ? "Création…" : "Enregistrer la version 1.0.0"}
            </Button>
          </div>
        </form>
      ) : null}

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
          Aucune application communautaire ou bot trouvé. Créez votre première
          application ci-dessus ou un bot dans <code>/agents</code>.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((app) => (
            <div
              className="surface-card flex flex-col justify-between gap-4"
              key={app.appKey}
            >
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-sm font-semibold text-foreground">
                    {app.name}
                  </h3>
                  <span className="chip text-[11px]">
                    {app.kind === "bot" ? "Bot" : `v${app.version}`}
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
                {app.appId ? (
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
                {app.appId && app.reviewStatus === "draft" ? (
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
          ))}
        </div>
      )}
    </div>
  );
}
