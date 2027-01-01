"use client";

import {
  ArrowUpRightIcon,
  AtSignIcon,
  CheckIcon,
  CopyIcon,
  LayoutGridIcon,
  ListIcon,
  Loader2Icon,
  PlusIcon,
  Settings2Icon,
  Trash2Icon,
  WrenchIcon,
} from "@mdevs/icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import useSWR from "swr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Stat } from "@/components/ui/stat";
import { Switch } from "@/components/ui/switch";
import { IntegrationLogo } from "@/lib/integrations/logo";
import { getIntegrationByPluginId } from "@/lib/integrations/providers";
import type { IntegrationStatus } from "@/lib/integrations/status";
import { PLUGIN_CATEGORIES } from "@/lib/plugins/core/catalog";
import { PluginIcon } from "@/lib/plugins/core/icon";
import type { PluginCatalogEntry } from "@/lib/plugins/core/types";
import { matchesQuery, sortByRelevance } from "@/lib/tools/search";
import { TOOLS_ACTIONS_ID } from "@/lib/tools/tabs";
import { confirmInApp } from "@/lib/ui/app-dialog";
import { cn, fetcher } from "@/lib/utils";
import McpPanel from "./mcp-panel";
import { PersonalPlugins } from "./personal-plugins";

type PluginsResponse = { plugins: PluginCatalogEntry[] };
type IntegrationsResponse = { integrations: IntegrationStatus[] };
type AccessFilter = "all" | "instant" | "token";
type InstallFilter = "all" | "installed" | "available";
type SortMode = "relevance" | "name" | "tools" | "installed";
type ViewMode = "grid" | "list";

function renderPluginGraphic(plugin: PluginCatalogEntry, sizeClass = "size-5") {
  const desc = getIntegrationByPluginId(plugin.id);
  return desc ? (
    <IntegrationLogo className={sizeClass} descriptor={desc} />
  ) : (
    <PluginIcon className={sizeClass} icon={plugin.icon} />
  );
}

export default function PluginsPanel({
  searchQuery = "",
}: {
  searchQuery?: string;
}) {
  const router = useRouter();
  const { data, isLoading, mutate } = useSWR<PluginsResponse>(
    "/api/plugins",
    fetcher
  );
  const { data: integrationData, isLoading: isIntegrationLoading } =
    useSWR<IntegrationsResponse>("/api/integration", fetcher);
  const connectedByPlugin = useMemo(() => {
    const map = new Map<string, IntegrationStatus>();
    for (const item of integrationData?.integrations ?? []) {
      map.set(item.pluginId, item);
    }
    return map;
  }, [integrationData]);

  const plugins = useMemo(() => data?.plugins ?? [], [data]);
  const [category, setCategory] = useState<string | null>(null);
  const [accessFilter, setAccessFilter] = useState<AccessFilter>("all");
  const [installFilter, setInstallFilter] = useState<InstallFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("relevance");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [busyPluginId, setBusyPluginId] = useState<string | null>(null);
  const [copiedMentionId, setCopiedMentionId] = useState<string | null>(null);
  const [actionsAnchor, setActionsAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setActionsAnchor(document.getElementById(TOOLS_ACTIONS_ID));
  }, []);

  const entries: PluginCatalogEntry[] = plugins;
  const installed = useMemo(
    () => entries.filter((p) => p.installed),
    [entries]
  );
  const activeInstalled = useMemo(
    () => installed.filter((p) => p.enabled),
    [installed]
  );

  const stats = useMemo(() => {
    let connectedAccounts = 0;
    for (const item of integrationData?.integrations ?? []) {
      if (item.connected) {
        connectedAccounts += Math.max(1, item.accounts?.length ?? 1);
      }
    }
    const activeTools = activeInstalled.reduce(
      (sum, p) => sum + p.tools.length,
      0
    );
    return {
      activeCount: activeInstalled.length,
      activeTools,
      connectedAccounts,
      installedCount: installed.length,
      totalCount: entries.length,
    };
  }, [activeInstalled, entries.length, installed.length, integrationData]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const plugin of entries) {
      counts.set(plugin.category, (counts.get(plugin.category) ?? 0) + 1);
    }
    return counts;
  }, [entries]);

  async function runAction(
    pluginId: string,
    action: () => Promise<Response>,
    successMessage: string
  ) {
    setBusyPluginId(pluginId);
    try {
      const response = await action();
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || "Action impossible.");
      }
      await mutate();
      toast.success(successMessage);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Une erreur est survenue."
      );
    } finally {
      setBusyPluginId(null);
    }
  }

  const handleInstall = (plugin: PluginCatalogEntry) => {
    if (plugin.installed) {
      return;
    }
    const connector = getIntegrationByPluginId(plugin.id);
    const connection = connectedByPlugin.get(plugin.id);
    if (connector && !connection?.connected) {
      router.push(`/tools/plugins/${plugin.id}`);
      return;
    }
    void runAction(
      plugin.id,
      () =>
        fetch("/api/plugins", {
          body: JSON.stringify({ pluginId: plugin.id }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        }),
      `${plugin.name} installé — mentionnez-le avec @${plugin.name} dans le chat.`
    );
  };

  const handleUninstall = async (plugin: PluginCatalogEntry) => {
    if (
      !(await confirmInApp(
        `Désinstaller ${plugin.name} ? Cette action est définitive.`
      ))
    ) {
      return;
    }
    void runAction(
      plugin.id,
      () => fetch(`/api/plugins/${plugin.id}`, { method: "DELETE" }),
      `${plugin.name} désinstallé.`
    );
  };

  const handleToggleEnabled = (plugin: PluginCatalogEntry) => {
    void runAction(
      plugin.id,
      () =>
        fetch(`/api/plugins/${plugin.id}`, {
          body: JSON.stringify({ isEnabled: !plugin.enabled }),
          headers: { "Content-Type": "application/json" },
          method: "PATCH",
        }),
      plugin.enabled ? `${plugin.name} désactivé.` : `${plugin.name} activé.`
    );
  };

  const handleCopyMention = async (plugin: PluginCatalogEntry) => {
    const mention = `@${plugin.name}`;
    try {
      await navigator.clipboard.writeText(mention);
      setCopiedMentionId(plugin.id);
      toast.success(`Mention « ${mention} » copiée.`);
      setTimeout(() => {
        setCopiedMentionId((prev) => (prev === plugin.id ? null : prev));
      }, 1500);
    } catch {
      toast.error("Impossible de copier la mention.");
    }
  };

  const openPluginPage = (plugin: PluginCatalogEntry) => {
    router.push(`/tools/plugins/${plugin.id}`);
  };

  const filtered = useMemo(() => {
    const matching = entries.filter((plugin) => {
      if (category && plugin.category !== category) {
        return false;
      }
      if (installFilter === "installed" && !plugin.installed) {
        return false;
      }
      if (installFilter === "available" && plugin.installed) {
        return false;
      }
      const hasConnector = Boolean(getIntegrationByPluginId(plugin.id));
      if (accessFilter === "instant" && hasConnector) {
        return false;
      }
      if (accessFilter === "token" && !hasConnector) {
        return false;
      }
      return matchesQuery(searchQuery, {
        primary: plugin.name,
        secondary: [
          plugin.description,
          plugin.tools.map((tool) => tool.label).join(", "),
        ],
        tags: plugin.tags,
      });
    });

    if (sortMode === "name") {
      return [...matching].sort((a, b) => a.name.localeCompare(b.name, "fr"));
    }
    if (sortMode === "tools") {
      return [...matching].sort(
        (a, b) =>
          b.tools.length - a.tools.length || a.name.localeCompare(b.name, "fr")
      );
    }
    if (sortMode === "installed") {
      return [...matching].sort(
        (a, b) =>
          Number(b.installed) - Number(a.installed) ||
          Number(b.enabled) - Number(a.enabled) ||
          a.name.localeCompare(b.name, "fr")
      );
    }
    return sortByRelevance(matching, searchQuery, (plugin) => ({
      primary: plugin.name,
      secondary: [
        plugin.description,
        plugin.tools.map((tool) => tool.label).join(", "),
      ],
      tags: plugin.tags,
    }));
  }, [entries, searchQuery, category, accessFilter, installFilter, sortMode]);

  const sortedInstalled = useMemo(
    () =>
      sortByRelevance(installed, searchQuery, (plugin) => ({
        primary: plugin.name,
        secondary: [
          plugin.description,
          plugin.tools.map((tool) => tool.label).join(", "),
        ],
        tags: plugin.tags,
      })),
    [installed, searchQuery]
  );

  const hasActiveFilters =
    category !== null || accessFilter !== "all" || installFilter !== "all";

  return (
    <div className="flex w-full flex-col gap-7">
      {actionsAnchor
        ? createPortal(
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild className="h-8 gap-1.5 text-xs" variant="outline">
                <Link href="/mcp">Mes serveurs MCP</Link>
              </Button>
              <Button asChild className="h-8 gap-1.5 text-xs" variant="outline">
                <Link href="/mcp?create=1">
                  <PlusIcon className="size-3.5" />
                  Créer un serveur MCP
                </Link>
              </Button>
              <Button
                className="h-11 gap-1.5 text-xs font-medium sm:h-8"
                onClick={() => router.push("/tools/plugins/custom/new")}
                type="button"
              >
                <PlusIcon className="size-3.5" />
                Nouveau plugin
              </Button>
            </div>,
            actionsAnchor
          )
        : null}

      {/* Synthèse rapide (@mdevs/ui Stat) */}
      {!isLoading && entries.length > 0 ? (
        <section
          aria-label="Synthèse de vos plugins"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <Stat
            change={`sur ${stats.totalCount} disponibles`}
            label="Installés"
            value={stats.installedCount}
          />
          <Stat
            change={
              stats.installedCount > 0
                ? `${stats.installedCount - stats.activeCount} en pause`
                : "Aucun installé"
            }
            label="Actifs"
            tone={stats.activeCount > 0 ? "success" : "neutral"}
            value={stats.activeCount}
          />
          <Stat
            change="OAuth & jetons sécurisés"
            label="Comptes connectés"
            tone={stats.connectedAccounts > 0 ? "success" : "neutral"}
            value={stats.connectedAccounts}
          />
          <Stat
            change="prêts via @mention et Agent"
            label="Outils actifs"
            value={stats.activeTools}
          />
        </section>
      ) : null}

      {/* Installés & actifs — cartes lisibles avec activation directe */}
      {installed.length > 0 ? (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Installés ({installed.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                Activez, configurez ou copiez la mention <code>@Plugin</code>{" "}
                pour les invoquer dans le Chat et Agent.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {sortedInstalled.map((plugin) => {
              const isBusy = busyPluginId === plugin.id;
              const connector = connectedByPlugin.get(plugin.id);
              const connectorDescriptor = getIntegrationByPluginId(plugin.id);
              const isCopied = copiedMentionId === plugin.id;
              return (
                <article
                  className={cn(
                    "surface-card group flex flex-col gap-3 p-3.5 transition-colors hover:border-border",
                    !plugin.enabled && "opacity-70"
                  )}
                  key={plugin.id}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <button
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2"
                      onClick={() => openPluginPage(plugin)}
                      type="button"
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background shadow-xs">
                        {renderPluginGraphic(plugin, "size-5")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {plugin.name}
                          </span>
                          <span
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              plugin.enabled
                                ? "bg-success"
                                : "bg-muted-foreground/40"
                            )}
                          />
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {connectorDescriptor
                            ? connector?.connected
                              ? connector.needsReconnect
                                ? "Reconnexion requise"
                                : (connector.accounts?.length ?? 0) > 1
                                  ? `${connector.accounts?.length} comptes connectés`
                                  : `Connecté${connector.accountLabel ? ` · ${connector.accountLabel}` : ""}`
                              : "Compte à connecter"
                            : `${plugin.tools.length} outil${plugin.tools.length > 1 ? "s" : ""} · prêt`}
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isBusy ? (
                        <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
                      ) : (
                        <Switch
                          aria-label={
                            plugin.enabled
                              ? `Désactiver ${plugin.name}`
                              : `Activer ${plugin.name}`
                          }
                          checked={plugin.enabled}
                          disabled={isBusy}
                          onCheckedChange={() => handleToggleEnabled(plugin)}
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border/40 pt-2.5">
                    <button
                      className="inline-flex max-w-[55%] cursor-pointer items-center gap-1 rounded-md bg-muted/60 px-2 py-1 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      onClick={() => void handleCopyMention(plugin)}
                      title={`Copier @${plugin.name}`}
                      type="button"
                    >
                      {isCopied ? (
                        <CheckIcon className="size-3 shrink-0 text-success" />
                      ) : (
                        <AtSignIcon className="size-3 shrink-0" />
                      )}
                      <span className="truncate">{plugin.name}</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <Button
                        className="h-7 gap-1 px-2 text-[11px]"
                        onClick={() => openPluginPage(plugin)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        <Settings2Icon className="size-3" />
                        Configurer
                      </Button>
                      <Button
                        aria-label={`Désinstaller ${plugin.name}`}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        disabled={isBusy}
                        onClick={() => void handleUninstall(plugin)}
                        size="sm"
                        title={`Désinstaller ${plugin.name}`}
                        type="button"
                        variant="ghost"
                      >
                        <Trash2Icon className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <PersonalPlugins searchQuery={searchQuery} />

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Chargement du catalogue…
        </div>
      ) : null}

      {/* Filtres, tri et vue catalogue */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              label="Filtrer par statut d'installation"
              onValueChange={(val) => setInstallFilter(val as InstallFilter)}
              options={[
                { label: "Tous", value: "all" },
                { label: "Installés", value: "installed" },
                { label: "Disponibles", value: "available" },
              ]}
              value={installFilter}
            />
            <SegmentedControl
              label="Filtrer par mode d'accès"
              onValueChange={(val) => setAccessFilter(val as AccessFilter)}
              options={[
                { label: "Tous les accès", value: "all" },
                { label: "Sans clé", value: "instant" },
                { label: "Connexion", value: "token" },
              ]}
              value={accessFilter}
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Trier les plugins"
              className="field-input h-9 rounded-full px-3 text-xs"
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              value={sortMode}
            >
              <option value="relevance">Tri : Pertinence</option>
              <option value="installed">Tri : Installés d&apos;abord</option>
              <option value="name">Tri : Nom (A–Z)</option>
              <option value="tools">Tri : Plus d&apos;outils</option>
            </select>

            <div
              aria-label="Disposition du catalogue"
              className="inline-flex items-center rounded-full border border-border/60 bg-card p-0.5"
            >
              <button
                aria-label="Vue grille"
                aria-pressed={viewMode === "grid"}
                className={cn(
                  "flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors",
                  viewMode === "grid"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
                onClick={() => setViewMode("grid")}
                title="Vue grille"
                type="button"
              >
                <LayoutGridIcon className="size-3.5" />
              </button>
              <button
                aria-label="Vue liste"
                aria-pressed={viewMode === "list"}
                className={cn(
                  "flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors",
                  viewMode === "list"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                )}
                onClick={() => setViewMode("list")}
                title="Vue liste"
                type="button"
              >
                <ListIcon className="size-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div
          aria-label="Catégories de plugins"
          className="flex max-w-full items-center gap-2 overflow-x-auto pb-1.5 sm:flex-wrap sm:overflow-visible sm:pb-0"
        >
          <button
            aria-pressed={category === null}
            className="chip min-h-9 shrink-0 whitespace-nowrap px-3 py-1.5 text-xs"
            data-active={category === null ? "true" : undefined}
            onClick={() => setCategory(null)}
            type="button"
          >
            Toutes ({entries.length})
          </button>
          {PLUGIN_CATEGORIES.map((cat) => {
            const count = categoryCounts.get(cat.id) ?? 0;
            if (count === 0) return null;
            return (
              <button
                aria-pressed={category === cat.id}
                className="chip min-h-9 shrink-0 whitespace-nowrap px-3 py-1.5 text-xs"
                data-active={category === cat.id ? "true" : undefined}
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                type="button"
              >
                <PluginIcon
                  className="size-3.5"
                  icon={{ name: cat.icon, type: "lucide" }}
                />
                {cat.label}
                <span className="opacity-65">({count})</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Catalogue principal */}
      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            Catalogue des plugins
          </h2>
          <span className="text-xs text-muted-foreground">
            {filtered.length} résultat{filtered.length > 1 ? "s" : ""}
          </span>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            action={
              hasActiveFilters ? (
                <Button
                  onClick={() => {
                    setCategory(null);
                    setAccessFilter("all");
                    setInstallFilter("all");
                  }}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Réinitialiser les filtres
                </Button>
              ) : undefined
            }
            description="Aucun plugin ne correspond aux filtres ou à la recherche actuelle."
            heading="Aucun plugin trouvé"
          />
        ) : (
          <div
            className={cn(
              viewMode === "grid"
                ? "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
                : "flex flex-col gap-2"
            )}
          >
            {filtered.map((plugin) => {
              const isBusy = busyPluginId === plugin.id;
              const connector = connectedByPlugin.get(plugin.id);
              const connectorDescriptor = getIntegrationByPluginId(plugin.id);
              const previewTools = plugin.tools.slice(0, 3);
              const extraTools = Math.max(
                0,
                plugin.tools.length - previewTools.length
              );
              const needsConnection = Boolean(
                connectorDescriptor && !connector?.connected
              );

              return (
                <article
                  className={cn(
                    "surface-card group flex transition-colors hover:border-border",
                    viewMode === "grid"
                      ? "flex-col justify-between gap-3.5 p-4"
                      : "flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  )}
                  key={plugin.id}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <button
                      aria-label={`Ouvrir la fiche de ${plugin.name}`}
                      className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-border/60 bg-background shadow-xs transition-transform group-hover:scale-[1.03]"
                      onClick={() => openPluginPage(plugin)}
                      type="button"
                    >
                      {renderPluginGraphic(plugin, "size-5")}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          className="cursor-pointer truncate text-left text-sm font-semibold text-foreground hover:underline"
                          onClick={() => openPluginPage(plugin)}
                          type="button"
                        >
                          {plugin.name}
                        </button>
                        {plugin.installed ? (
                          <Badge
                            className={cn(
                              "px-1.5 py-0 text-[10px]",
                              plugin.enabled
                                ? "border-success/30 bg-success/10 text-success"
                                : "text-muted-foreground"
                            )}
                            variant="outline"
                          >
                            {plugin.enabled ? "Actif" : "En pause"}
                          </Badge>
                        ) : null}
                        {connectorDescriptor ? (
                          <Badge
                            className={cn(
                              "px-1.5 py-0 text-[10px]",
                              connector?.connected
                                ? connector.needsReconnect
                                  ? "border-warning/40 bg-warning/10 text-warning"
                                  : "border-success/30 bg-success/10 text-success"
                                : "text-muted-foreground"
                            )}
                            variant="outline"
                          >
                            {isIntegrationLoading && !connector
                              ? "Vérification…"
                              : connector?.connected
                                ? connector.needsReconnect
                                  ? "À reconnecter"
                                  : "Connecté"
                                : connector?.supportsOAuth
                                  ? "OAuth"
                                  : "Jeton"}
                          </Badge>
                        ) : (
                          <Badge
                            className="px-1.5 py-0 text-[10px] text-muted-foreground"
                            variant="secondary"
                          >
                            Sans clé
                          </Badge>
                        )}
                      </div>

                      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {plugin.description}
                      </p>

                      {previewTools.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <WrenchIcon className="size-3 shrink-0 text-muted-foreground/70" />
                          {previewTools.map((tool) => (
                            <span
                              className="max-w-36 truncate rounded-md bg-muted/60 px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                              key={tool.id}
                              title={tool.description}
                            >
                              {tool.label}
                            </span>
                          ))}
                          {extraTools > 0 ? (
                            <span className="text-[10.5px] text-muted-foreground">
                              +{extraTools}
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div
                    className={cn(
                      "flex shrink-0 items-center justify-between gap-2",
                      viewMode === "grid"
                        ? "border-t border-border/40 pt-3"
                        : "sm:justify-end"
                    )}
                  >
                    <Button
                      className="h-8 gap-1 px-2.5 text-xs text-muted-foreground"
                      onClick={() => openPluginPage(plugin)}
                      size="sm"
                      type="button"
                      variant="ghost"
                    >
                      Détails
                      <ArrowUpRightIcon className="size-3.5" />
                    </Button>

                    <div className="flex items-center gap-1.5">
                      {plugin.installed ? (
                        <>
                          <Button
                            aria-label={`Copier la mention @${plugin.name}`}
                            className="h-8 w-8 p-0 text-muted-foreground"
                            onClick={() => void handleCopyMention(plugin)}
                            size="sm"
                            title={`Copier @${plugin.name}`}
                            type="button"
                            variant="ghost"
                          >
                            {copiedMentionId === plugin.id ? (
                              <CheckIcon className="size-3.5 text-success" />
                            ) : (
                              <CopyIcon className="size-3.5" />
                            )}
                          </Button>
                          {isBusy ? (
                            <Loader2Icon className="size-4 animate-spin text-muted-foreground" />
                          ) : (
                            <Switch
                              aria-label={
                                plugin.enabled
                                  ? `Désactiver ${plugin.name}`
                                  : `Activer ${plugin.name}`
                              }
                              checked={plugin.enabled}
                              disabled={isBusy}
                              onCheckedChange={() =>
                                handleToggleEnabled(plugin)
                              }
                            />
                          )}
                        </>
                      ) : (
                        <Button
                          className="h-8 gap-1.5 px-3 text-xs"
                          disabled={
                            isBusy ||
                            Boolean(connectorDescriptor && isIntegrationLoading)
                          }
                          onClick={() => handleInstall(plugin)}
                          size="sm"
                          type="button"
                          variant={needsConnection ? "outline" : "default"}
                        >
                          {isBusy ? (
                            <Loader2Icon className="size-3.5 animate-spin" />
                          ) : (
                            <PlusIcon className="size-3.5" />
                          )}
                          {needsConnection ? "Connecter" : "Installer"}
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <McpPanel embedded searchQuery={searchQuery} />
    </div>
  );
}
